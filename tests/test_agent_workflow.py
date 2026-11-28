"""Agent snapshots and register updates use synthetic records, never user data."""

import contextlib
import csv
from datetime import date
import hashlib
import io
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

PROJECT = Path(__file__).resolve().parents[1]
with patch.object(sys, "path", [str(PROJECT / "scripts"), *sys.path]):
    import agent_context as context
    import agent_data as data


class AgentWorkflowTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        shutil.copytree(PROJECT / "templates" / "local", self.root / "templates" / "local")
        self.local = self.root / "local"
        self.local.mkdir()
        (self.local / "README.md").write_text("Tracked guidance\n")
        (self.local / "planning").mkdir()
        (self.local / "planning" / "secret.md").write_text("private-note-marker\n")
        for name in context.REGISTER_FILES:
            shutil.copyfile(self.root / "templates" / "local" / name, self.local / name)
        self.write_rows("organizations.csv", [{"portfolio_id": "TEAM", "display_name": "Team", "short_label": "Team", "open_questions": "Confirm workload"},
                                               {"portfolio_id": "UNASSIGNED", "display_name": "Unassigned", "short_label": "Unassigned"}])
        self.write_rows("use-cases.csv", [{"use_case_id": "DEV", "display_name": "Development", "sort_order": "1"}])
        self.write_rows("purchases.csv", [self.listing("OLD", "2026-08-01"), self.listing("FRESH", "2026-10-01"),
                                         self.listing("SOLD", "2026-08-01", status="sold_anchor"),
                                         self.listing("UNAVAILABLE", "2026-08-01", status="price_anchor_out_of_stock"),
                                         self.listing("FUTURE", "2026-11-01"),
                                         self.listing("UNASSIGNED", "", portfolio_id="UNASSIGNED")])
        self.write_rows("assets.csv", [{"record_id": "SYSTEM", "record_type": "system", "manufacturer_model": "Synthetic PC", "portfolio_id": "TEAM", "record_action": "Verify serial"}])
        self.write_rows("value-rankings.csv", [{"item_id": "OLD", "use_case_id": "DEV", "rank": "01", "conditions": "Verify condition"}])
        self.write_rows("market-observations.csv", [{"observation_date": "2026-10-01", "listed_price_usd": "100", "shipping_usd": "10", "delivered_price_usd": "110"}])
        self.before = self.contents()
        silence = contextlib.redirect_stdout(io.StringIO())
        silence.__enter__()
        self.addCleanup(silence.__exit__, None, None, None)

    def listing(self, record_id, observed_date, **fields):
        return {"record_id": record_id, "record_type": "listing", "item_or_spec": "Synthetic listing", "status": "recheck",
                "portfolio_id": "TEAM", "observed_date": observed_date, "unit_price_usd": "100", "notes": " Preserve spaces \n and commas, exactly ", **fields}

    def write_rows(self, name, records):
        headers = context.read_register((self.root / "templates" / "local" / name).read_bytes())[0]
        with (self.local / name).open("w", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=headers, restval="", lineterminator="\n")
            writer.writeheader()
            writer.writerows(records)

    def contents(self):
        return {name: (self.local / name).read_bytes() for name in context.REGISTER_FILES}

    def proposal(self, changes=None):
        return {"format": "pc-hardware-plan-register-patch", "version": 1,
                "expected": {name: hashlib.sha256(content).hexdigest() for name, content in self.before.items()},
                "changes": changes or {"purchases.csv": [{"op": "update", "key": {"record_id": "OLD"}, "set": {"unit_price_usd": "95", "observed_date": "2026-10-08"}}]}}

    def test_context_batches_history_and_scoped_snapshot(self):
        report = context.build_context(self.root, as_of=date(2026, 10, 8))
        task = {task["id"]: task for task in report["tasks"]}
        ids = {entry["key"]["record_id"] for entry in task["refresh-listings"]["entries"]}
        self.assertEqual(ids, {"OLD", "FUTURE", "UNASSIGNED"})
        self.assertEqual(len(report["recorded_recommendations"]), 1)
        self.assertEqual(report["recorded_recommendations"][0]["conditions"], "Verify condition")
        self.assertNotIn("private-note-marker", json.dumps(report))
        scoped = context.build_context(self.root, as_of=date(2026, 10, 8), record_id="OLD")
        self.assertEqual(len(scoped["tasks"][0]["entries"]), 1)
        self.assertEqual(len(scoped["registers"]["purchases.csv"]["records"]), 6)
        with self.assertRaisesRegex(ValueError, "Unknown portfolio"):
            context.build_context(self.root, portfolio="MISSING")

    def test_context_schema_fallback_and_partial_local_refusal(self):
        for name in context.REGISTER_FILES:
            (self.local / name).unlink()
        report = context.build_context(self.root)
        self.assertEqual(report["source"], "schemas")
        self.assertFalse(any(task["entries"] for task in report["tasks"]))
        with self.assertRaisesRegex(ValueError, "working local registers"):
            data.apply_patch(self.root, self.proposal())
        (self.local / "assets.csv").write_bytes(self.before["assets.csv"])
        with self.assertRaisesRegex(ValueError, "incomplete register set"):
            context.build_context(self.root)

    def test_context_handles_status_separators_and_rejects_conflicting_scope(self):
        for status in ("sold anchor", "expired-listing", "price anchor out of stock", "out-of-stock"):
            self.assertTrue(context.historical_listing(status), status)
        for status in ("unsold_recheck", "not_sold_yet", "not yet sold", "not out of stock", "never_purchased"):
            self.assertFalse(context.historical_listing(status), status)
        with self.assertRaisesRegex(ValueError, "does not belong to portfolio"):
            context.build_context(self.root, portfolio="TEAM", record_id="UNASSIGNED")
        self.write_rows("purchases.csv", [self.listing("OLD", "20260801")])
        report = context.build_context(self.root, as_of=date(2026, 10, 8))
        self.assertIn("invalid", report["tasks"][0]["entries"][0]["reasons"][0])

    def test_dry_run_preserves_every_file_and_creates_no_backup(self):
        self.assertEqual(len(data.apply_patch(self.root, self.proposal())), 1)
        self.assertEqual(self.contents(), self.before)
        self.assertFalse((self.root / "backups").exists())

    def test_write_preserves_fields_history_and_planning_and_backs_up(self):
        proposal = self.proposal({"purchases.csv": [{"op": "update", "key": {"record_id": "OLD"}, "set": {"unit_price_usd": "95"}}],
                                  "market-observations.csv": [{"op": "insert", "record": {"observation_date": "2026-10-08", "listed_price_usd": "95", "shipping_usd": "10", "delivered_price_usd": "105"}}]})
        data.apply_patch(self.root, proposal, write=True)
        rows = context.read_register((self.local / "purchases.csv").read_bytes())[1]
        self.assertEqual(rows[0]["unit_price_usd"], "95")
        self.assertEqual(rows[0]["notes"], " Preserve spaces \n and commas, exactly ")
        observations = context.read_register((self.local / "market-observations.csv").read_bytes())[1]
        self.assertEqual([row["listed_price_usd"] for row in observations], ["100", "95"])
        for name in set(context.REGISTER_FILES) - {"purchases.csv", "market-observations.csv"}:
            self.assertEqual((self.local / name).read_bytes(), self.before[name])
        self.assertEqual((self.local / "planning" / "secret.md").read_text(), "private-note-marker\n")
        self.assertEqual(len(list((self.root / "backups").glob("before-restore-*.tar.gz"))), 1)

    def test_cross_register_insert_validated_as_one_candidate(self):
        proposal = self.proposal({"assets.csv": [{"op": "insert", "record": {"record_id": "NEW", "portfolio_id": "TEAM"}}],
                                  "value-rankings.csv": [{"op": "insert", "record": {"item_id": "NEW", "use_case_id": "DEV", "rank": "2"}}]})
        self.assertEqual(len(data.apply_patch(self.root, proposal)), 2)
        proposal["changes"].pop("assets.csv")
        with self.assertRaisesRegex(ValueError, "unknown item_id"):
            data.apply_patch(self.root, proposal, write=True)
        self.assertEqual(self.contents(), self.before)

    def test_rejects_invalid_fields_dates_numbers_and_stable_key_changes(self):
        for fields in ({"unit_price_usd": "NaN"}, {"unit_price_usd": "-1"}, {"observed_date": "2026-02-30"},
                       {"portfolio_id": "MISSING"}, {"new_column": "value"}, {"unit_price_usd": 95}, {"record_id": "NEW"}):
            with self.subTest(fields=fields):
                proposal = self.proposal()
                proposal["changes"]["purchases.csv"][0]["set"] = fields
                with self.assertRaises(ValueError):
                    data.apply_patch(self.root, proposal, write=True)
                self.assertEqual(self.contents(), self.before)

    def test_rejects_surrounding_whitespace_in_identifiers_before_writing(self):
        cases = (
            ("assets.csv", {"record_id": "NEW ", "portfolio_id": "TEAM"}),
            ("assets.csv", {"record_id": "NEW", "portfolio_id": " TEAM"}),
            ("assets.csv", {"record_id": "NEW", "portfolio_id": "TEAM", "parent_asset_id": "SYSTEM "}),
            ("purchases.csv", self.listing(" NEW", "2026-10-08")),
            ("organizations.csv", {"portfolio_id": " NEW", "short_label": "New"}),
            ("use-cases.csv", {"use_case_id": "OTHER ", "display_name": "Other", "sort_order": "2"}),
            ("value-rankings.csv", {"item_id": "SYSTEM ", "use_case_id": "DEV", "rank": "2"}),
            ("value-rankings.csv", {"item_id": "SYSTEM", "use_case_id": " DEV", "rank": "2"}),
        )
        for name, record in cases:
            with self.subTest(name=name, record=record):
                changes = {name: [{"op": "insert", "record": record}]}
                with self.assertRaisesRegex(ValueError, "surrounding whitespace"):
                    data.apply_patch(self.root, self.proposal(changes), write=True)
                self.assertEqual(self.contents(), self.before)
                self.assertFalse((self.root / "backups").exists())

        # Trimming both sides would validate a reference that exact dashboard joins lose.
        changes = {"assets.csv": [{"op": "insert", "record": {"record_id": "NEW ", "portfolio_id": "TEAM"}}],
                   "value-rankings.csv": [{"op": "insert", "record": {"item_id": "NEW", "use_case_id": "DEV", "rank": "2"}}]}
        with self.assertRaisesRegex(ValueError, "unknown item_id"):
            data.apply_patch(self.root, self.proposal(changes), write=True)
        self.assertEqual(self.contents(), self.before)

    def test_rejects_duplicate_ids_and_editing_observation_history(self):
        for changes in ({"purchases.csv": [{"op": "insert", "record": self.listing("OLD", "2026-10-08")}]},
                        {"market-observations.csv": [{"op": "update", "key": {"observation_date": "2026-10-01"}, "set": {"listed_price_usd": "50"}}]}):
            with self.assertRaises(ValueError):
                data.apply_patch(self.root, self.proposal(changes), write=True)
        self.assertEqual(self.contents(), self.before)

    def test_rejects_unknown_and_cyclic_inventory_parents(self):
        for parent in ("MISSING", "SYSTEM"):
            with self.subTest(parent=parent):
                changes = {"assets.csv": [{"op": "update", "key": {"record_id": "SYSTEM"}, "set": {"parent_asset_id": parent}}]}
                with self.assertRaisesRegex(ValueError, "parent_asset_id"):
                    data.apply_patch(self.root, self.proposal(changes), write=True)
        changes = {"assets.csv": [
            {"op": "insert", "record": {"record_id": "CHILD", "parent_asset_id": "SYSTEM", "portfolio_id": "TEAM"}},
            {"op": "update", "key": {"record_id": "SYSTEM"}, "set": {"parent_asset_id": "CHILD"}},
        ]}
        with self.assertRaisesRegex(ValueError, "parent_asset_id cycle"):
            data.apply_patch(self.root, self.proposal(changes), write=True)
        changes["assets.csv"].pop()
        self.assertEqual(len(data.apply_patch(self.root, self.proposal(changes))), 1)
        changes["assets.csv"][0]["record"]["parent_asset_id"] = "MULTIPLE"
        self.assertEqual(len(data.apply_patch(self.root, self.proposal(changes))), 1)
        self.assertEqual(self.contents(), self.before)

    def test_rejects_equal_numeric_use_case_orders_and_undated_observations(self):
        changes = {"use-cases.csv": [{"op": "insert", "record": {"use_case_id": "OTHER", "display_name": "Other", "sort_order": "01"}}]}
        with self.assertRaisesRegex(ValueError, "sort_order values must be unique"):
            data.apply_patch(self.root, self.proposal(changes), write=True)
        changes = {"market-observations.csv": [{"op": "insert", "record": {"listed_price_usd": "95"}}]}
        with self.assertRaisesRegex(ValueError, "every observation needs observation_date"):
            data.apply_patch(self.root, self.proposal(changes), write=True)
        self.assertEqual(self.contents(), self.before)

    def test_stale_snapshot_refused_before_backup_and_after_backup(self):
        proposal = self.proposal()
        (self.local / "assets.csv").write_bytes(self.before["assets.csv"] + b"\n")
        with self.assertRaisesRegex(ValueError, "Stale register snapshot"):
            data.apply_patch(self.root, proposal, write=True)
        self.assertFalse((self.root / "backups").exists())
        (self.local / "assets.csv").write_bytes(self.before["assets.csv"])
        original = data.local_data.export_archive

        def change_after_backup(path):
            original(path)
            (self.local / "assets.csv").write_bytes(self.before["assets.csv"] + b"\n")

        with patch.object(data.local_data, "export_archive", change_after_backup):
            with self.assertRaisesRegex(ValueError, "Stale register snapshot"):
                data.apply_patch(self.root, proposal, write=True)
        self.assertEqual((self.local / "purchases.csv").read_bytes(), self.before["purchases.csv"])
        self.assertEqual((self.local / "assets.csv").read_bytes(), self.before["assets.csv"] + b"\n")
        self.assertFalse(list(self.root.glob(".local-restore-*")))

    def test_duplicate_json_keys_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate JSON key"):
            json.loads('{"expected": {}, "expected": {}}', object_pairs_hook=data.unique_object)
