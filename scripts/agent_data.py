#!/usr/bin/env python3
"""Preview or apply a structured, validated patch to the six working registers."""

from __future__ import annotations

import argparse
import csv
from datetime import datetime, timezone
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import re
import sys
import tempfile

from agent_context import KEY_FIELDS, ROOT, load_registers, read_register
from csv_support import REGISTER_FILES


def script_module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


checks = script_module("agent_checks", "check-project.py")
local_data = script_module("agent_local_data", "local-data.py")


def unique_object(pairs: list[tuple[str, object]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def string_fields(value: object, headers: list[str], label: str) -> dict[str, str]:
    if not isinstance(value, dict) or not value:
        raise ValueError(f"{label} must be a non-empty object of CSV string fields.")
    if set(value) - set(headers):
        raise ValueError(f"{label}: unknown columns {sorted(set(value) - set(headers))}.")
    if any(not isinstance(field, str) for field in value.values()):
        raise ValueError(f"{label}: use strings for CSV fields, including numbers; use empty strings for unknowns.")
    return value


def prepare_patch(root: Path, proposal: object) -> tuple[dict[str, bytes], dict[str, str], list[str]]:
    if not isinstance(proposal, dict) or set(proposal) != {"format", "version", "expected", "changes"}:
        raise ValueError("Patch needs exactly format, version, expected, and changes.")
    if proposal["format"] != "pc-hardware-plan-register-patch" or type(proposal["version"]) is not int or proposal["version"] != 1:
        raise ValueError("Unsupported register patch format or version.")
    expected = proposal["expected"]
    if not isinstance(expected, dict) or set(expected) != set(REGISTER_FILES) or any(
        not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value) for value in expected.values()
    ):
        raise ValueError("expected must contain SHA-256 hashes for exactly the six registers.")
    changes = proposal["changes"]
    if not isinstance(changes, dict) or not changes or set(changes) - set(REGISTER_FILES):
        raise ValueError("changes must name supported register files only, with at least one change.")
    source, registers = load_registers(root)
    if source != "local":
        raise ValueError("Updates require all six working local registers; schemas cannot be modified.")
    contents = {}
    for name in REGISTER_FILES:
        path = root / "local" / name
        if path.is_symlink():
            raise ValueError(f"Refusing a symlink register: {name}")
        contents[name] = path.read_bytes()
        if hashlib.sha256(contents[name]).hexdigest() != expected[name]:
            raise ValueError(f"Stale register snapshot: {name}; read fresh context and revise the patch.")
        # Parse the same bytes that were hashed, rather than a previous read.
        headers, records = read_register(contents[name])
        registers[name].update(headers=headers, records=records)
    summary = []
    for name, operations in changes.items():
        if not isinstance(operations, list) or not operations:
            raise ValueError(f"{name}: provide a non-empty list of operations.")
        headers = registers[name]["headers"]
        records = registers[name]["records"]
        keys = KEY_FIELDS.get(name)
        for operation in operations:
            if not isinstance(operation, dict):
                raise ValueError(f"{name}: operation must be an object.")
            op = operation.get("op")
            if op == "insert" and set(operation) == {"op", "record"}:
                fields = string_fields(operation["record"], headers, name)
                record = {header: fields.get(header, "") for header in headers}
                if record in records:
                    raise ValueError(f"{name}: duplicate record insertion.")
                records.append(record)
                summary.append(f"{name}: insert {json.dumps({key: record[key] for key in keys}) if keys else 'dated observation'}")
            elif op == "update" and set(operation) == {"op", "key", "set"}:
                if keys is None:
                    raise ValueError("Market observations are append-only; insert a new dated observation.")
                key = string_fields(operation["key"], headers, f"{name} key")
                fields = string_fields(operation["set"], headers, f"{name} set")
                if set(key) != set(keys) or any(not value.strip() for value in key.values()):
                    raise ValueError(f"{name}: key must contain exactly {keys} with non-empty values.")
                if set(fields) & set(keys):
                    raise ValueError(f"{name}: stable key fields cannot be changed.")
                matches = [record for record in records if all(record[field] == value for field, value in key.items())]
                if len(matches) != 1:
                    raise ValueError(f"{name}: update key must match exactly one existing record.")
                matches[0].update(fields)
                summary.append(f"{name}: update {json.dumps(key)} fields {', '.join(fields)}")
            else:
                raise ValueError(f"{name}: supported operations are insert(record) and update(key, set).")
        output = io.StringIO(newline="")
        writer = csv.DictWriter(output, fieldnames=headers, lineterminator="\n")
        writer.writeheader()
        writer.writerows(records)
        contents[name] = output.getvalue().encode("utf-8")

    tables = {}
    for name, content in contents.items():
        headers, records = read_register(content)
        tables[name] = (headers, records)
    checks.ERRORS.clear()
    previous_root = checks.ROOT
    checks.ROOT = root
    try:
        checks.check_register_schemas(tables)
        checks.check_register_records(tables)
    finally:
        checks.ROOT = previous_root
    if checks.ERRORS:
        raise ValueError("Candidate register validation failed:\n" + "\n".join(checks.ERRORS))
    return contents, expected, summary


def apply_patch(root: Path, proposal: object, *, write: bool = False) -> list[str]:
    contents, expected, summary = prepare_patch(root, proposal)
    if write:
        # Reuse the backup and rollback path already used by site-data imports.
        bundle = {"format": local_data.SITE_DATA_FORMAT, "version": 1,
                  "created_at": datetime.now(timezone.utc).isoformat(),
                  "files": {name: {"content": content.decode("utf-8"), "sha256": hashlib.sha256(content).hexdigest()}
                            for name, content in contents.items()}}
        local_data.ROOT = root
        local_data.LOCAL = root / "local"
        local_data.LOCAL_README = root / "local" / "README.md"
        local_data.BACKUPS = root / "backups"
        with tempfile.TemporaryDirectory(prefix="pc-planner-patch-") as temporary:
            path = Path(temporary) / "site-data.json"
            path.touch(mode=0o600)
            path.write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")
            local_data.restore_site_bundle(path, replace=True, expected_hashes=expected)
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("patch", type=Path, help="private JSON proposal (store under local/planning/)")
    parser.add_argument("--write", action="store_true", help="back up and apply; default only validates and previews")
    arguments = parser.parse_args()
    try:
        proposal = json.loads(arguments.patch.read_text(encoding="utf-8"), object_pairs_hook=unique_object)
        summary = apply_patch(ROOT, proposal, write=arguments.write)
        print("Applied validated patch." if arguments.write else "Valid dry run; no files changed. Use --write to apply.")
        for line in summary:
            print(f"- {line}")
    except (OSError, ValueError, csv.Error) as error:
        print(f"Agent data update failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
