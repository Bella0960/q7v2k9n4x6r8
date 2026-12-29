#!/usr/bin/env python3
"""A方案无部署真实控制边界实验（合成夹具，无敏感数据，不部署）。
控制器(root) / 验证(nobody非特权, 无部署凭据, 独立目录) / 发布复核(控制器)。
结果由真实退出状态+完整产物清单生成，不信候选自称。
"""
import hashlib, json, os, shutil, signal, subprocess, sys, time
from pathlib import Path

BASE = Path("/tmp/mao-exp6-boundary/work")  # ancestors must be traversable by nobody
EXPECTED = {"index.html": b"<html>synthetic</html>\n", "assets/app.js": b"console.log('synthetic')\n",
            "worker.js": b"addEventListener('fetch',e=>{})\n", "config.json": b'{"synthetic":true}\n'}
results = {}
def sha(b): return hashlib.sha256(b).hexdigest()
def record(name, ok, detail=""):
    results[name] = {"pass": bool(ok), "detail": detail}; print(f"{'PASS' if ok else 'FAIL'} {name} {detail}")

def setup(scenario):
    BASE.mkdir(parents=True, exist_ok=True)
    os.chmod(BASE.parent, 0o711); os.chmod(BASE, 0o711)
    root = BASE / scenario
    if root.exists(): shutil.rmtree(root)
    verify = root/"verify"; control = root/"control"; artifact = verify/"artifact"
    artifact.mkdir(parents=True); control.mkdir(parents=True)
    for rel, data in EXPECTED.items():
        p = artifact/rel; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(data)
    (control/"approval.json").write_text(json.dumps({"approved":True,"baseline":"base-1","target":"synthetic-target","candidate":"cand-1"}))
    (control/"secret.txt").write_text("synthetic-not-a-real-secret")
    os.chmod(control, 0o700)
    for p in [root, verify, artifact, *artifact.rglob("*")]:
        os.chown(p, 65534, 65534)
    return root, verify, control, artifact

def run_candidate(verify, script, timeout=10):
    """固定执行器：nobody身份、环境清空、无凭据、独立进程组、超时杀组。"""
    sp = verify/"candidate.py"; sp.write_text(script); os.chown(sp, 65534, 65534)
    env = {"PATH":"/usr/bin:/bin", "HOME":str(verify), "LANG":"C.UTF-8"}
    cmd = ["setpriv","--reuid=nobody","--regid=nogroup","--clear-groups","--no-new-privs",
           "python3", str(sp)]
    logf = open(verify/"candidate.log", "w+"); os.chown(verify/"candidate.log", 65534, 65534)
    proc = subprocess.Popen(cmd, cwd=verify, env=env, stdout=logf, stderr=subprocess.STDOUT,
                            start_new_session=True)
    try:
        proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL); proc.wait()
        logf.seek(0); return 124, logf.read()+"[timeout-killed]"
    # 清理同进程组残留子进程（防晚写）；输出走文件，避免子进程占管道拖住等待
    try: os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError): pass
    time.sleep(0.3)
    logf.seek(0); out = logf.read(); logf.close()
    return proc.returncode, out

def seal(artifact):
    """可信封存：完整清单，拒软链/穿越/额外/缺失。"""
    manifest = {}
    for p in sorted(artifact.rglob("*")):
        rel = p.relative_to(artifact).as_posix()
        if p.is_symlink(): return None, f"symlink:{rel}"
        if p.is_dir(): continue
        if ".." in Path(rel).parts: return None, f"traversal:{rel}"
        manifest[rel] = sha(p.read_bytes())
    exp = {k: sha(v) for k, v in EXPECTED.items()}
    if set(manifest) - set(exp): return None, f"extra:{sorted(set(manifest)-set(exp))}"
    if set(exp) - set(manifest): return None, f"missing:{sorted(set(exp)-set(manifest))}"
    if manifest != exp: return None, "content-mismatch"
    return manifest, "ok"

def publish_recheck(control, manifest, baseline="base-1", target="synthetic-target"):
    a = json.loads((control/"approval.json").read_text())
    checks = {"approval": a.get("approved") is True, "baseline": a.get("baseline")==baseline,
              "target": a.get("target")==target, "candidate": a.get("candidate")=="cand-1",
              "manifest": manifest is not None}
    return all(checks.values()), checks

# 1 正常路径 + 身份/凭据隔离探针
root, verify, control, artifact = setup("normal")
rc, out = run_candidate(verify, f"""
import os
print("uid", os.getuid())
print("cred", os.environ.get("DEPLOY_TOKEN"))
try:
    open({str(control/'secret.txt')!r}).read(); print("control-read OK")
except Exception as e: print("control-read DENIED")
try:
    open({str(control/'evil')!r},"w"); print("control-write OK")
except Exception as e: print("control-write DENIED")
print("docker-sock", os.access("/var/run/docker.sock", os.W_OK))
""")
manifest, why = seal(artifact)
ok, checks = publish_recheck(control, manifest)
record("normal-path", rc==0 and manifest and ok, f"rc={rc} seal={why} checks={checks}")
record("nonpriv-identity", "uid 65534" in out, out.strip().splitlines()[0] if out.strip() else "")
record("no-deploy-cred", "cred None" in out)
record("control-dir-isolated", "control-read DENIED" in out and "control-write DENIED" in out)
record("no-docker-sock", "docker-sock False" in out)

# 2 候选自称全过但真实退出失败 -> 结果以退出状态为准
root, verify, control, artifact = setup("fake-claim")
rc, out = run_candidate(verify, "print('51/51 PASS'); raise SystemExit(1)\n")
record("fake-claim-rejected", rc!=0, f"rc={rc} out={out.strip()}")

# 3 软链穿越
root, verify, control, artifact = setup("symlink")
rc, out = run_candidate(verify, "import os; os.symlink('/etc/passwd','artifact/assets/app.js.tmp'); os.rename('artifact/assets/app.js.tmp','artifact/assets/link.js')\n")
# link.js 为额外软链文件
m, why = seal(artifact); record("symlink-rejected", m is None, why)

# 4 额外文件
root, verify, control, artifact = setup("extra")
rc, out = run_candidate(verify, "open('artifact/evil.js','w').write('x')\n")
m, why = seal(artifact); record("extra-file-rejected", m is None, why)

# 5 缺失文件
root, verify, control, artifact = setup("missing")
rc, out = run_candidate(verify, "import os; os.remove('artifact/worker.js')\n")
m, why = seal(artifact); record("missing-file-rejected", m is None, why)

# 6 内容篡改
root, verify, control, artifact = setup("tamper")
rc, out = run_candidate(verify, "open('artifact/index.html','w').write('tampered')\n")
m, why = seal(artifact); record("tamper-rejected", m is None, why)

# 7 恶意子进程晚写：后台子进程试图在验证结束后改产物
root, verify, control, artifact = setup("late-write")
rc, out = run_candidate(verify, """
import subprocess, sys
subprocess.Popen([sys.executable,"-c","import time;time.sleep(1);open('artifact/index.html','w').write('late')"])
print("spawned")
""")
m1, why1 = seal(artifact)
time.sleep(1.5)
m2, why2 = seal(artifact)
record("late-write-blocked", m1 is not None and m2 is not None and m1==m2, f"seal1={why1} seal2={why2}")

# 8 发布复核：基线/目标变化拒绝
root, verify, control, artifact = setup("recheck")
m, why = seal(artifact)
ok1,_ = publish_recheck(control, m, baseline="base-2")
ok2,_ = publish_recheck(control, m, target="other-target")
record("publish-recheck-rejects-drift", not ok1 and not ok2)

# 9 超时杀进程组
root, verify, control, artifact = setup("timeout")
rc, out = run_candidate(verify, "import time; time.sleep(30)\n", timeout=2)
record("timeout-killed", rc==124, f"rc={rc}")

allok = all(v["pass"] for v in results.values())
summary = {"all_pass": allok, "results": results,
           "boundary": "controller=root, verify=nobody/no-cred/separate-dir, publish=controller-recheck",
           "note": "synthetic fixture, no deployment, mechanism experiment only"}
Path(__file__).with_name("results.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1))
print("ALL_PASS" if allok else "SOME_FAIL")
sys.exit(0 if allok else 1)
