#!/usr/bin/env python3
"""Initialize, export and safely restore the Git-ignored local data directory."""

from __future__ import annotations

import argparse
import csv
from datetime import datetime
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import sys
import tarfile
import tempfile

from csv_support import REGISTER_FILES, read_schema_header, validate_csv_quotes


ROOT = Path(__file__).resolve().parent.parent
LOCAL = ROOT / "local"
LOCAL_README = LOCAL / "README.md"
BACKUPS = ROOT / "backups"
SITE_DATA_FORMAT = "pc-hardware-plan-site-data"
SITE_DATA_FILES = REGISTER_FILES
MAX_SITE_BUNDLE_SIZE = 64 * 1024 * 1024


def timestamp() -> str:
    return datetime.now().astimezone().strftime("%Y%m%d-%H%M%S-%f")


def resolve_archive(value: str | None) -> Path:
    if value is None:
        return BACKUPS / f"local-data-{timestamp()}.tar.gz"
    path = Path(value).expanduser()
    if not path.is_absolute():
        path = ROOT / path
    path = path.resolve()
    try:
        path.relative_to(LOCAL.resolve())
    except ValueError:
        return path
    raise ValueError(f"The archive cannot be stored inside {LOCAL.relative_to(ROOT)}/.")


def local_children() -> list[Path]:
    if LOCAL.is_symlink():
        raise ValueError(f"Refusing to follow a symlink at {LOCAL}.")
    if not LOCAL.is_dir():
        raise ValueError(f"Local data directory does not exist: {LOCAL}")
    return sorted(
        (child for child in LOCAL.iterdir() if child.name != "README.md"),
        key=lambda child: child.name,
    )


def tar_info(path: Path, archive_name: str, is_directory: bool) -> tarfile.TarInfo:
    info = tarfile.TarInfo(archive_name)
    info.mtime = int(path.stat().st_mtime)
    info.mode = 0o700 if is_directory else 0o600
    info.type = tarfile.DIRTYPE if is_directory else tarfile.REGTYPE
    if not is_directory:
        info.size = path.stat().st_size
    return info


def add_local_tree(archive: tarfile.TarFile, path: Path, prefix: PurePosixPath) -> int:
    count = 0
    for child in sorted(path.iterdir(), key=lambda item: item.name):
        if child == LOCAL_README:
            continue
        file_stat = child.lstat()
        archive_name = (prefix / child.name).as_posix()
        if stat.S_ISDIR(file_stat.st_mode):
            archive.addfile(tar_info(child, archive_name + "/", True))
            count += add_local_tree(archive, child, prefix / child.name)
        elif stat.S_ISREG(file_stat.st_mode):
            info = tar_info(child, archive_name, False)
            with child.open("rb") as source:
                archive.addfile(info, source)
            count += 1
        else:
            raise ValueError(f"Only regular files and directories can be backed up: {child}")
    return count


def export_archive(destination: Path) -> int:
    if destination.exists():
        raise FileExistsError(f"Archive already exists: {destination}")
    try:
        destination.relative_to(ROOT)
    except ValueError:
        pass
    else:
        try:
            destination.relative_to(BACKUPS.resolve())
        except ValueError as error:
            raise ValueError(
                "Store project-local exports under the Git-ignored backups/ directory."
            ) from error
    children = local_children()
    destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Create exclusively with private permissions before writing any data.
    # A failed exclusive open must never remove an existing file or symlink.
    descriptor = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, "wb") as output:
            with tarfile.open(fileobj=output, mode="w:gz", format=tarfile.PAX_FORMAT) as archive:
                archive.addfile(tar_info(LOCAL, "local/", True))
                count = add_local_tree(archive, LOCAL, PurePosixPath("local"))
    except BaseException:
        destination.unlink(missing_ok=True)
        raise
    display_path = destination.relative_to(ROOT) if destination.is_relative_to(ROOT) else destination
    print(f"Exported {count} file(s) from local/ to {display_path}")
    if not children:
        print("The archive contains an empty local data directory.")
    return count


def safe_member_path(member: tarfile.TarInfo) -> tuple[PurePosixPath, bool]:
    raw_name = member.name
    if "\\" in raw_name or raw_name.startswith("/"):
        raise ValueError(f"Unsafe archive path: {raw_name!r}")
    trimmed = raw_name.rstrip("/")
    parts = trimmed.split("/")
    if not parts or parts[0] != "local" or any(part in {"", ".", ".."} for part in parts):
        raise ValueError(f"Archive entries must be contained under local/: {raw_name!r}")
    relative = PurePosixPath(*parts[1:])
    if relative.parts and relative.parts[0] == "README.md":
        raise ValueError("An archive cannot replace local/README.md.")
    if member.isdir():
        return relative, True
    if member.isreg():
        return relative, False
    raise ValueError(f"Archive contains a link or special file: {raw_name!r}")


def inspect_archive(archive: tarfile.TarFile) -> list[tuple[tarfile.TarInfo, PurePosixPath, bool]]:
    entries: list[tuple[tarfile.TarInfo, PurePosixPath, bool]] = []
    seen: dict[PurePosixPath, bool] = {}
    has_root = False
    for member in archive.getmembers():
        relative, is_directory = safe_member_path(member)
        if relative == PurePosixPath("."):
            if not is_directory or has_root:
                raise ValueError("Archive must contain one local/ directory entry.")
            has_root = True
        elif relative in seen:
            raise ValueError(f"Archive contains a duplicate path: {member.name!r}")
        else:
            seen[relative] = is_directory
        entries.append((member, relative, is_directory))
    if not has_root:
        raise ValueError("Archive does not contain a local/ directory.")

    for relative in seen:
        for parent in relative.parents:
            if parent == PurePosixPath("."):
                continue
            if parent in seen and not seen[parent]:
                raise ValueError(f"Archive path conflicts with a file: {parent}")
    return entries


def extract_archive(archive_path: Path, target: Path) -> int:
    try:
        archive = tarfile.open(archive_path, mode="r:*")
    except (tarfile.TarError, OSError) as error:
        raise ValueError(f"Could not read a tar archive: {error}") from error
    with archive:
        entries = inspect_archive(archive)
        root = target.resolve()
        target.mkdir(parents=True, exist_ok=True)
        file_count = 0

        for member, relative, is_directory in sorted(
            entries, key=lambda entry: (not entry[2], len(entry[1].parts), entry[1].as_posix())
        ):
            output = target.joinpath(*relative.parts) if relative.parts else target
            resolved = output.resolve()
            try:
                resolved.relative_to(root)
            except ValueError as error:
                raise ValueError(f"Archive path escapes the restore directory: {member.name!r}") from error
            if is_directory:
                output.mkdir(parents=True, exist_ok=True)
                output.chmod(0o700)
                continue
            output.parent.mkdir(parents=True, exist_ok=True)
            if output.exists():
                raise ValueError(f"Archive has conflicting output paths: {member.name!r}")
            source = archive.extractfile(member)
            if source is None:
                raise ValueError(f"Could not read archive file: {member.name!r}")
            with source, output.open("xb") as destination:
                shutil.copyfileobj(source, destination)
            output.chmod(0o600)
            file_count += 1
    return file_count


def restore_archive(archive_path: Path, replace: bool) -> int:
    archive_path = archive_path.resolve()
    try:
        archive_path.relative_to(LOCAL.resolve())
    except ValueError:
        pass
    else:
        raise ValueError("The restore archive must be outside local/.")
    if not archive_path.is_file():
        raise FileNotFoundError(f"Archive not found: {archive_path}")

    children = local_children()
    if children and not replace:
        raise ValueError("local/ already contains data. Restore into an empty directory or pass --replace.")

    temporary = Path(tempfile.mkdtemp(prefix=".local-restore-", dir=ROOT))
    staged = temporary / "local"
    old_local = temporary / "previous-local"
    cleanup_transaction = True
    try:
        count = extract_archive(archive_path, staged)
        if LOCAL_README.is_file():
            shutil.copy2(LOCAL_README, staged / "README.md")

        if children:
            backup_path = BACKUPS / f"before-restore-{timestamp()}.tar.gz"
            export_archive(backup_path)

        try:
            LOCAL.rename(old_local)
            staged.rename(LOCAL)
        except BaseException as error:
            # Inspect the transaction paths: an interruption can arrive after
            # rename succeeds but before Python records the next state.
            if old_local.exists():
                try:
                    if LOCAL.exists():
                        if staged.exists():
                            raise FileExistsError("local/ was recreated during restore")
                        LOCAL.rename(staged)
                    old_local.rename(LOCAL)
                except BaseException:
                    cleanup_transaction = False
                    raise OSError(
                        f"Restore failed and rollback was incomplete. Original files were preserved in {old_local}."
                    ) from error
            raise
    finally:
        if cleanup_transaction:
            shutil.rmtree(temporary, ignore_errors=True)

    print(f"Restored {count} file(s) from {archive_path} into local/.")
    return count


def reject_duplicate_json_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Site-data bundle contains a duplicate JSON key: {key!r}")
        result[key] = value
    return result


def validate_register_csv(name: str, content: bytes) -> None:
    schema_path = ROOT / "templates" / "local" / name
    try:
        expected_header = read_schema_header(schema_path.read_text(encoding="utf-8"))
        csv_text = content.decode("utf-8-sig")
    except (OSError, csv.Error, ValueError) as error:
        raise ValueError(f"Could not validate CSV data for {name}: {error}") from error

    try:
        validate_csv_quotes(csv_text)
        rows = csv.reader(io.StringIO(csv_text, newline=""), strict=True)
        actual_header = next(rows)
        if actual_header != expected_header:
            raise ValueError(f"{name} does not match its tracked CSV schema.")
        for row_number, row in enumerate(rows, start=2):
            if any(value != "" for value in row) and len(row) != len(expected_header):
                raise ValueError(
                    f"{name} row {row_number} has {len(row)} fields; expected {len(expected_header)}."
                )
    except (csv.Error, StopIteration) as error:
        raise ValueError(f"Could not parse CSV data for {name}: {error}") from error


def initialize_registers() -> int:
    LOCAL.mkdir(mode=0o700, exist_ok=True)
    local_children()
    missing = []
    for name in REGISTER_FILES:
        destination = LOCAL / name
        if destination.is_symlink() or (destination.exists() and not destination.is_file()):
            raise ValueError(f"Expected a regular register file at local/{name}.")
        if not destination.exists():
            missing.append(name)

    created = 0
    if missing:
        with tempfile.TemporaryDirectory(prefix=".local-init-", dir=ROOT) as directory:
            staged = Path(directory)
            for name in missing:
                schema = ROOT / "templates" / "local" / name
                if schema.is_symlink() or not schema.is_file():
                    raise ValueError(f"Expected a regular schema at templates/local/{name}.")
                content = schema.read_bytes()
                validate_register_csv(name, content)
                target = staged / name
                target.write_bytes(content)
                target.chmod(0o600)
            for name in missing:
                # Publish a complete file atomically without replacing an existing register.
                os.link(staged / name, LOCAL / name)
                created += 1

    print(f"Created {created} missing register(s) in local/. Existing registers were kept.")
    return created


def read_site_bundle(bundle_path: Path) -> dict[str, bytes]:
    size = bundle_path.stat().st_size
    if size > MAX_SITE_BUNDLE_SIZE:
        raise ValueError(f"Site-data bundle exceeds the {MAX_SITE_BUNDLE_SIZE // (1024 * 1024)} MiB size limit.")
    try:
        raw = bundle_path.read_text(encoding="utf-8")
        bundle = json.loads(raw, object_pairs_hook=reject_duplicate_json_keys)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read a site-data JSON bundle: {error}") from error
    if not isinstance(bundle, dict) or set(bundle) != {"format", "version", "created_at", "files"}:
        raise ValueError("Site-data bundle has an unsupported structure.")
    if bundle["format"] != SITE_DATA_FORMAT or type(bundle["version"]) is not int or bundle["version"] != 1:
        raise ValueError("Site-data bundle format or version is not supported.")
    created_at = bundle["created_at"]
    if not isinstance(created_at, str):
        raise ValueError("Site-data bundle is missing its export timestamp.")
    try:
        datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Site-data bundle has an invalid export timestamp.") from error

    files = bundle["files"]
    if not isinstance(files, dict) or set(files) != set(SITE_DATA_FILES):
        raise ValueError("Bundle must contain exactly the six site CSV registers.")

    restored: dict[str, bytes] = {}
    for name in SITE_DATA_FILES:
        entry = files[name]
        if not isinstance(entry, dict) or set(entry) != {"sha256", "content"}:
            raise ValueError(f"Bundle entry for {name} has an unsupported structure.")
        digest = entry["sha256"]
        content = entry["content"]
        if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"Bundle entry for {name} has an invalid SHA-256 digest.")
        if not isinstance(content, str):
            raise ValueError(f"Bundle entry for {name} has no CSV text.")
        try:
            encoded = content.encode("utf-8")
        except UnicodeEncodeError as error:
            raise ValueError(f"Bundle entry for {name} contains invalid Unicode text.") from error
        if hashlib.sha256(encoded).hexdigest() != digest:
            raise ValueError(f"Bundle entry for {name} failed its SHA-256 check.")
        validate_register_csv(name, encoded)
        restored[name] = encoded
    return restored


def check_expected_hashes(expected_hashes: dict[str, str] | None) -> None:
    if expected_hashes is None:
        return
    if set(expected_hashes) != set(SITE_DATA_FILES):
        raise ValueError("Expected hashes must cover exactly the six registers.")
    for name, expected in expected_hashes.items():
        path = LOCAL / name
        if path.is_symlink() or not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f"Stale register snapshot: {name}; read fresh context and revise the patch.")


def restore_site_bundle(bundle_path: Path, replace: bool, *, expected_hashes: dict[str, str] | None = None) -> int:
    bundle_path = bundle_path.resolve()
    try:
        bundle_path.relative_to(LOCAL.resolve())
    except ValueError:
        pass
    else:
        raise ValueError("The restore bundle must be outside local/.")
    if not bundle_path.is_file():
        raise FileNotFoundError(f"Site-data bundle not found: {bundle_path}")

    # Validate all content before creating a backup or changing local files.
    contents = read_site_bundle(bundle_path)
    children = local_children()
    check_expected_hashes(expected_hashes)
    if children and not replace:
        raise ValueError("local/ already contains data. Import into an empty directory or pass --replace.")
    for name in SITE_DATA_FILES:
        destination = LOCAL / name
        if destination.is_symlink() or (destination.exists() and not destination.is_file()):
            raise ValueError(f"Refusing to replace a non-regular register path: {destination}")

    transaction = Path(tempfile.mkdtemp(prefix=".local-restore-site-", dir=ROOT))
    prepared = transaction / "new"
    previous = transaction / "previous"
    cleanup_transaction = True
    try:
        prepared.mkdir(mode=0o700)
        previous.mkdir(mode=0o700)
        for name, content in contents.items():
            output = prepared / name
            output.write_bytes(content)
            output.chmod(0o600)

        if children:
            backup_path = BACKUPS / f"before-restore-{timestamp()}.tar.gz"
            export_archive(backup_path)

        try:
            check_expected_hashes(expected_hashes)
            for name in SITE_DATA_FILES:
                destination = LOCAL / name
                old_path = previous / name
                if destination.exists():
                    destination.rename(old_path)
                (prepared / name).rename(destination)
        except BaseException as error:
            rollback_errors: list[BaseException] = []
            for name in reversed(SITE_DATA_FILES):
                destination = LOCAL / name
                old_path = previous / name
                try:
                    if not (prepared / name).exists():
                        destination.unlink(missing_ok=True)
                    if old_path.exists():
                        if destination.exists():
                            raise FileExistsError(f"Register was recreated during import: {destination}")
                        old_path.rename(destination)
                except BaseException as rollback_error:
                    rollback_errors.append(rollback_error)
            if rollback_errors:
                cleanup_transaction = False
                raise OSError(
                    f"Import failed and rollback was incomplete. Staged old files were preserved in {transaction}."
                ) from error
            raise
    finally:
        if cleanup_transaction:
            shutil.rmtree(transaction, ignore_errors=True)

    print(f"Imported {len(contents)} site registers from {bundle_path} into local/.")
    print("Other local files and planning notes were preserved.")
    return len(contents)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Initialize, back up and restore Git-ignored local data.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init", help="create missing local registers from their tracked schemas")
    export = commands.add_parser("export", help="create a .tar.gz backup of local/")
    export.add_argument("archive", nargs="?", help="output path (default: backups/local-data-<time>.tar.gz)")
    restore = commands.add_parser("restore", help="restore a full tar backup or site-data JSON bundle into local/")
    restore.add_argument("archive", help=".tar.gz full-workspace backup or site-data .json bundle")
    restore.add_argument("--replace", action="store_true", help="replace existing local data after backing it up")
    return parser.parse_args()


def main() -> int:
    arguments = parse_args()
    try:
        if arguments.command == "init":
            initialize_registers()
        elif arguments.command == "export":
            destination = resolve_archive(arguments.archive)
            export_archive(destination)
        else:
            archive = resolve_archive(arguments.archive)
            if archive.suffix.lower() == ".json":
                restore_site_bundle(archive, arguments.replace)
            else:
                restore_archive(archive, arguments.replace)
    except (OSError, ValueError, tarfile.TarError) as error:
        print(f"Local data operation failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
