"""Offline, operator-run evidence and Android tooling. No release API. Gradle may download build dependencies."""
import argparse
import getpass
import warnings
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
PACKAGES = {"test": "com.maomao.phone.test", "commercial": "com.maomao.phone"}
RECEIPTS = ("pwa-release.json", "build-receipt.json")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def write(path, value):
    with path.open("x", encoding="utf8") as f:
        json.dump(value, f, indent=2, ensure_ascii=False, sort_keys=True)
        f.write("\n")


def date(value):
    when = datetime.fromisoformat(value)
    require(when.tzinfo is not None, "timezone required")
    return when


def private(path):
    root = path.absolute()
    require(root == root.resolve() and root.is_dir(), "use an existing private real directory")
    require(root.stat().st_uid == os.getuid() and not root.stat().st_mode & 0o077,
            "private directory must be owner-only")
    require(not any((p / ".git").exists() or p == ROOT for p in (root, *root.parents)),
            "use storage outside repositories")
    return root


def files(root):
    require(root.is_dir() and not root.is_symlink(), "expected a real directory")
    for path in sorted(root.rglob("*")):
        require(".git" not in path.relative_to(root).parts, "nested repository")
        require(not path.is_symlink(), "links forbidden")
        if path.is_dir():
            continue
        require(path.is_file(), "non-regular input")
        require(path.suffix.lower() not in {".jks", ".p12", ".keystore", ".pem", ".key", ".pfx"}
                and not path.name.startswith(".env"), "exclude key and environment files")
        yield path.relative_to(root).as_posix(), path


def inventory(dist):
    hashes = {name: digest(p) for name, p in files(dist)}
    require(all(n in hashes for n in (*RECEIPTS, "index.html")), "missing web build inputs")
    build = read(dist / RECEIPTS[1])
    pwa = read(dist / RECEIPTS[0])
    require(re.fullmatch("[0-9a-f]{40}", build["git"]) and
            re.fullmatch("[0-9a-f]{24}", build["release"]) and
            build["release"] == pwa["release"] and pwa["schema"] == build["schema"] == 1,
            "build identity mismatch")
    date(build["built"])
    return build, hashes


def classify(hashes, registry, evidence):
    require(set(registry) <= set(hashes), "unknown asset")
    groups = {"original": {}, "thirdParty": {}, "pending": {}}
    for name, fingerprint in hashes.items():
        entry = registry.get(name)
        if entry is None:
            groups["pending"][name] = fingerprint
            continue
        kind = entry["kind"]
        require(kind in ("original", "thirdParty") and entry["sha256"] == fingerprint,
                "classification must match this exact file")
        if kind == "original":
            require(not re.search(r"(^|/)(vendor|node_modules)/", name, re.I),
                    "vendor assets cannot be claimed")
            for label in ("draft", "history", "approval"):
                require(entry[label] in evidence, "missing original evidence")
        else:
            require(entry["license"] in evidence, "missing license reference")
        groups[kind][name] = entry
    return groups


def snapshot(dist, vault, sources=None, publication=None, apk=None):
    vault = private(vault)
    require(not vault.is_relative_to(dist.resolve()), "output under delivery")
    build, hashes = inventory(dist)
    with tempfile.TemporaryDirectory(dir=vault) as work:
        folder = Path(work) / "archive"
        folder.mkdir(mode=0o700)
        for name in RECEIPTS:
            shutil.copyfile(dist / name, folder / name)
            require(digest(folder / name) == hashes[name], "build changed")
        evidence = {}
        if sources:
            sources = private(sources)
            require(not vault.is_relative_to(sources), "overlapping source and output")
            for name, path in files(sources):
                target = folder / "sources" / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, target)
                evidence[name] = digest(target)
        rights = read(folder / "sources/rights.json") if sources else {}
        data = {"schema": 1, "archived": datetime.now(timezone.utc).isoformat(),
                "build": build, "files": classify(hashes, rights, evidence),
                "evidence": evidence, "publication": None}
        if publication:
            require(sources is not None and "release-receipt.json" in evidence,
                    "preserve original release receipt in sources")
            raw = read(folder / "sources/release-receipt.json")
            require(raw["sourceCommit"] == build["git"], "source receipt mismatch")
            require(not publication.is_symlink() and publication.is_file(), "invalid receipt")
            receipt = folder / "publication.json"
            shutil.copyfile(publication, receipt)
            record = read(receipt)
            require(record["receiptSha256"] == evidence["release-receipt.json"] and
                    record["sourceCommit"] == build["git"] and
                    date(build["built"]) <= date(record["publishedAt"]) <= date(data["archived"])
                    and record["release"] == build["release"], "publication mismatch")
            require(record["deliverySha256"] == tree_digest(hashes), "different published files")
            data["publication"] = {"publishedAt": record["publishedAt"], "sha256": digest(receipt)}
        if apk:
            src, pin, channel = apk
            dest = folder / "package.apk"
            shutil.copyfile(src, dest)
            data["apk"] = inspect(dest, pin, channel, hashes)
        manifest = folder / "manifest.json"
        write(manifest, data)
        name = digest(manifest)
        dest = vault / name
        require(not dest.exists(), "no overwrite")
        folder.rename(dest)
        return name


def tree_digest(hashes):
    encoded = json.dumps(hashes, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def verify(vault, name, dist):
    require(re.fullmatch("[a-f0-9]{64}", name), "expected independently saved digest")
    folder = private(private(vault) / name)
    manifest = folder / "manifest.json"
    require(digest(manifest) == name, "changed manifest")
    data = read(manifest)
    build, hashes = inventory(dist)
    require(build == data["build"], "wrong build")
    expected = {"manifest.json": name, **{p: hashes[p] for p in RECEIPTS}}
    expected.update({"sources/" + n: h for n, h in data["evidence"].items()})
    if data["publication"]:
        expected["publication.json"] = data["publication"]["sha256"]
    if "apk" in data:
        expected["package.apk"] = data["apk"]["sha256"]
    require({n: digest(p) for n, p in files(folder)} == expected, "archive changed")
    rights = read(folder / "sources/rights.json") if data["evidence"] else {}
    require(classify(hashes, rights, data["evidence"]) == data["files"], "delivery changed")


def run(*args, **options):
    return subprocess.check_output(args, stderr=subprocess.STDOUT, **options)


ORIGINS = {"test": "https://preview.mao520.com", "commercial": "https://app.mao520.com"}
STAMP = "assets/mao-shell.json"


def shell_identity(apk, channel):
    with ZipFile(apk) as z:
        require(not any(name.startswith("assets/www/") for name in z.namelist()),
                "legacy local storage requires a separate migration review")
        require(z.namelist().count(STAMP) == 1, "missing or duplicate shell receipt")
        info = json.loads(z.read(STAMP))
        require(info["origin"] == ORIGINS[channel] and info["package"] == PACKAGES[channel]
                and re.fullmatch("[0-9a-f]{40}", info["nativeCommit"]), "shell identity mismatch")
        date(info["built"])
        return info


def unsigned(dist, vault, channel, code, version):
    """Use tracked native sources only. Keystores are never passed to Gradle."""
    vault = private(vault)
    require(1 < code <= 2100000000 and re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", version),
            "invalid version")
    commit = run("git", "rev-parse", "HEAD", cwd=ROOT).decode().strip()
    stamp = {"nativeCommit": commit, "package": PACKAGES[channel], "origin": ORIGINS[channel],
             "built": datetime.now(timezone.utc).isoformat()}
    reference = None
    if dist is not None:
        require(not vault.is_relative_to(dist.resolve()), "output under delivery")
        build, hashes = inventory(dist)
        reference = {"web": build, "deliverySha256": tree_digest(hashes)}
    with tempfile.TemporaryDirectory(dir=vault) as work:
        root = Path(work)
        names = run("git", "ls-tree", "-r", "--name-only", commit, "android", cwd=ROOT)
        for name in names.decode().splitlines():
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(run("git", "show", commit + ":" + name, cwd=ROOT))
        app = root / "android/app"
        with (app / "build.gradle").open("a") as f:
            f.write("\nandroid.defaultConfig {\n")
            f.write(f"  applicationId '{PACKAGES[channel]}'\n  versionCode {code}\n")
            f.write(f"  versionName '{version}{'-test' if channel == 'test' else ''}'\n}}\n")
        if channel == "test":
            manifest = app / "src/main/AndroidManifest.xml"
            text = manifest.read_text()
            require('android:label="小手机"' in text, "check test label")
            manifest.write_text(text.replace('android:label="小手机"', 'android:label="小手机（测试）"'))
        assets = app / "src/main/connectedAssets"
        assets.mkdir(parents=True, exist_ok=True)
        write(assets / "mao-shell.json", stamp)
        subprocess.run(["gradle", "--no-daemon", "--max-workers=2", ":app:assembleRelease"],
                       cwd=root / "android", check=True)
        apk = app / "build/outputs/apk/release/app-release-unsigned.apk"
        identity = package_info(apk, channel)
        require(identity["versionCode"] == code and identity["versionName"] ==
                version + ("-test" if channel == "test" else ""), "wrong built version")
        require(shell_identity(apk, channel) == stamp, "wrong shell receipt")
        target = vault / f"{channel}-{code}-unsigned.apk"
        os.link(apk, target)
        write(target.with_suffix(".json"), {**stamp, **identity,
              "webReferenceOnly": reference, "sha256": digest(target)})
        return target


def check_assets(apk, hashes):
    with ZipFile(apk) as z:
        entries = [e for e in z.infolist() if not e.is_dir() and e.filename.startswith("assets/www/")]
        require(len(entries) == len(hashes), "wrong asset count")
        actual = {}
        for e in entries:
            with z.open(e) as stream:
                actual[e.filename[len("assets/www/"):]] = hashlib.file_digest(stream, "sha256").hexdigest()
        require(actual == hashes, "APK assets differ from web delivery")


def inspect(apk, pin, channel, hashes=None):
    report = run("apksigner", "verify", "--verbose", "--print-certs", apk).decode()
    certs = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$", report, re.M)
    require(certs == [pin.lower()] and "Android Debug" not in report, "unexpected signer")
    require(re.search(r"Verified using v[23] scheme .*: true", report), "requires v2 or v3")
    identity = package_info(apk, channel)
    if hashes is not None:
        check_assets(apk, hashes)
    return {"sha256": digest(apk), "certificateSha256": certs[0], **identity}


def package_info(apk, channel):
    info = run("aapt", "dump", "badging", apk).decode()
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", info)
    require(match and match[1] == PACKAGES[channel] and
            match[3].endswith("-test") == (channel == "test") and
            "application-debuggable" not in info, "channel mismatch or debuggable APK")
    return {"channel": channel,
            "package": match[1], "versionCode": int(match[2]), "versionName": match[3]}


def upgrade(old, new, pin, channel):
    before, after = (inspect(p, pin, channel) for p in (old, new))
    require(after["versionCode"] > before["versionCode"], "version must increase")
    for path in (old, new):
        shell_identity(path, channel)
    return after


def sign(apk, vault, channel, pin, keystore, alias, expected):
    vault = private(vault)
    private(keystore.parent)
    require(not keystore.is_symlink() and keystore.is_file() and
            keystore.stat().st_uid == os.getuid() and not keystore.stat().st_mode & 0o077,
            "owner-only keystore required")
    with tempfile.TemporaryDirectory(dir=vault) as work:
        source, signed = Path(work) / "input.apk", Path(work) / "signed.apk"
        shutil.copyfile(apk, source)
        require(digest(source) == expected, "unsigned artifact mismatch")
        package_info(source, channel)
        shell_identity(source, channel)
        require(re.fullmatch("[a-fA-F0-9]{64}", pin), "invalid signer pin")
        run("zipalign", "-c", "4", source)
        require(os.isatty(0), "interactive owner terminal required")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            passwords = [getpass.getpass(label) for label in ("Store password: ", "Key password: ")]
        # Refuse the wrong alias before the private key is used. Never mix
        # keytool prompts on stderr into the binary DER certificate.
        cert = subprocess.check_output(
            ["keytool", "-exportcert", "-keystore", keystore, "-alias", alias],
            input=(passwords[0] + "\n").encode(), stderr=subprocess.DEVNULL)
        require(hashlib.sha256(cert).hexdigest() == pin.lower(), "unexpected signing certificate")
        run("apksigner", "sign", "--ks", keystore, "--ks-key-alias", alias,
            "--ks-pass", "stdin", "--key-pass", "stdin", "--out", signed, source,
            input=("\n".join(passwords) + "\n").encode())
        info = {**shell_identity(signed, channel), **inspect(signed, pin, channel)}
        os.link(signed, vault / (info["sha256"] + ".apk"))
        write(vault / (info["sha256"] + ".json"), info)
        return info


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    for mode in ("snapshot", "verify", "unsigned", "shell", "sign", "upgrade", "inventory"):
        p = modes.add_parser(mode)
        if mode in ("snapshot", "verify", "unsigned", "inventory"):
            p.add_argument("dist", type=Path)
        if mode not in ("upgrade", "inventory"):
            p.add_argument("vault", type=Path)
        if mode in ("snapshot", "unsigned", "shell", "sign", "upgrade"):
            p.add_argument("--channel", choices=PACKAGES, required=mode != "snapshot")
        if mode in ("snapshot", "sign", "upgrade"):
            p.add_argument("--pin", required=mode != "snapshot")
            p.add_argument("--apk", type=Path, required=mode != "snapshot")
        if mode == "snapshot":
            p.add_argument("--sources", type=Path)
            p.add_argument("--publication", type=Path)
        elif mode == "verify":
            p.add_argument("digest")
        elif mode in ("shell", "unsigned"):
            p.add_argument("code", type=int)
            p.add_argument("version")
        elif mode == "sign":
            p.add_argument("--keystore", type=Path, required=True)
            p.add_argument("--alias", required=True)
            p.add_argument("--expected", required=True)
        elif mode == "upgrade":
            p.add_argument("--previous", type=Path, required=True)
    a = parser.parse_args()
    if a.mode == "inventory":
        build, hashes = inventory(a.dist)
        print(json.dumps({"build": build, "deliverySha256": tree_digest(hashes), "count": len(hashes)}))
    elif a.mode == "snapshot":
        require(len({bool(a.apk), bool(a.pin), bool(a.channel)}) == 1, "incomplete APK inputs")
        apk = (a.apk, a.pin, a.channel) if a.apk else None
        print(snapshot(a.dist, a.vault, a.sources, a.publication, apk))
    elif a.mode == "verify":
        verify(a.vault, a.digest, a.dist)
        print("verified")
    elif a.mode in ("shell", "unsigned"):
        print(digest(unsigned(getattr(a, "dist", None), a.vault, a.channel, a.code, a.version)))
    elif a.mode == "sign":
        print(json.dumps(sign(a.apk, a.vault, a.channel, a.pin, a.keystore, a.alias, a.expected)))
    else:
        print(json.dumps(upgrade(a.previous, a.apk, a.pin, a.channel)))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError, TypeError, getpass.GetPassWarning) as exc:
        raise SystemExit("Delivery check failed: " + (str(exc) if type(exc) is ValueError else type(exc).__name__))
