from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import delivery as d


class Delivery(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.web, self.vault, self.src = [self.root / n for n in ("web", "out", "evidence")]
        for folder in (self.web, self.vault, self.src):
            folder.mkdir(mode=0o700)
        self.build = {"git": "a"*40, "built": "2025-01-01T00:00:00Z", "release": "1"*24, "schema": 1}
        d.write(self.web / "build-receipt.json", self.build)
        d.write(self.web / "pwa-release.json", {"release": "1"*24, "schema": 1})
        for name in ("index.html", "font.woff", "icon.svg"):
            (self.web / name).write_text(name)
        for name in ("draft", "history", "approval", "license"):
            (self.src / name).write_text(name)
        self.rights = {
            "icon.svg": dict(kind="original", sha256=d.digest(self.web/"icon.svg"),
                             draft="draft", history="history", approval="approval"),
            "font.woff": dict(kind="thirdParty", sha256=d.digest(self.web/"font.woff"), license="license")}
        d.write(self.src/"release-receipt.json", {"sourceCommit": self.build["git"]})
        self.pub = dict(receiptSha256=d.digest(self.src/"release-receipt.json"), sourceCommit="a"*40, release="1"*24, publishedAt="2025-01-02T00:00:00Z",
                        deliverySha256=d.tree_digest(d.inventory(self.web)[1]))

    def capture(self, **changes):
        d.write(self.src/"rights.json", self.rights)
        d.write(self.root/"receipt", self.pub | changes)
        return d.snapshot(self.web, self.vault, self.src, self.root/"receipt")

    def test_bound_archive(self):
        name = self.capture()
        d.verify(self.vault, name, self.web)
        data = d.read(self.vault/name/"manifest.json")
        self.assertIn("icon.svg", data["files"]["original"])
        self.assertIn("font.woff", data["files"]["thirdParty"])
        self.assertIn("index.html", data["files"]["pending"])
        (self.vault/name/"sources/approval").write_text("changed")
        self.assertRaises(ValueError, d.verify, self.vault, name, self.web)

    def test_candidate_not_publication(self):
        name = d.snapshot(self.web, self.vault)
        self.assertIsNone(d.read(self.vault/name/"manifest.json")["publication"])
        (self.web/"index.html").write_text("changed")
        self.assertRaises(ValueError, d.verify, self.vault, name, self.web)

    def test_changed_receipt(self):
        self.assertRaises(ValueError, self.capture, receiptSha256="f"*64)

    def test_no_receipt(self):
        (self.src/"release-receipt.json").unlink()
        self.assertRaises(ValueError, self.capture)

    def test_fake_commit(self):
        self.assertRaises(ValueError, self.capture, sourceCommit="b"*40)

    def test_fake_tree(self):
        self.assertRaises(ValueError, self.capture, deliverySha256="a"*64)

    def test_invalid_time(self):
        self.assertRaises(ValueError, self.capture, publishedAt="2024-01-01T00:00:00Z")

    def test_wrong_version(self):
        self.assertRaises(ValueError, self.capture, release="2"*24)

    def test_stale_rights(self):
        self.rights["icon.svg"]["sha256"] = "a"*64
        self.assertRaises(ValueError, self.capture)

    def test_no_approval(self):
        (self.src/"approval").unlink()
        self.assertRaises(ValueError, self.capture)

    def test_unprotected_directory(self):
        self.vault.chmod(0o755)
        self.assertRaises(ValueError, d.snapshot, self.web, self.vault)

    def test_symlink(self):
        (self.web/"link").symlink_to(self.src/"draft")
        self.assertRaises(ValueError, d.snapshot, self.web, self.vault)

    def test_keys_excluded(self):
        (self.src/"key.jks").write_text("synthetic")
        self.assertRaises(ValueError, self.capture)

    def test_apk_delivery_mismatch(self):
        with ZipFile(self.root/"test.apk", "w") as z:
            z.writestr("assets/www/index.html", "other")
        self.assertRaises(ValueError, d.check_assets, self.root/"test.apk", {"index.html": "b"*64})

    def shell(self, **overrides):
        path = self.root / "shell.apk"
        stamp = dict(nativeCommit="a"*40, package=d.PACKAGES["test"],
                     origin=d.ORIGINS["test"], built="2026-01-01T00:00:00Z")
        with ZipFile(path, "w") as z:
            z.writestr(d.STAMP, d.json.dumps(stamp | overrides))
        return path

    def test_native_channel(self):
        apk = self.shell()
        self.assertEqual(d.shell_identity(apk, "test")["origin"], d.ORIGINS["test"])
        self.assertRaises(ValueError, d.shell_identity, apk, "commercial")

    def test_wrong_origin(self):
        self.assertRaises(ValueError, d.shell_identity, self.shell(origin="https://example.org"), "test")

    def test_legacy_assets_rejected(self):
        apk = self.shell()
        with ZipFile(apk, "a") as z:
            z.writestr("assets/www/index.html", "legacy")
        self.assertRaises(ValueError, d.shell_identity, apk, "test")

    def test_origin_change_blocks_upgrade(self):
        old = self.root / "legacy.apk"
        with ZipFile(old, "w") as z:
            z.writestr("assets/www/index.html", "legacy")
        with patch.object(d, "inspect", side_effect=[{"versionCode": 2}, {"versionCode": 3}]):
            self.assertRaises(ValueError, d.upgrade, old, self.shell(), "a"*64, "test")

    def test_version_floor(self):
        with patch.object(d, "inspect", return_value={"versionCode": 2}):
            self.assertRaises(ValueError, d.upgrade, "a", "b", "test", "test")

    def test_channel_and_certificate(self):
        with patch.object(d, "run", side_effect=[
            ("Verified using v2 scheme (APK Signature Scheme v2): true\nSigner #1 certificate SHA-256 digest: "+"a"*64).encode(),
            b"package: name='com.maomao.phone.test' versionCode='2' versionName='1.0-test'"]):
            self.assertRaises(ValueError, d.inspect, "a", "a"*64, "commercial")


if __name__ == "__main__":
    unittest.main()
