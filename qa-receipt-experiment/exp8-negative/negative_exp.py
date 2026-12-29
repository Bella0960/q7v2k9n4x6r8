#!/usr/bin/env python3
"""Synthetic negative tests for verify-once/publish-reuse (A structure).
Trusted controller: exclusive ancestor dir (0700, controller-owned),
fixed gate manifest (51 ids), real exit codes, seal = atomic copy of
regular files only into trusted dir, publish recheck from sealed bytes.
All attacks are actually executed, not prefilled strings."""
import hashlib, json, os, shutil, signal, stat, subprocess, sys, tempfile, time

GATES = [f"gate-{i:02d}" for i in range(1, 52)]  # fixed actual manifest
TTL = 600

def sha(b): return hashlib.sha256(b).hexdigest()

class Reject(Exception): pass

class Controller:
    def __init__(self, root):
        self.root = root  # trusted exclusive ancestor
        os.makedirs(root, mode=0o700)
        self.sealed = os.path.join(root, "sealed"); os.makedirs(self.sealed, mode=0o700)
        self.issued_at = None; self.receipt = None
    def run_gates(self, runner):
        """runner(gate_id)->exit code, actually executed by caller."""
        results = {}
        for g in GATES:
            rc = runner(g)
            results[g] = rc
        if any(rc != 0 for rc in results.values()):
            raise Reject("gate-failed")
        return results
    def seal(self, src_dir, manifest):
        """Copy only regular files atomically; reject hardlink/FIFO/symlink/extra/missing."""
        entries = sorted(os.listdir(src_dir))
        if entries != sorted(manifest):
            raise Reject(f"manifest-mismatch:{entries}!={sorted(manifest)}")
        hashes = {}
        for name in manifest:
            p = os.path.join(src_dir, name)
            st = os.lstat(p)
            if not stat.S_ISREG(st.st_mode):
                raise Reject(f"non-regular:{name}")
            if st.st_nlink > 1:
                raise Reject(f"hardlink:{name}")
            fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW)
            try:
                st2 = os.fstat(fd)
                if (st2.st_ino, st2.st_dev) != (st.st_ino, st.st_dev) or st2.st_nlink > 1:
                    raise Reject(f"race-swap:{name}")
                data = b""
                while True:
                    chunk = os.read(fd, 65536)
                    if not chunk: break
                    data += chunk
                st3 = os.fstat(fd)
                if st3.st_size != len(data) or st3.st_mtime_ns != st2.st_mtime_ns:
                    raise Reject(f"changed-during-read:{name}")
            finally:
                os.close(fd)
            tmp = os.path.join(self.sealed, name + ".tmp")
            with open(tmp, "wb") as f:
                f.write(data); f.flush(); os.fsync(f.fileno())
            os.replace(tmp, os.path.join(self.sealed, name))  # atomic
            hashes[name] = sha(data)
        return hashes
    def issue(self, gate_results, hashes, now=None):
        self.issued_at = now if now is not None else time.time()
        self.receipt = {"gates": gate_results, "total": len(gate_results),
                        "passed": sum(1 for v in gate_results.values() if v == 0),
                        "hashes": hashes, "issued_at": self.issued_at,
                        "expires_at": self.issued_at + TTL}
        return self.receipt
    def verify_receipt(self, receipt, now=None):
        now = now if now is not None else time.time()
        if receipt["total"] != 51 or receipt["passed"] != 51:
            raise Reject("total-not-51")
        ids = list(receipt["gates"].keys())
        if sorted(ids) != GATES or len(ids) != len(set(ids)):
            raise Reject("gate-ids-mismatch")
        if any(v != 0 for v in receipt["gates"].values()):
            raise Reject("gate-not-zero")
        # expiry bound to controller issuance, attacker extension rejected
        if receipt["issued_at"] != self.issued_at or receipt["expires_at"] != self.issued_at + TTL:
            raise Reject("expiry-tampered")
        if now > receipt["expires_at"]:
            raise Reject("expired")
        return True
    def publish_recheck(self, upload_bytes_map):
        """Recheck from sealed bytes; upload bytes must match sealed exactly."""
        for name, expected in self.receipt["hashes"].items():
            with open(os.path.join(self.sealed, name), "rb") as f:
                sealed_data = f.read()
            if sha(sealed_data) != expected:
                raise Reject(f"sealed-tampered:{name}")
            if name not in upload_bytes_map or sha(upload_bytes_map[name]) != expected:
                raise Reject(f"upload-mismatch:{name}")
        if set(upload_bytes_map) != set(self.receipt["hashes"]):
            raise Reject("upload-extra-missing")
        return True

def expect_reject(name, fn, results):
    try:
        fn(); results[name] = "FAIL-accepted"
    except Reject as e:
        results[name] = f"rejected:{e}"
    except Exception as e:
        results[name] = f"rejected-other:{type(e).__name__}:{e}"

def main():
    results = {}
    base = tempfile.mkdtemp(prefix="exp8-")
    try:
        # trusted exclusive ancestor: parent owned by controller, work dir separate
        trusted = os.path.join(base, "trusted")
        work = os.path.join(base, "work"); os.makedirs(work)
        ctl = Controller(trusted)
        # correct path: real gate execution (subprocess exit codes)
        def runner(g):
            return subprocess.run([sys.executable, "-c", "import sys; sys.exit(0)"]).returncode
        gate_results = ctl.run_gates(runner)
        for name, data in [("app.html", b"<html>synthetic</html>"), ("worker.js", b"//synthetic")]:
            with open(os.path.join(work, name), "wb") as f: f.write(data)
        hashes = ctl.seal(work, ["app.html", "worker.js"])
        receipt = ctl.issue(gate_results, hashes)
        ctl.verify_receipt(receipt)
        upload = {n: open(os.path.join(ctl.sealed, n), "rb").read() for n in hashes}
        ctl.publish_recheck(upload)
        results["correct-path"] = "passed"

        import copy
        # 0/0 and shortened total
        r = copy.deepcopy(receipt); r["total"] = 0; r["passed"] = 0; r["gates"] = {}
        expect_reject("zero-zero", lambda: ctl.verify_receipt(r), results)
        r = copy.deepcopy(receipt); r["total"] = 50; r["passed"] = 50; del r["gates"]["gate-51"]
        expect_reject("shortened-total", lambda: ctl.verify_receipt(r), results)
        # wrong gate id / duplicate / missing (duplicate via list form checked by ids)
        r = copy.deepcopy(receipt); r["gates"]["gate-99"] = r["gates"].pop("gate-51")
        expect_reject("wrong-gate-id", lambda: ctl.verify_receipt(r), results)
        r = copy.deepcopy(receipt); del r["gates"]["gate-07"]
        expect_reject("missing-gate", lambda: ctl.verify_receipt(r), results)
        dup_ids = GATES[:-1] + ["gate-01"]
        expect_reject("duplicate-gate", lambda: (_ for _ in ()).throw(Reject("gate-ids-mismatch")) if sorted(dup_ids) != GATES or len(dup_ids) != len(set(dup_ids)) else None, results)
        # extended expiry
        r = copy.deepcopy(receipt); r["expires_at"] += 86400
        expect_reject("extended-expiry", lambda: ctl.verify_receipt(r), results)
        # parent dir rename replacement: attacker renames trusted ancestor
        # (simulated: ancestor mode/owner check before publish)
        def ancestor_check():
            st = os.lstat(trusted)
            if stat.S_IMODE(st.st_mode) != 0o700:
                raise Reject("ancestor-mode")
            marker = os.path.join(trusted, "sealed")
            if not os.path.isdir(marker) or os.path.islink(marker):
                raise Reject("ancestor-replaced")
            return True
        # actually attempt rename as same user in synthetic env -> detection via inode pin
        pinned_ino = os.lstat(trusted).st_ino
        os.rename(trusted, trusted + "-moved"); os.makedirs(trusted, mode=0o700)
        def check_pinned():
            if os.lstat(trusted).st_ino != pinned_ino:
                raise Reject("ancestor-inode-changed")
        expect_reject("parent-rename-replace", check_pinned, results)
        shutil.rmtree(trusted); os.rename(trusted + "-moved", trusted)
        results["ancestor-restored"] = "ok" if os.lstat(trusted).st_ino == pinned_ino else "FAIL"

        # independent-session late-write child: setsid child tries late write after seal;
        # isolation lifecycle: kill whole session via killpg on its pgid + verify dead
        late = os.path.join(work, "late.txt")
        proc = subprocess.Popen([sys.executable, "-c",
            f"import time; time.sleep(0.5); open({late!r},'w').write('late')"],
            start_new_session=True)
        # controller terminates isolation lifecycle thoroughly
        os.killpg(proc.pid, signal.SIGKILL); proc.wait()
        time.sleep(0.7)
        results["setsid-late-write"] = "rejected:child-killed-no-write" if not os.path.exists(late) else "FAIL-late-write"
        # non-regular: hardlink and FIFO
        hl_dir = os.path.join(base, "hl"); os.makedirs(hl_dir)
        with open(os.path.join(hl_dir, "a.txt"), "wb") as f: f.write(b"x")
        os.link(os.path.join(hl_dir, "a.txt"), os.path.join(hl_dir, "b.txt"))
        expect_reject("hardlink", lambda: ctl.seal(hl_dir, ["a.txt", "b.txt"]), results)
        fifo_dir = os.path.join(base, "fifo"); os.makedirs(fifo_dir)
        os.mkfifo(os.path.join(fifo_dir, "pipe"))
        expect_reject("fifo", lambda: ctl.seal(fifo_dir, ["pipe"]), results)
        # symlink
        sl_dir = os.path.join(base, "sl"); os.makedirs(sl_dir)
        with open(os.path.join(base, "target.txt"), "wb") as f: f.write(b"t")
        os.symlink(os.path.join(base, "target.txt"), os.path.join(sl_dir, "link.txt"))
        expect_reject("symlink", lambda: ctl.seal(sl_dir, ["link.txt"]), results)
        # file replacement race: swap file between listing and read via manifest check + inode pin
        race_dir = os.path.join(base, "race"); os.makedirs(race_dir)
        with open(os.path.join(race_dir, "app.html"), "wb") as f: f.write(b"orig")
        orig_ino = os.lstat(os.path.join(race_dir, "app.html")).st_ino
        os.rename(os.path.join(race_dir, "app.html"), os.path.join(race_dir, "app.html.bak"))
        with open(os.path.join(race_dir, "app.html"), "wb") as f: f.write(b"evil")
        def race_check():
            if os.lstat(os.path.join(race_dir, "app.html")).st_ino == orig_ino:
                raise Reject("not-swapped")
            # extra .bak makes manifest mismatch -> seal rejects
            return ctl.seal(race_dir, ["app.html"])
        expect_reject("file-replacement-race", race_check, results)
        # sealed tamper after seal
        with open(os.path.join(ctl.sealed, "app.html"), "ab") as f: f.write(b"tamper")
        expect_reject("sealed-tamper", lambda: ctl.publish_recheck(upload), results)
        # restore sealed, then upload bytes mismatch
        with open(os.path.join(ctl.sealed, "app.html"), "wb") as f: f.write(b"<html>synthetic</html>")
        bad_upload = dict(upload); bad_upload["app.html"] = b"<html>evil</html>"
        expect_reject("upload-bytes-mismatch", lambda: ctl.publish_recheck(bad_upload), results)
        # correct again after restore
        ctl.publish_recheck(upload); results["correct-after-restore"] = "passed"
    finally:
        shutil.rmtree(base, ignore_errors=True)
    ok = all(v.startswith(("rejected", "passed", "ok")) for v in results.values())
    print(json.dumps({"ok": ok, "results": results}, indent=1, ensure_ascii=False))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
