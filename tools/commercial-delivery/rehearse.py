"""Owner-operated, blank Android emulator only. Never uninstall, clear data or log UI."""
import argparse
from pathlib import Path
import os
import re
import shutil
import subprocess
import tempfile
import time
import delivery as d

PKG = d.PACKAGES["test"]


def install_pair(serial, old, new, versions, adb, checkpoint):
    d.require(re.fullmatch(r"emulator-[0-9]+", serial), "emulator serial required")
    def shell(*args):
        return adb(serial, "shell", *args).strip()

    def identity(version):
        info = shell("dumpsys", "package", PKG)
        d.require(re.search(r"\bversionCode=" + str(version) + r"\b", info), "installed version mismatch")
        uid = re.search(r"\b(?:userId|appId)=(\d+)", info)
        when = re.search(r"firstInstallTime=([^\r\n]+)", info)
        d.require(uid and when, "missing package identity")
        return uid[1], when[1]

    def foreground():
        for _ in range(20):
            if any(PKG + "/" in line and "ResumedActivity" in line
                   for line in shell("dumpsys", "activity", "activities").splitlines()):
                return
            time.sleep(.5)
        raise ValueError("app did not resume")

    def start():
        shell("am", "start", "-W", "-n", PKG + "/com.maomao.phone.MainActivity")
        foreground()

    d.require(shell("getprop", "ro.kernel.qemu") == "1", "not a local emulator")
    d.require(shell("getprop", "sys.boot_completed") == "1", "boot incomplete")
    packages = shell("pm", "list", "packages", "-u").splitlines()
    d.require("package:android" in packages and all("package:" + p not in packages
              for p in d.PACKAGES.values()), "use a clean disposable emulator")
    d.require(adb(serial, "install", str(old)).strip().endswith("Success"), "install failed")
    before = identity(versions[0])
    start()
    checkpoint("在 A 账号创建合成聊天、角色、图片、书籍和面具。切换 B 验证隔离，退出后重新登录 A，确认原内容。")
    shell("input", "keyevent", "KEYCODE_HOME")
    time.sleep(1)
    d.require(not any(PKG + "/" in line and "ResumedActivity" in line
                      for line in shell("dumpsys", "activity", "activities").splitlines()), "background failed")
    start()
    checkpoint("确认前后台切换后数据一致，返回键正常，合成备份可保存并在设备上读回。")
    d.require(adb(serial, "install", "-r", str(new)).strip().endswith("Success"), "upgrade failed")
    d.require(identity(versions[1]) == before, "package identity changed")
    start()
    checkpoint("覆盖升级后逐项核对 A 的内容和图片，切 B 再回 A，验证重登及账号隔离。")


def main():
    parser = argparse.ArgumentParser()
    for name in ("old", "new", "vault"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--pin", required=True)
    parser.add_argument("--emulator")
    args = parser.parse_args()
    os.umask(0o077)
    vault = d.private(args.vault)
    with tempfile.TemporaryDirectory(dir=vault) as folder:
        paths = [Path(folder) / name for name in ("old.apk", "new.apk")]
        for src, dest in zip((args.old, args.new), paths):
            shutil.copyfile(src, dest)
        after = d.upgrade(*paths, args.pin, "test")
        before = d.inspect(paths[0], args.pin, "test")
        versions = [x["versionCode"] for x in (before, after)]
        print("PASS package preflight", *versions)
        if not args.emulator:
            print("SKIP installation and data checks")
            return
        def adb(serial, *command):
            return subprocess.check_output(["adb", "-s", serial, *command],
                text=True, timeout=120, stderr=subprocess.DEVNULL)
        def confirm(message):
            d.require(input(message + " 通过请输入 PASS，其他输入停止：") == "PASS", "manual check pending")
        install_pair(args.emulator, *paths, versions, adb, confirm)
        d.write(vault / ("emulator-" + str(time.time_ns()) + ".json"),
                dict(environment="emulator", before=before, after=after,
                     automated=["install", "resume", "replace", "uid", "firstInstallTime"],
                     operatorConfirmed=["synthetic data", "account isolation", "export"],
                     physicalDevice="not tested", authorizationRevocation="not tested"))


if __name__ == "__main__":
    main()
