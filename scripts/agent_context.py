#!/usr/bin/env python3
"""Describe the planner's canonical registers and batch work for a repository agent."""

from __future__ import annotations

import argparse
import csv
from datetime import date
import hashlib
import io
import json
from pathlib import Path
import re
import sys

from csv_support import REGISTER_FILES, validate_csv_quotes

ROOT = Path(__file__).resolve().parent.parent
KEY_FIELDS = {
    "assets.csv": ("record_id",),
    "purchases.csv": ("record_id",),
    "organizations.csv": ("portfolio_id",),
    "use-cases.csv": ("use_case_id",),
    "value-rankings.csv": ("item_id", "use_case_id"),
}


def read_register(content: bytes) -> tuple[list[str], list[dict[str, str]]]:
    text = content.decode("utf-8-sig")
    validate_csv_quotes(text)
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    headers = next(reader, [])
    if not headers or any(not name.strip() for name in headers) or len(headers) != len(set(headers)):
        raise ValueError("CSV needs a non-empty, unique header.")
    records = []
    for values in reader:
        if not any(value != "" for value in values):
            continue
        if len(values) != len(headers):
            raise ValueError("CSV row width does not match the header.")
        records.append(dict(zip(headers, values, strict=True)))
    return headers, records


def load_registers(root: Path, source: str | None = None) -> tuple[str, dict[str, dict]]:
    present = [(root / "local" / name).is_file() for name in REGISTER_FILES]
    if source is None:
        if any(present) and not all(present):
            raise ValueError("local/ contains an incomplete register set; restore the missing files first.")
        source = "local" if all(present) else "schemas"
    directory = root / ("local" if source == "local" else "templates/local")
    registers = {}
    for name in REGISTER_FILES:
        path = directory / name
        content = path.read_bytes()
        headers, records = read_register(content)
        schema_headers, schema_records = read_register((root / "templates/local" / name).read_bytes())
        if headers != schema_headers or schema_records:
            raise ValueError(f"{name}: invalid tracked schema or mismatched working header.")
        registers[name] = {
            "path": path.relative_to(root).as_posix(),
            "sha256": hashlib.sha256(content).hexdigest(),
            "headers": headers,
            "records": records,
        }
    return source, registers


def historical_listing(status: str) -> bool:
    words = re.split(r"[_\s-]+", status.lower().strip())
    for index, word in enumerate(words):
        terminal = word in {"sold", "expired", "withdrawn", "rejected", "purchased", "unavailable"}
        out_of_stock = words[index:index + 3] == ["out", "of", "stock"]
        negated = bool(set(words[max(0, index - 2):index]) & {"not", "no", "never"})
        if (terminal or out_of_stock) and not negated:
            return True
    return False


def build_context(root: Path, *, as_of: date | None = None, source: str | None = None,
                  portfolio: str = "", record_id: str = "") -> dict:
    today = as_of or date.today()
    source, registers = load_registers(root, source)
    organizations = registers["organizations.csv"]["records"]
    purchases = registers["purchases.csv"]["records"]
    assets = registers["assets.csv"]["records"]
    rankings = registers["value-rankings.csv"]["records"]
    if portfolio and not any(row.get("portfolio_id") == portfolio for row in organizations):
        raise ValueError(f"Unknown portfolio: {portfolio}")
    items = {row.get("record_id", ""): row for row in purchases + assets}
    if record_id and record_id not in items:
        raise ValueError(f"Unknown purchase or asset record: {record_id}")
    if record_id and portfolio and items[record_id].get("portfolio_id") != portfolio:
        raise ValueError(f"Record {record_id} does not belong to portfolio {portfolio}.")

    def in_scope(row: dict) -> bool:
        return (not portfolio or row.get("portfolio_id") == portfolio) and (not record_id or row.get("record_id") == record_id)

    tasks = [
        {"id": "refresh-listings", "title": "Refresh listing evidence", "description": "Recheck dated listing evidence and record what changed. Preserve sold and expired examples as history.", "entries": []},
        {"id": "complete-evidence", "title": "Fill evidence gaps", "description": "Find missing prices, price gates, source links, and shipping/return terms. Keep unverifiable facts unknown.", "entries": []},
        {"id": "review-scope", "title": "Resolve planning scope", "description": "Review unassigned records and recorded portfolio questions. Use existing evidence before asking the user.", "entries": []},
        {"id": "review-assets", "title": "Review recorded asset actions", "description": "Check the inventory's recorded actions. Ask the user only for physical tests, measurements, or ownership facts the agent cannot establish.", "entries": []},
    ]

    def entry(name: str, row: dict, reasons: list[str]) -> dict:
        keys = KEY_FIELDS[name]
        return {"register": name, "key": {key: row.get(key, "") for key in keys},
                "portfolio_id": row.get("portfolio_id", ""),
                "title": row.get("item_or_spec") or row.get("manufacturer_model") or row.get("display_name") or row.get(keys[0], ""),
                "status": row.get("status", ""), "reasons": reasons}

    for row in purchases:
        if not in_scope(row):
            continue
        if row.get("record_type") == "listing" and not historical_listing(row.get("status", "")):
            observed = row.get("observed_date", "")
            try:
                observed_date = date.fromisoformat(observed)
                if observed_date.isoformat() != observed:
                    raise ValueError("Observation date must be YYYY-MM-DD.")
                age = (today - observed_date).days
                reasons = [f"Recorded observation is {age} days old ({observed})."] if age > 30 else []
                if age < 0:
                    reasons = [f"Observation date is in the future ({observed}); verify it."]
            except ValueError:
                reasons = ["Observation date is missing or invalid."]
            if reasons:
                tasks[0]["entries"].append(entry("purchases.csv", row, reasons))
            evidence_fields = {"unit_price_usd": "unit price", "price_gate_usd": "price ceiling", "url": "source link", "shipping_returns": "shipping/return terms"}
            missing = [label for field, label in evidence_fields.items() if not row.get(field, "").strip()]
            if missing:
                tasks[1]["entries"].append(entry("purchases.csv", row, [f"Missing: {', '.join(missing)}."]))
        if row.get("portfolio_id", "").upper() == "UNASSIGNED":
            tasks[2]["entries"].append(entry("purchases.csv", row, ["Planning portfolio is unassigned; do not infer legal ownership."]))
    for row in assets:
        if not in_scope(row):
            continue
        if row.get("portfolio_id", "").upper() == "UNASSIGNED":
            tasks[2]["entries"].append(entry("assets.csv", row, ["Planning portfolio is unassigned; do not infer legal ownership."]))
        if row.get("record_action", "").strip():
            tasks[3]["entries"].append(entry("assets.csv", row, [row["record_action"]]))
    for row in organizations:
        if (not portfolio or row.get("portfolio_id") == portfolio) and not record_id and row.get("open_questions", "").strip():
            tasks[2]["entries"].append(entry("organizations.csv", row, [row["open_questions"]]))

    roles = {row.get("use_case_id", ""): row.get("display_name", "") for row in registers["use-cases.csv"]["records"]}
    recommendations = []
    asset_ids = {row.get("record_id") for row in assets}
    for row in rankings:
        item = items.get(row.get("item_id", ""))
        try:
            first = int(row.get("rank", "")) == 1
        except ValueError:
            first = False
        if not item or not in_scope(item) or not first:
            continue
        recommendations.append({**row, "title": item.get("item_or_spec") or item.get("manufacturer_model") or row["item_id"],
                                "register": "assets.csv" if row["item_id"] in asset_ids else "purchases.csv",
                                "portfolio_id": item.get("portfolio_id", ""),
                                "use_case_label": roles.get(row.get("use_case_id", ""), row.get("use_case_id", "")),
                                "status": item.get("status", "existing asset")})
    return {"format": "pc-hardware-plan-agent-context", "version": 1, "as_of": today.isoformat(),
            "source": source, "scope": {"portfolio_id": portfolio, "record_id": record_id},
            "freshness_days": 30, "registers": registers, "tasks": tasks,
            "recorded_recommendations": recommendations,
            "workflow": "Read AGENTS.md, agent/workflow.md, and docs/agent-workflow.md. Run npm run --silent agent:context -- --json before changing records. Research and maintain the canonical registers with evidence; ask only for facts or decisions requiring the user. Run npm run check after register changes. Follow the workspace’s deployment instructions when refreshing the dashboard."}


def text_context(context: dict) -> str:
    lines = [f"PC & Server Register agent context — {context['as_of']} ({context['source']})", context["workflow"], "",
             "Register snapshot (use these exact hashes in an agent patch):"]
    for name, register in context["registers"].items():
        lines.append(f"- {name}: {len(register['records'])} records; sha256 {register['sha256']}")
    lines.extend(["", "Agent work batches (freshness threshold: more than 30 days):"])
    for task in context["tasks"]:
        lines.append(f"- {task['title']}: {len(task['entries'])} records. {task['description']}")
        for item in task["entries"][:8]:
            lines.append(f"  {item['register']} {json.dumps(item['key'])}: {' '.join(item['reasons'])}")
        if len(task["entries"]) > 8:
            lines.append("  Use --json for the full batch and source records.")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="emit complete machine-readable context")
    parser.add_argument("--portfolio", default="", help="focus tasks on one planning portfolio")
    parser.add_argument("--record", default="", help="focus tasks on one purchase or asset record")
    parser.add_argument("--as-of", type=date.fromisoformat, help="evaluate freshness on this ISO date")
    parser.add_argument("--build-dir", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--source", choices=("local", "schemas"), help=argparse.SUPPRESS)
    arguments = parser.parse_args()
    try:
        context = build_context(arguments.build_dir or ROOT, as_of=arguments.as_of, source=arguments.source,
                                portfolio=arguments.portfolio, record_id=arguments.record)
        print(json.dumps(context, indent=2, ensure_ascii=False) if arguments.json else text_context(context))
    except (OSError, ValueError, csv.Error) as error:
        print(f"Agent context failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
