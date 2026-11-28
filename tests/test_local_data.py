"""Exercise private-data operations with synthetic files in isolated directories."""

import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import stat
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "local-data.py"
spec = importlib.util.spec_from_file_location("local_data", SCRIPT)
data = importlib.util.module_from_spec(spec)
with patch.object(sys, "path", [str(SCRIPT.parent), *sys.path]):
    spec.loader.exec_module(data)


class LocalDataTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.local = self.root / "local"
        self.local.mkdir()
        (self.local / "README.md").write_text("Tracked instructions\n")
        self.schema = self.root / "templates" / "local"
        self.schema.mkdir(parents=True)
        for name in data.SITE_DATA_FILES:
            (self.schema / name).write_text("id,note\n")
        for key, value in {
            "ROOT": self.root,
            "LOCAL": self.local,
            "LOCAL_README": self.local / "README.md",
            "BACKUPS": self.root / "backups",
        }.items():
            change = patch.object(data, key, value)
            change.start()
            self.addCleanup(change.stop)
        silence = contextlib.redirect_stdout(io.StringIO())
        silence.__enter__()
        self.addCleanup(silence.__exit__, None, None, None)

    def write_bundle(self, content="id,note\n1,synthetic\n"):
        files = {
            name: {
                "content": content,
                "sha256": hashlib.sha256(content.encode()).hexdigest(),
            }
            for name in data.SITE_DATA_FILES
        }
        bundle = {
            "format": data.SITE_DATA_FORMAT,
            "version": 1,
            "created_at": "2026-01-01T00:00:00Z",
            "files": files,
        }
        path = self.root / "bundle.json"
        path.write_text(json.dumps(bundle))
        return path

    def write_archive(self):
        path = self.root / "backups" / "source.tar.gz"
        (self.local / "original.csv").write_text("original\n")
        data.export_archive(path)
        (self.local / "original.csv").write_text("current\n")
        return path

    def test_init_creates_missing_registers_without_replacing_existing_data(self):
        existing = self.local / "assets.csv"
        existing.write_text("id,note\n1,keep this record\n")
        self.assertEqual(data.initialize_registers(), 5)
        for name in data.REGISTER_FILES:
            if name == existing.name:
                self.assertEqual(existing.read_text(), "id,note\n1,keep this record\n")
            else:
                path = self.local / name
                self.assertEqual(path.read_bytes(), (self.schema / name).read_bytes())
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(data.initialize_registers(), 0)
        self.assertEqual(list(self.root.glob(".local-init-*")), [])

    def test_init_rejects_invalid_inputs_before_creating_registers(self):
        bad_schema = self.schema / "value-rankings.csv"
        bad_schema.write_text("id,note\n1,unexpected row\n")
        with self.assertRaisesRegex(ValueError, "headers only"):
            data.initialize_registers()
        self.assertEqual(list(self.local.glob("*.csv")), [])
        bad_schema.write_text("id,note\n")
        destination = self.local / "assets.csv"
        outside = self.root / "untouched.csv"
        destination.symlink_to(outside)
        with self.assertRaisesRegex(ValueError, "Expected a regular register"):
            data.initialize_registers()
        self.assertTrue(destination.is_symlink())
        self.assertFalse(outside.exists())

    def test_export_permissions_are_private_while_writing(self):
        destination = self.root / "backups" / "test.tar.gz"
        original = data.add_local_tree

        def inspect(*args):
            self.assertEqual(stat.S_IMODE(destination.stat().st_mode), 0o600)
            return original(*args)

        with patch.object(data, "add_local_tree", inspect):
            data.export_archive(destination)
        self.assertEqual(stat.S_IMODE(destination.parent.stat().st_mode), 0o700)

    def test_export_does_not_follow_or_remove_a_dangling_symlink(self):
        destination = self.root / "backups" / "test.tar.gz"
        destination.parent.mkdir()
        outside = self.root / "outside.tar.gz"
        destination.symlink_to(outside)
        with self.assertRaises(FileExistsError):
            data.export_archive(destination)
        self.assertTrue(destination.is_symlink())
        self.assertFalse(outside.exists())

    def test_archive_round_trip_preserves_readme_and_backs_up_replaced_data(self):
        archive = self.write_archive()
        self.assertEqual(data.restore_archive(archive, replace=True), 1)
        self.assertEqual((self.local / "original.csv").read_text(), "original\n")
        self.assertEqual((self.local / "README.md").read_text(), "Tracked instructions\n")
        backups = list((self.root / "backups").glob("before-restore-*.tar.gz"))
        self.assertEqual(len(backups), 1)
        with tarfile.open(backups[0]) as saved:
            self.assertEqual(saved.extractfile("local/original.csv").read(), b"current\n")

    def test_archive_failure_rolls_back_original_directory(self):
        archive = self.write_archive()
        rename = Path.rename

        def fail_install(path, target):
            if path.name == "local" and path.parent.name.startswith(".local-restore-"):
                raise OSError("simulated install failure")
            return rename(path, target)

        with patch.object(Path, "rename", fail_install):
            with self.assertRaisesRegex(OSError, "simulated install failure"):
                data.restore_archive(archive, replace=True)
        self.assertEqual((self.local / "original.csv").read_text(), "current\n")
        self.assertEqual(list(self.root.glob(".local-restore-*")), [])

    def test_archive_incomplete_rollback_preserves_staged_originals(self):
        archive = self.write_archive()
        rename = Path.rename

        def fail_install_and_rollback(path, target):
            if path.parent.name.startswith(".local-restore-"):
                raise OSError("simulated disk failure")
            return rename(path, target)

        with patch.object(Path, "rename", fail_install_and_rollback):
            with self.assertRaisesRegex(OSError, "Original files were preserved"):
                data.restore_archive(archive, replace=True)
        staged = list(self.root.glob(".local-restore-*/previous-local/original.csv"))
        self.assertEqual(len(staged), 1)
        self.assertEqual(staged[0].read_text(), "current\n")

    def exercise_archive_interruption(self, phase):
        archive = self.write_archive()
        rename = Path.rename
        interrupted = False

        def interrupt_after_rename(path, target):
            nonlocal interrupted
            result = rename(path, target)
            matches = path == self.local if phase == "save" else path.name == "local" and path.parent.name.startswith(".local-restore-")
            if matches and not interrupted:
                interrupted = True
                raise KeyboardInterrupt("simulated interruption after rename")
            return result

        with patch.object(Path, "rename", interrupt_after_rename):
            with self.assertRaises(KeyboardInterrupt):
                data.restore_archive(archive, replace=True)
        self.assertEqual((self.local / "original.csv").read_text(), "current\n")
        self.assertEqual(list(self.root.glob(".local-restore-*")), [])

    def test_archive_rolls_back_interruption_after_saving_originals(self):
        self.exercise_archive_interruption("save")

    def test_archive_rolls_back_interruption_after_installing_replacement(self):
        self.exercise_archive_interruption("install")

    def test_archive_preserves_originals_if_rollback_is_interrupted(self):
        archive = self.write_archive()
        rename = Path.rename

        def fail_install_and_interrupt_rollback(path, target):
            if path.name == "previous-local":
                raise KeyboardInterrupt("simulated rollback interruption")
            if path.name == "local" and path.parent.name.startswith(".local-restore-"):
                raise OSError("simulated install failure")
            return rename(path, target)

        with patch.object(Path, "rename", fail_install_and_interrupt_rollback):
            with self.assertRaisesRegex(OSError, "Original files were preserved"):
                data.restore_archive(archive, replace=True)
        staged = list(self.root.glob(".local-restore-*/previous-local/original.csv"))
        self.assertEqual(len(staged), 1)
        self.assertEqual(staged[0].read_text(), "current\n")

    def test_archive_rejects_unsafe_paths_and_special_files(self):
        for name in ("../outside", "/local/file", "local/../file", "local//file", "local/README.md", "local\\file"):
            with self.subTest(name=name):
                with self.assertRaises(ValueError):
                    data.safe_member_path(tarfile.TarInfo(name))
        for kind in (tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.FIFOTYPE):
            member = tarfile.TarInfo("local/link")
            member.type = kind
            with self.assertRaises(ValueError):
                data.safe_member_path(member)

    def test_archive_rejects_duplicate_and_conflicting_paths(self):
        for names in (("local/a", "local/a"), ("local/a", "local/a/b")):
            stream = io.BytesIO()
            with tarfile.open(fileobj=stream, mode="w") as archive:
                root = tarfile.TarInfo("local/")
                root.type = tarfile.DIRTYPE
                archive.addfile(root)
                for name in names:
                    archive.addfile(tarfile.TarInfo(name))
            stream.seek(0)
            with tarfile.open(fileobj=stream) as archive:
                with self.assertRaises(ValueError):
                    data.inspect_archive(archive)

    def test_site_import_preserves_notes_and_readme(self):
        notes = self.local / "planning"
        notes.mkdir()
        (notes / "note.md").write_text("Keep this note\n")
        bundle = self.write_bundle()
        with self.assertRaisesRegex(ValueError, "already contains data"):
            data.restore_site_bundle(bundle, replace=False)
        self.assertEqual(data.restore_site_bundle(bundle, replace=True), 6)
        self.assertEqual((notes / "note.md").read_text(), "Keep this note\n")
        self.assertEqual((self.local / "README.md").read_text(), "Tracked instructions\n")
        self.assertEqual((self.local / "assets.csv").read_text(), "id,note\n1,synthetic\n")

    def test_site_import_validates_before_modifying_data(self):
        bundle = self.write_bundle()
        invalid = json.loads(bundle.read_text())
        invalid["files"]["assets.csv"]["content"] += "tampered\n"
        bundle.write_text(json.dumps(invalid))
        with self.assertRaisesRegex(ValueError, "SHA-256 check"):
            data.restore_site_bundle(bundle, replace=True)
        self.assertEqual(list(self.local.iterdir()), [self.local / "README.md"])
        self.assertFalse((self.root / "backups").exists())

    def test_site_import_rejects_invalid_structure_and_csv(self):
        for content in ("wrong,header\n", "id,note\n1\n", "id,note\n1,two,three\n", 'id,note\n1,bare"quote\n'):
            with self.subTest(content=content):
                with self.assertRaises(ValueError):
                    data.read_site_bundle(self.write_bundle(content))
        bundle = self.write_bundle()
        raw = bundle.read_text().replace('"version": 1', '"version": 1, "version": 1')
        bundle.write_text(raw)
        with self.assertRaisesRegex(ValueError, "duplicate JSON key"):
            data.read_site_bundle(bundle)

    def test_site_import_rejects_invalid_tracked_schemas(self):
        for schema in ("id,id\n", "id,\n", "id,note\n1,unexpected\n"):
            with self.subTest(schema=schema):
                (self.schema / "assets.csv").write_text(schema)
                with self.assertRaisesRegex(ValueError, "tracked CSV schema"):
                    data.validate_register_csv("assets.csv", schema.encode())

    def test_site_import_accepts_blank_records_and_valid_quoted_fields(self):
        content = 'id,note\r\n1,"say ""hello""\r\nnext line"\r\n\r\n,\r\n""\r\n'
        data.validate_register_csv("assets.csv", content.encode())

    def test_site_import_rolls_back_after_a_partial_install(self):
        for name in data.SITE_DATA_FILES:
            (self.local / name).write_text("id,note\n1,old\n")
        bundle = self.write_bundle()
        rename = Path.rename

        def fail_second_install(path, target):
            if path.parent.name == "new" and path.name == data.SITE_DATA_FILES[1]:
                raise OSError("simulated install failure")
            return rename(path, target)

        with patch.object(Path, "rename", fail_second_install):
            with self.assertRaisesRegex(OSError, "simulated install failure"):
                data.restore_site_bundle(bundle, replace=True)
        for name in data.SITE_DATA_FILES:
            self.assertEqual((self.local / name).read_text(), "id,note\n1,old\n")
        self.assertEqual(list(self.root.glob(".local-restore-*")), [])

    def exercise_site_interruption(self, replace):
        if replace:
            for name in data.SITE_DATA_FILES:
                (self.local / name).write_text("id,note\n1,old\n")
        bundle = self.write_bundle()
        rename = Path.rename
        interrupted = False

        def interrupt_after_rename(path, target):
            nonlocal interrupted
            result = rename(path, target)
            matches = path.parent == self.local if replace else path.parent.name == "new"
            if matches and not interrupted:
                interrupted = True
                raise KeyboardInterrupt("simulated interruption after rename")
            return result

        with patch.object(Path, "rename", interrupt_after_rename):
            with self.assertRaises(KeyboardInterrupt):
                data.restore_site_bundle(bundle, replace=replace)
        if replace:
            for name in data.SITE_DATA_FILES:
                self.assertEqual((self.local / name).read_text(), "id,note\n1,old\n")
        else:
            self.assertEqual(list(self.local.iterdir()), [self.local / "README.md"])
        self.assertEqual(list(self.root.glob(".local-restore-*")), [])

    def test_site_import_rolls_back_interruption_after_saving_original(self):
        self.exercise_site_interruption(replace=True)

    def test_new_site_import_rolls_back_interruption_after_installing_register(self):
        self.exercise_site_interruption(replace=False)

    def test_site_import_preserves_originals_if_rollback_is_interrupted(self):
        for name in data.SITE_DATA_FILES:
            (self.local / name).write_text("id,note\n1,old\n")
        bundle = self.write_bundle()
        rename = Path.rename

        def fail_install_and_interrupt_rollback(path, target):
            if path.parent.name == "new":
                raise OSError("simulated install failure")
            if path.parent.name == "previous":
                raise KeyboardInterrupt("simulated rollback interruption")
            return rename(path, target)

        with patch.object(Path, "rename", fail_install_and_interrupt_rollback):
            with self.assertRaisesRegex(OSError, "Staged old files were preserved"):
                data.restore_site_bundle(bundle, replace=True)
        staged = list(self.root.glob(".local-restore-site-*/previous/assets.csv"))
        self.assertEqual(len(staged), 1)
        self.assertEqual(staged[0].read_text(), "id,note\n1,old\n")
