#!/usr/bin/env python3
"""Validate the planning registers and local document links without dependencies."""

from __future__ import annotations

import argparse
import csv
from html.parser import HTMLParser
import io
import math
import os
import re
import subprocess
import sys
from datetime import date
from pathlib import Path
from urllib.parse import unquote, urlsplit

from csv_support import REGISTER_FILES, read_schema_header, validate_csv_quotes


ROOT = Path(__file__).resolve().parent.parent
CSV_NAMES = REGISTER_FILES
PUBLIC_ROOT_FILES = ("index.html", "favicon.svg", "README.md", "LICENSE", "LICENSE-CC0")
ERRORS: list[str] = []


def fail(message: str) -> None:
    ERRORS.append(message)


def read_csv(relative: str) -> tuple[list[str], list[dict[str, str]]]:
    path = ROOT / relative
    try:
        text = path.read_text(encoding="utf-8-sig")
        validate_csv_quotes(text)
        with io.StringIO(text, newline="") as source:
            reader = csv.reader(source, strict=True)
            headers = next(reader, [])
            if not headers:
                fail(f"{relative}: missing CSV header")
                return [], []
            if any(not header.strip() for header in headers):
                fail(f"{relative}: empty CSV column name")
            if len(headers) != len(set(headers)):
                fail(f"{relative}: duplicate CSV column names")
            rows = []
            for line, values in enumerate(reader, start=2):
                if not any(value != "" for value in values):
                    continue
                if len(values) > len(headers):
                    fail(f"{relative}:{line}: row has more values than the header")
                    continue
                if len(values) < len(headers):
                    fail(f"{relative}:{line}: row has fewer values than the header")
                    continue
                rows.append(dict(zip(headers, values, strict=True)))
            return headers, rows
    except (OSError, UnicodeError, csv.Error, ValueError) as error:
        fail(f"{relative}: cannot read valid CSV ({error})")
        return [], []


def unique_ids(path: str, rows: list[dict[str, str]], key: str) -> set[str]:
    values = [row.get(key, "") for row in rows]
    if any(not value for value in values):
        fail(f"{path}: every row needs {key}")
    duplicates = sorted(value for value in set(values) if values.count(value) > 1)
    if duplicates:
        fail(f"{path}: duplicate {key}: {', '.join(duplicates)}")
    return set(values)


def check_dates(path: str, rows: list[dict[str, str]], fields: tuple[str, ...]) -> None:
    for line, row in enumerate(rows, start=2):
        for field in fields:
            value = row.get(field, "")
            if not value:
                continue
            try:
                if date.fromisoformat(value).isoformat() != value:
                    raise ValueError("not canonical ISO format")
            except ValueError:
                fail(f"{path}:{line}: {field} must be YYYY-MM-DD, got {value!r}")


def check_nonnegative_numbers(path: str, rows: list[dict[str, str]], fields: tuple[str, ...]) -> None:
    for line, row in enumerate(rows, start=2):
        for field in fields:
            value = row.get(field, "")
            if not value:
                continue
            try:
                number = float(value)
                if not math.isfinite(number) or number < 0:
                    raise ValueError("non-finite or negative value")
            except ValueError:
                fail(f"{path}:{line}: {field} must be a finite non-negative number, got {value!r}")


def check_register_schemas(tables: dict[str, tuple[list[str], list[dict[str, str]]]]) -> None:
    schema_dir = ROOT / "templates" / "local"
    actual_names = {path.name for path in schema_dir.glob("*.csv")}
    if actual_names != set(CSV_NAMES):
        fail("templates/local/: must contain exactly the six supported register schemas")
    for name in CSV_NAMES:
        try:
            headers = read_schema_header((schema_dir / name).read_text(encoding="utf-8"))
        except (OSError, UnicodeError, csv.Error, ValueError) as error:
            fail(f"templates/local/{name}: {error}")
            continue
        actual = tables.get(name)
        if actual and actual[0] != headers:
            fail(f"local/{name}: CSV headers do not match templates/local/{name}")


def check_tracked_ignored_paths() -> None:
    # Source archives also support npm run check and have no Git index.
    if not (ROOT / ".git").exists():
        return
    try:
        tracked = subprocess.run(
            ["git", "ls-files", "--cached", "--ignored", "--exclude-from=.gitignore", "-z"],
            cwd=ROOT, capture_output=True, check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        fail("Could not check the Git index against .gitignore.")
        return
    for path in tracked.split(b"\0"):
        if path:
            fail(f"{os.fsdecode(path)!r}: tracked in Git despite matching .gitignore")


def check_build_inputs(include_local: bool) -> int:
    # Only examine public trees and the registers selected for this build.
    for name in PUBLIC_ROOT_FILES:
        path = ROOT / name
        if path.is_symlink() or not path.is_file():
            fail(f"{name}: expected a regular build source file")
    for name in ("docs", "templates", "web"):
        directory = ROOT / name
        if directory.is_symlink() or not directory.is_dir():
            fail(f"{name}/: expected a regular source directory")
            continue
        for path in directory.rglob("*"):
            if path.is_symlink():
                fail(f"{path.relative_to(ROOT)}: build sources cannot contain symlinks")

    tables = {}
    if include_local:
        local_dir = ROOT / "local"
        if local_dir.is_symlink():
            fail("local/: working register directory cannot be a symlink")
        elif not local_dir.is_dir():
            fail("local/: expected a working register directory")
        else:
            for name in CSV_NAMES:
                path = local_dir / name
                if path.is_symlink():
                    fail(f"local/{name}: working registers cannot be symlinks")
                elif not path.is_file():
                    fail(f"Missing local dataset: local/{name}. Run npm run data:init or restore a backup.")
                else:
                    tables[name] = read_csv(f"local/{name}")
    check_register_schemas(tables)
    check_markdown_links(published_only=True)
    check_repository_map()
    if ERRORS:
        print("Build input checks failed:", file=sys.stderr)
        for error in ERRORS:
            print(f"- {error}", file=sys.stderr)
        return 1
    print("Build input checks passed: six validated register schemas" + (" and local datasets." if include_local else "."))
    return 0


def strip_fenced_code(markdown: str) -> str:
    lines = []
    marker = ""
    for line in markdown.splitlines():
        if marker:
            closing = re.fullmatch(r" {0,3}(`{3,}|~{3,})[ \t]*", line)
            if closing and closing[1][0] == marker[0] and len(closing[1]) >= len(marker):
                marker = ""
            lines.append("")
            continue
        opening = re.match(r"^ {0,3}(`{3,}|~{3,})(.*)$", line)
        if opening and not (opening[1][0] == "`" and "`" in opening[2]):
            marker = opening[1]
            lines.append("")
        else:
            lines.append(line)
    return "\n".join(lines)


def is_published_source(path: Path) -> bool:
    """Mirror the static source boundary; repository procedures are never public links."""
    relative = path.relative_to(ROOT)
    if not relative.parts:
        return False
    if relative.as_posix() in PUBLIC_ROOT_FILES:
        return True
    if relative.parts[0] == "docs":
        return relative.suffix == ".md"
    if relative.parts[0] == "web" and relative.suffix == ".css":
        return True
    return relative.parent.as_posix() == "templates/local" and relative.name in CSV_NAMES


def check_markdown_links(published_only: bool = False) -> None:
    link_pattern = re.compile(r"!?(?:\[[^\]]*\])\(([^)]+)\)")

    def heading_ids(markdown: str) -> set[str]:
        ids: set[str] = set()
        for match in re.finditer(r"^#{1,6}\s+(.+)$", strip_fenced_code(markdown), flags=re.MULTILINE):
            heading = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", match.group(1))
            heading = re.sub(r"`([^`]+)`", r"\1", heading)
            heading = re.sub(r"\*\*([^*]+)\*\*", r"\1", heading)
            heading = re.sub(r"__([^_]+)__", r"\1", heading)
            heading = re.sub(r"(^|\s)\*([^*]+)\*(?=\s|[.,;:!?)]|$)", r"\1\2", heading)
            heading = (
                heading.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&#039;")
                .lower()
            )
            base = re.sub(r"[^a-z0-9]+", "-", heading).strip("-") or "section"
            slug = base
            suffix = 2
            while slug in ids:
                slug = f"{base}-{suffix}"
                suffix += 1
            ids.add(slug)
        return ids

    pages = [ROOT / "README.md", *ROOT.glob("docs/**/*.md")]
    if not published_only:
        pages = [*ROOT.glob("*.md"), *ROOT.glob("docs/**/*.md"), *ROOT.glob("templates/**/*.md"), *ROOT.glob("agent/**/*.md")]
        pages.extend(path for path in (ROOT / "web" / "README.md", ROOT / "local" / "README.md") if path.is_file())
    for path in sorted(pages):
        text = path.read_text(encoding="utf-8")
        text = strip_fenced_code(text)
        anchors = heading_ids(text)
        for target in link_pattern.findall(text):
            target = target.strip().split(maxsplit=1)[0].strip("<>")
            parsed = urlsplit(target)
            if parsed.scheme or parsed.netloc:
                continue
            relative_path = unquote(parsed.path)
            resolved = (path.parent / relative_path).resolve() if relative_path else path
            if not resolved.is_relative_to(ROOT):
                fail(f"{path.relative_to(ROOT)}: document link escapes the project: {target!r}")
                continue
            if is_published_source(path) and not is_published_source(resolved):
                fail(f"{path.relative_to(ROOT)}: link target is not published on the site: {target!r}")
                continue
            if not resolved.exists():
                fail(f"{path.relative_to(ROOT)}: missing local link target {relative_path!r}")
                continue
            if parsed.fragment and resolved.suffix.lower() == ".md":
                target_anchors = anchors if resolved == path else heading_ids(resolved.read_text(encoding="utf-8"))
                fragment = unquote(parsed.fragment)
                if fragment not in target_anchors:
                    fail(f"{path.relative_to(ROOT)}: missing heading #{fragment} in {resolved.relative_to(ROOT)}")


def check_repository_map() -> None:
    readme = strip_fenced_code((ROOT / "README.md").read_text(encoding="utf-8"))
    section = re.search(
        r"^## Repository map[ \t]*\n(.*?)(?=^## |\Z)",
        readme,
        flags=re.MULTILINE | re.DOTALL,
    )
    if not section:
        fail("README.md: missing ## Repository map section")
        return

    paths = [
        unquote(urlsplit(match.group(1)).path)
        for match in re.finditer(
            r"^[ \t]*[-*][ \t]+\[[^\]]+\]\(([^)]+)\)",
            section.group(1),
            flags=re.MULTILINE,
        )
    ]
    duplicates = sorted(path for path in set(paths) if paths.count(path) > 1)
    if duplicates:
        fail(f"README.md: duplicate repository map entries: {', '.join(duplicates)}")

    mapped = set(paths)
    docs = {page.relative_to(ROOT).as_posix() for page in (ROOT / "docs").rglob("*.md")}
    schemas = {f"templates/local/{name}" for name in CSV_NAMES}
    for path in sorted(docs - mapped):
        fail(f"README.md: docs page is missing from ## Repository map: {path}")
    for path in sorted(schemas - mapped):
        fail(f"README.md: register schema is missing from ## Repository map: {path}")
    for path in sorted(mapped - docs - schemas):
        fail(f"README.md: unexpected target in ## Repository map: {path}")


def check_frontend_references() -> None:
    def check_reference(source: Path, reference: str) -> None:
        parsed = urlsplit(reference)
        if parsed.scheme or parsed.netloc or not parsed.path:
            return
        target = (source.parent / unquote(parsed.path)).resolve()
        try:
            target.relative_to(ROOT)
        except ValueError:
            fail(f"{source.relative_to(ROOT)}: frontend reference escapes the project: {reference!r}")
            return
        if not target.is_file() and target.suffix == ".js":
            typescript_source = target.with_suffix(".ts")
            if typescript_source.is_file():
                target = typescript_source
        if not target.is_file():
            fail(f"{source.relative_to(ROOT)}: missing frontend reference {reference!r}")

    class AssetParser(HTMLParser):
        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            values = dict(attrs)
            if tag == "script" and values.get("src"):
                check_reference(ROOT / "index.html", values["src"] or "")
            if tag == "link" and values.get("href"):
                rel = set((values.get("rel") or "").lower().split())
                if rel & {"stylesheet", "icon"}:
                    check_reference(ROOT / "index.html", values["href"] or "")

    parser = AssetParser()
    parser.feed((ROOT / "index.html").read_text(encoding="utf-8"))
    import_pattern = re.compile(r"\b(?:from\s*|import\s*(?:\(\s*)?)[\"'](\.{1,2}/[^\"']+)[\"']")
    for source in sorted((ROOT / "web").rglob("*.ts")):
        text = source.read_text(encoding="utf-8")
        for reference in import_pattern.findall(text):
            check_reference(source, reference)


def check_register_records(tables: dict[str, tuple[list[str], list[dict[str, str]]]], csv_prefix: str = "local") -> None:
    """Validate all related records together, including an agent update candidate."""
    # Browser and dashboard joins use exact stored IDs; never validate trimmed substitutes.
    for name, (_, rows) in tables.items():
        for line, row in enumerate(rows, start=2):
            for field in ("record_id", "portfolio_id", "parent_asset_id", "item_id", "use_case_id"):
                value = row.get(field, "")
                if value != value.strip():
                    fail(f"{csv_prefix}/{name}:{line}: {field} must not contain surrounding whitespace")

    org_rows = tables.get("organizations.csv", ([], []))[1]
    org_ids = unique_ids(f"{csv_prefix}/organizations.csv", org_rows, "portfolio_id")
    use_case_rows = tables.get("use-cases.csv", ([], []))[1]
    use_case_ids = unique_ids(f"{csv_prefix}/use-cases.csv", use_case_rows, "use_case_id")
    if any(not row.get("display_name") for row in use_case_rows):
        fail(f"{csv_prefix}/use-cases.csv: every use case needs a display_name")
    seen_orders: set[int] = set()
    for line, row in enumerate(use_case_rows, start=2):
        try:
            order = int(row.get("sort_order", ""))
            if order in seen_orders:
                fail(f"{csv_prefix}/use-cases.csv:{line}: sort_order values must be unique")
            seen_orders.add(order)
        except ValueError:
            fail(f"{csv_prefix}/use-cases.csv:{line}: sort_order must be an integer")
    for line, row in enumerate(org_rows, start=2):
        if not row.get("short_label"):
            fail(f"{csv_prefix}/organizations.csv:{line}: every portfolio needs a short_label")

    purchases = tables.get("purchases.csv", ([], []))[1]
    assets = tables.get("assets.csv", ([], []))[1]
    purchase_ids = unique_ids(f"{csv_prefix}/purchases.csv", purchases, "record_id")
    asset_ids = unique_ids(f"{csv_prefix}/assets.csv", assets, "record_id")
    if purchase_ids & asset_ids:
        fail(f"{csv_prefix}/: assets and purchases share record_id values: {', '.join(sorted(purchase_ids & asset_ids))}")
    parents = {}
    for line, row in enumerate(assets, start=2):
        parent = row.get("parent_asset_id", "")
        if not parent or parent == "MULTIPLE":
            # Existing group records use this marker until individual assets are known.
            continue
        if parent not in asset_ids:
            fail(f"{csv_prefix}/assets.csv:{line}: unknown parent_asset_id {parent!r}")
        else:
            parents[row.get("record_id", "")] = parent
    checked: set[str] = set()
    for record_id in parents:
        chain: list[str] = []
        positions: dict[str, int] = {}
        current = record_id
        while current in parents and current not in checked:
            if current in positions:
                cycle = chain[positions[current]:] + [current]
                fail(f"{csv_prefix}/assets.csv: parent_asset_id cycle: {' -> '.join(cycle)}")
                break
            positions[current] = len(chain)
            chain.append(current)
            current = parents[current]
        checked.update(chain)
    for path, rows in ((f"{csv_prefix}/purchases.csv", purchases), (f"{csv_prefix}/assets.csv", assets)):
        for line, row in enumerate(rows, start=2):
            portfolio = row.get("portfolio_id", "")
            if portfolio not in org_ids:
                fail(f"{path}:{line}: unknown portfolio_id {portfolio!r}")
    check_dates(f"{csv_prefix}/purchases.csv", purchases, ("observed_date",))
    check_nonnegative_numbers(f"{csv_prefix}/purchases.csv", purchases, ("unit_price_usd", "quantity", "budget_usd", "price_gate_usd"))

    rankings = tables.get("value-rankings.csv", ([], []))[1]
    seen_pairs: set[tuple[str, str]] = set()
    seen_ranks: set[tuple[str, str]] = set()
    for line, row in enumerate(rankings, start=2):
        item_id = row.get("item_id", "")
        role_id = row.get("use_case_id", "")
        if item_id not in purchase_ids | asset_ids:
            fail(f"{csv_prefix}/value-rankings.csv:{line}: unknown item_id {item_id!r}")
        if role_id not in use_case_ids:
            fail(f"{csv_prefix}/value-rankings.csv:{line}: unknown use_case_id {role_id!r}")
        pair = (item_id, role_id)
        if pair in seen_pairs:
            fail(f"{csv_prefix}/value-rankings.csv:{line}: duplicate item/use-case ranking {pair}")
        seen_pairs.add(pair)
        try:
            rank = int(row.get("rank", ""))
            if rank < 1:
                raise ValueError("rank must be positive")
            rank_key = (role_id, str(rank))
            if rank_key in seen_ranks:
                fail(f"{csv_prefix}/value-rankings.csv:{line}: duplicate rank {rank} for {role_id}")
            seen_ranks.add(rank_key)
        except ValueError:
            fail(f"{csv_prefix}/value-rankings.csv:{line}: rank must be a positive integer")

    observations = tables.get("market-observations.csv", ([], []))[1]
    check_dates(f"{csv_prefix}/market-observations.csv", observations, ("observation_date",))
    for line, row in enumerate(observations, start=2):
        if not row.get("observation_date"):
            fail(f"{csv_prefix}/market-observations.csv:{line}: every observation needs observation_date")
    check_nonnegative_numbers(f"{csv_prefix}/market-observations.csv", observations, ("listed_price_usd", "shipping_usd", "delivered_price_usd"))
    for line, row in enumerate(observations, start=2):
        parts = [row.get(field, "") for field in ("listed_price_usd", "shipping_usd", "delivered_price_usd")]
        if all(parts):
            try:
                listed, shipping, delivered = map(float, parts)
            except ValueError:
                continue  # Invalid numbers were reported above.
            if abs(listed + shipping - delivered) > 0.02:
                fail(f"{csv_prefix}/market-observations.csv:{line}: delivered price does not equal listed price plus shipping")



def main() -> int:
    tables: dict[str, tuple[list[str], list[dict[str, str]]]] = {}
    local_dir = ROOT / "local"
    schema_dir = ROOT / "templates" / "local"
    local_presence = [(local_dir / name).is_file() for name in CSV_NAMES]
    if any(local_presence) and not all(local_presence):
        missing = [name for name, present in zip(CSV_NAMES, local_presence, strict=True) if not present]
        fail(f"local/: incomplete register set; missing {', '.join(missing)}")
    csv_dir = local_dir if all(local_presence) else schema_dir
    csv_prefix = str(csv_dir.relative_to(ROOT))
    for name in CSV_NAMES:
        path = csv_dir / name
        if not path.is_file():
            fail(f"{path.relative_to(ROOT)}: missing CSV register")
            continue
        tables[path.name] = read_csv(str(path.relative_to(ROOT)))

    check_register_schemas(tables)
    check_register_records(tables, csv_prefix)
    check_tracked_ignored_paths()
    check_markdown_links()
    check_repository_map()
    check_frontend_references()
    if ERRORS:
        print("Project checks failed:")
        for error in ERRORS:
            print(f"- {error}")
        return 1
    print(f"Project checks passed: {len(tables)} CSV registers from {csv_prefix}/, {len(tables.get('purchases.csv', ([], []))[1])} purchase records, {len(tables.get('assets.csv', ([], []))[1])} assets, {len(tables.get('value-rankings.csv', ([], []))[1])} rankings, and local Markdown paths and heading anchors.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", action="store_true", help="validate inputs for a site build")
    parser.add_argument("--local-data", action="store_true", help="validate working CSVs for a local-data build")
    arguments = parser.parse_args()
    if arguments.local_data and not arguments.build:
        parser.error("--local-data requires --build")
    sys.exit(check_build_inputs(arguments.local_data) if arguments.build else main())
