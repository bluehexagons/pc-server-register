"""Verify build privacy boundaries without reading any working registers."""

import os
import json
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import unittest


PROJECT = Path(__file__).resolve().parents[1]


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        for name in ("web", "docs", "templates", "scripts", "agent"):
            shutil.copytree(PROJECT / name, self.root / name)
        for name in ("index.html", "favicon.svg", "README.md", "LICENSE", "LICENSE-CC0", "package.json", "tsconfig.json", "tsconfig.build.json"):
            shutil.copy2(PROJECT / name, self.root / name)
        (self.root / "node_modules").symlink_to(PROJECT / "node_modules", target_is_directory=True)
        (self.root / "local").mkdir()
        (self.root / "local" / "README.md").write_text("Synthetic local instructions\n")

    def build(self, include_local=False, *, inherited_local_data=False):
        environment = dict(os.environ)
        environment.pop("INCLUDE_LOCAL_DATA", None)
        if inherited_local_data:
            environment["INCLUDE_LOCAL_DATA"] = "1"
        return subprocess.run(
            ["npm", "run", "--silent", "build:local" if include_local else "build"],
            cwd=self.root, env=environment,
            capture_output=True, text=True,
        )

    def test_agent_context_command_emits_parseable_json(self):
        result = subprocess.run(
            ["npm", "run", "--silent", "agent:context", "--", "--json"],
            cwd=self.root, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["format"], "pc-hardware-plan-agent-context")
        self.assertEqual(report["source"], "schemas")
        self.assertEqual(len(report["registers"]), 6)
        self.assertIn("agent/workflow.md", report["workflow"])
        self.assertIn("docs/agent-workflow.md", report["workflow"])
        self.assertIn("npm run --silent agent:context -- --json", report["workflow"])

    def assert_failed_build_preserves_output(self, expected_error, include_local=False):
        output = self.root / "dist"
        output.mkdir(exist_ok=True)
        sentinel = output / "previous.txt"
        sentinel.write_text("Previous successful build\n")
        result = self.build(include_local)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(expected_error, result.stderr)
        self.assertEqual(sentinel.read_text(), "Previous successful build\n")
        self.assertEqual(list(self.root.glob(".site-build.*")), [])

    def test_build_rejects_records_in_public_schemas(self):
        schema = self.root / "templates" / "local" / "assets.csv"
        header = schema.read_text().strip()
        for row in ("synthetic-private-record" + "," * header.count(","), "," * header.count(","), ""):
            with self.subTest(row=row):
                schema.write_text(f"{header}\n{row}\n")
                self.assert_failed_build_preserves_output("tracked CSV schema must contain headers only")

    def test_build_rejects_extra_register_schemas(self):
        (self.root / "templates" / "local" / "extra.csv").write_text("id,note\n")
        self.assert_failed_build_preserves_output("exactly the six supported register schemas")

    def test_build_rejects_public_source_symlinks(self):
        (self.root / "docs" / "external.md").symlink_to(self.root / "local" / "README.md")
        self.assert_failed_build_preserves_output("build sources cannot contain symlinks")

    def test_build_rejects_public_links_to_repository_only_guides(self):
        guide = self.root / "docs" / "plan.md"
        guide.write_text(guide.read_text() + "\n[Agent procedures](../agent/workflow.md)\n")
        self.assert_failed_build_preserves_output("link target is not published on the site")

    def test_build_rejects_repository_map_links_to_ignored_working_registers(self):
        readme = self.root / "README.md"
        readme.write_text(readme.read_text().replace("templates/local/assets.csv", "local/assets.csv"))
        self.assert_failed_build_preserves_output("register schema is missing from ## Repository map")

    def test_only_mapped_markdown_is_copied_from_docs(self):
        nested = self.root / "docs" / "nested"
        nested.mkdir()
        (nested / "guide.md").write_text("# Nested guide\n")
        (nested / "download.json").write_text('{"sample": "synthetic private export"}\n')
        readme = self.root / "README.md"
        readme.write_text(readme.read_text().replace(
            "## Repository map", "## Repository map\n\n- [Nested guide](docs/nested/guide.md)"
        ))
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        output = self.root / "dist" / "docs" / "nested"
        self.assertEqual((output / "guide.md").read_text(), "# Nested guide\n")
        self.assertFalse((output / "download.json").exists())

    def assert_review_resources_only(self):
        output = self.root / "dist"
        public_markdown = {path.relative_to(output).as_posix() for path in output.rglob("*.md")}
        expected_markdown = {"README.md", *(path.relative_to(self.root).as_posix() for path in (self.root / "docs").rglob("*.md"))}
        self.assertEqual(public_markdown, expected_markdown)
        for license_file in ("LICENSE", "LICENSE-CC0"):
            self.assertEqual((output / license_file).read_bytes(), (self.root / license_file).read_bytes())
        expected_schemas = {f"local/{schema.name}" for schema in (self.root / "templates" / "local").glob("*.csv")}
        self.assertEqual({path.relative_to(output / "templates").as_posix() for path in (output / "templates").rglob("*") if path.is_file()}, expected_schemas)
        self.assertFalse((output / "agent").exists())
        self.assertTrue(all(path.suffix in (".css", ".js") for path in (output / "web").rglob("*") if path.is_file()))
        self.assertFalse(any(b"synthetic repository-only procedure" in path.read_bytes() for path in output.rglob("*") if path.is_file()))

    def test_local_build_rejects_browser_incompatible_csv(self):
        for schema in (self.root / "templates" / "local").glob("*.csv"):
            (self.root / "local" / schema.name).write_bytes(schema.read_bytes())
        schema = self.root / "templates" / "local" / "assets.csv"
        header = schema.read_text().strip()
        row = ",".join(['bare"quote'] + [""] * header.count(","))
        (self.root / "local" / schema.name).write_text(f"{header}\n{row}\n")
        self.assert_failed_build_preserves_output("Unexpected quote in unquoted field", include_local=True)

    def test_local_build_rejects_working_register_symlinks(self):
        register = self.root / "local" / "assets.csv"
        register.symlink_to(self.root / "templates" / "local" / "assets.csv")
        self.assert_failed_build_preserves_output("local/assets.csv: working registers cannot be symlinks", include_local=True)

    def test_local_build_rejects_working_register_directory_symlinks(self):
        external = self.root / "external-local"
        external.mkdir()
        for schema in (self.root / "templates" / "local").glob("*.csv"):
            shutil.copy2(schema, external / schema.name)
        shutil.rmtree(self.root / "local")
        (self.root / "local").symlink_to(external, target_is_directory=True)
        self.assert_failed_build_preserves_output("local/: working register directory cannot be a symlink", include_local=True)

    def test_sanitized_local_and_failed_builds(self):
        root = self.root
        local = root / "local"
        names = sorted(path.name for path in (root / "templates" / "local").glob("*.csv"))
        self.assertEqual(len(names), 6)
        for name in names:
            # The fixture uses a matching-width row but no user records.
            header = (root / "templates" / "local" / name).read_text().strip()
            row = ",".join(["synthetic-private-record"] + [""] * header.count(","))
            (local / name).write_text(f"{header}\n{row}\n")
        (local / "planning").mkdir()
        (local / "planning" / "secret.md").write_text("synthetic private planning note\n")
        for guide in ("agent/workflow.md", "web/README.md", "local/README.md", "templates/local/README.md", "templates/used-hardware-intake.md"):
            path = root / guide
            path.write_text(path.read_text() + "\nsynthetic repository-only procedure\n")

        sanitized = self.build(inherited_local_data=True)
        self.assertEqual(sanitized.returncode, 0, sanitized.stderr)
        self.assert_review_resources_only()
        self.assertNotIn('name="robots"', (root / "dist" / "index.html").read_text())
        self.assertEqual(stat.S_IMODE((root / "dist").stat().st_mode), 0o755)
        for name in names:
            self.assertEqual(
                (root / "dist" / "local" / name).read_bytes(),
                (root / "templates" / "local" / name).read_bytes(),
            )
            self.assertEqual((root / "dist" / "templates" / "local" / name).read_bytes(), (root / "templates" / "local" / name).read_bytes())
        self.assertFalse((root / "dist" / "local" / "planning").exists())
        report = json.loads((root / "dist" / "agent-context.json").read_text())
        self.assertEqual(report["source"], "schemas")
        self.assertFalse(any(register["records"] for register in report["registers"].values()))
        self.assertNotIn("synthetic-private-record", json.dumps(report))
        private = self.build(include_local=True)
        self.assertEqual(private.returncode, 0, private.stderr)
        self.assert_review_resources_only()
        self.assertIn('name="robots" content="noindex, nofollow, noarchive"', (root / "dist" / "index.html").read_text())
        self.assertEqual(stat.S_IMODE((root / "dist").stat().st_mode), 0o700)
        for name in names:
            self.assertEqual((root / "dist" / "local" / name).read_bytes(), (local / name).read_bytes())
        self.assertFalse((root / "dist" / "local" / "planning").exists())
        report = json.loads((root / "dist" / "agent-context.json").read_text())
        self.assertEqual(report["source"], "local")
        self.assertEqual(len(report["registers"]), 6)
        self.assertTrue(all(len(register["records"]) == 1 for register in report["registers"].values()))
        self.assertNotIn("synthetic private planning note", json.dumps(report))

        previous = (root / "dist" / "local" / names[0]).read_bytes()
        (local / names[-1]).unlink()
        failed = self.build(include_local=True)
        self.assertNotEqual(failed.returncode, 0)
        self.assertIn("Missing local dataset", failed.stderr)
        self.assertEqual((root / "dist" / "local" / names[0]).read_bytes(), previous)
        self.assertEqual(list(root.glob(".site-build.*")), [])
