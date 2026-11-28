import importlib.util
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys
import unittest
from unittest.mock import patch

from scripts.csv_support import validate_csv_quotes


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check-project.py"
spec = importlib.util.spec_from_file_location("project_checks", SCRIPT)
checks = importlib.util.module_from_spec(spec)
with patch.object(sys, "path", [str(SCRIPT.parent), *sys.path]):
    spec.loader.exec_module(checks)


class ProjectCheckTests(unittest.TestCase):
    def setUp(self):
        checks.ERRORS.clear()

    def test_numbers_must_be_finite_and_nonnegative(self):
        rows = [{"price": value} for value in ("NaN", "inf", "-inf", "-1", "invalid", "", "0", "12.50")]
        checks.check_nonnegative_numbers("test.csv", rows, ("price",))
        self.assertEqual(len(checks.ERRORS), 5)

    def test_csv_validation_uses_stored_identifiers_without_trimming(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "organizations.csv").write_text("portfolio_id,short_label\n TEAM,Team\n")
            with patch.object(checks, "ROOT", root):
                headers, rows = checks.read_csv("organizations.csv")
            self.assertEqual(rows[0]["portfolio_id"], " TEAM")
            checks.check_register_records({"organizations.csv": (headers, rows)})
            self.assertTrue(any("surrounding whitespace" in error for error in checks.ERRORS))

    def test_quote_validation_matches_browser_rules(self):
        for text in ('\ufeff"id",note\r\n1,"say ""hello""\r\nnext line"\r\n', "id,note\n1,plain\n"):
            validate_csv_quotes(text)
        for text in ('id,note\n1,bare"quote\n', 'id,note\n1,"closed"extra\n', 'id,note\n1,"unclosed'):
            with self.subTest(text=text):
                with self.assertRaises(ValueError):
                    validate_csv_quotes(text)

    def test_schemas_must_be_header_only_and_match_local_columns(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            schema = root / "templates" / "local"
            schema.mkdir(parents=True)
            for name in checks.CSV_NAMES:
                (schema / name).write_text("id,note\n")
            (schema / "assets.csv").write_text("id,note\n1,unexpected record\n")
            with patch.object(checks, "ROOT", root):
                checks.check_register_schemas({"purchases.csv": (["wrong", "header"], [])})
            self.assertEqual(len(checks.ERRORS), 2)
            self.assertTrue(any("headers only" in error for error in checks.ERRORS))
            self.assertTrue(any("do not match" in error for error in checks.ERRORS))

    @unittest.skipUnless(shutil.which("git"), "Git is needed for the index check fixture")
    def test_check_reports_ignored_paths_only_when_tracked(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            subprocess.run(["git", "init", "--quiet"], cwd=root, check=True)
            (root / ".gitignore").write_text("/local/*\n!/local/README.md\n")
            (root / "local").mkdir()
            (root / "local" / "README.md").write_text("Local workspace instructions\n")
            (root / "local" / "assets.csv").write_text("id\nsynthetic\n")
            subprocess.run(["git", "add", "--", "local/README.md"], cwd=root, check=True)
            with patch.object(checks, "ROOT", root):
                checks.check_tracked_ignored_paths()
                self.assertEqual(checks.ERRORS, [])
                subprocess.run(["git", "add", "--force", "--", "local/assets.csv"], cwd=root, check=True)
                checks.check_tracked_ignored_paths()
            self.assertEqual(checks.ERRORS, ["'local/assets.csv': tracked in Git despite matching .gitignore"])

    def test_markdown_links_outside_project_are_reported_without_crashing(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "project"
            root.mkdir()
            (root / "README.md").write_text("[Outside](../outside.md)\n")
            (root.parent / "outside.md").write_text("# Outside\n")
            with patch.object(checks, "ROOT", root):
                checks.check_markdown_links()
            self.assertEqual(len(checks.ERRORS), 1)
            self.assertIn("escapes the project", checks.ERRORS[0])

    def test_heading_checks_match_collision_free_browser_ids(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "README.md").write_text("## Price\n\n## Price-2\n\n## Price\n\n[Third](#price-3)\n")
            with patch.object(checks, "ROOT", root):
                checks.check_markdown_links()
            self.assertEqual(checks.ERRORS, [])

    def test_public_pages_cannot_link_repository_only_docs_but_agent_guides_can(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "agent").mkdir()
            (root / "agent" / "workflow.md").write_text("# Workflow\n[Details](details.md#procedure)\n")
            (root / "agent" / "details.md").write_text("# Procedure\n")
            (root / "README.md").write_text("[Agent](agent/workflow.md)\n")
            with patch.object(checks, "ROOT", root):
                checks.check_markdown_links()
            self.assertEqual(len(checks.ERRORS), 1)
            self.assertIn("link target is not published on the site", checks.ERRORS[0])
            checks.ERRORS.clear()
            (root / "agent" / "details.md").write_text("# Changed\n")
            with patch.object(checks, "ROOT", root):
                checks.check_markdown_links()
            self.assertTrue(any("missing heading #procedure" in error for error in checks.ERRORS))

    def test_fenced_examples_do_not_create_links_or_target_headings(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            docs = root / "docs"
            docs.mkdir()
            (root / "README.md").write_text("[Actual](docs/guide.md#actual)\n[Missing](docs/guide.md#example)\n")
            (docs / "guide.md").write_text(
                "   ````md\n## Example\n```\n[Example](missing.md)\n```` trailing text\n   ````\n## Actual\n"
            )
            with patch.object(checks, "ROOT", root):
                checks.check_markdown_links()
            self.assertEqual(len(checks.ERRORS), 1)
            self.assertIn("missing heading #example", checks.ERRORS[0])
