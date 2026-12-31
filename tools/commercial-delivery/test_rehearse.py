import unittest
from unittest.mock import patch
from rehearse import PKG, install_pair


class EmulatorTest(unittest.TestCase):
    def run_pair(self, serial="emulator-5554", installed="", qemu="1", changed=False, stop=False):
        self.calls = []
        self.steps = []
        def fake(_, *args):
            self.calls.append(args)
            if args[0] == "install":
                self.version = 7 if "-r" in args else 6
                return "Success"
            if args[1] == "getprop":
                return qemu if args[2] == "ro.kernel.qemu" else "1"
            if args[1] == "pm":
                return "package:android\n" + installed
            if args[2] == "package":
                uid = self.version if changed else 42
                return f"userId={uid} firstInstallTime=now\nversionCode={self.version}"
            if args[1] == "am":
                self.focus = PKG
            if args[1] == "input":
                self.focus = "launcher"
            return "mResumedActivity " + self.focus + "/.MainActivity"
        def checkpoint(msg):
            if stop:
                raise ValueError("stop")
            self.steps.append(msg)
        with patch("rehearse.time.sleep"):
            install_pair(serial, "a", "b", [6,7], fake, checkpoint)

    def test_replace_only(self):
        self.run_pair()
        self.assertEqual([c for c in self.calls if c[0]=="install"], [("install","a"),("install","-r","b")])
        self.assertEqual(len(self.steps), 3)
        self.assertFalse(any("clear" in c or "uninstall" in c for c in self.calls))

    def test_refuse_existing_and_physical(self):
        for args in [dict(serial="phone"),dict(qemu="0"),dict(installed="package:"+PKG),
                     dict(installed="package:com.maomao.phone")]:
            with self.assertRaises(ValueError):
                self.run_pair(**args)
            self.assertFalse(any(c[0]=="install" for c in self.calls))

    def test_identity_change(self):
        with self.assertRaisesRegex(ValueError, "identity changed"):
            self.run_pair(changed=True)

    def test_no_upgrade_after_failed_checkpoint(self):
        with self.assertRaises(ValueError):
            self.run_pair(stop=True)
        self.assertNotIn(("install","-r","b"),self.calls)
