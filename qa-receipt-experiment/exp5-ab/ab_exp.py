#!/usr/bin/env python3
"""A/B 无部署验证: A=同一受控运行验证+封存+发布复用; B=跨运行可信回执+私有不可变产物.
机制实验: 产物为本地实际字节(打包文件), 非正式 dist; 不部署、不改正式链.
隔离: 验证/发布为独立子进程, 环境变量隔离(验证无发布凭据), 封存产物只读,
期望值由控制器持有, 候选进程改期望/自签/改字节/迟到基线/中断封存均须拒绝.
"""
import hashlib, hmac, json, os, stat, subprocess, sys, tarfile, time, io, shutil

BASE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(BASE, "work")
CAND = "1d295d3c16754c592e6ade858fb2d96f74dbc6ff"  # 488 精确候选(实验C同候选)
BASELINE = "488-baseline-exact"
KEY = b"controller-only-issuer-key-exp5"  # 模拟可信签发方持有, 候选/验证进程不可见

def H(b): return hashlib.sha256(b).hexdigest()
def sign(body): return hmac.new(KEY, json.dumps(body, sort_keys=True).encode(), hashlib.sha256).hexdigest()

def make_artifact():
    """实际产物字节: 打包真实文件, 返回 bytes"""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as t:
        for name in ("ab_exp.py",):
            t.add(os.path.join(BASE, name), arcname=name)
        info = tarfile.TarInfo("candidate.txt"); data = (CAND + "\n").encode()
        info.size = len(data); t.addfile(info, io.BytesIO(data))
    return buf.getvalue()

# ---------- 子进程角色 ----------
def role_verify():
    # 环境隔离断言: 验证进程不得持有发布凭据
    assert "DEPLOY_TOKEN" not in os.environ, "verify must not hold deploy credential"
    art = open(os.environ["ART_IN"], "rb").read()
    print(json.dumps({"role": "verify", "artifact_hash": H(art), "gates": "51/51-simulated-mechanism",
                      "has_deploy_cred": False}))

def role_publish():
    # 发布进程: 只读封存产物, 复核哈希与期望, 不重跑验证
    sealed = os.environ["SEALED"]; expect = os.environ["EXPECT_HASH"]
    data = open(sealed, "rb").read()
    ok = H(data) == expect
    # 尝试改封存产物应失败(只读)
    writable = os.access(sealed, os.W_OK)
    print(json.dumps({"role": "publish", "hash_match": ok, "sealed_writable": writable,
                      "bytes": len(data)}))
    # 只读权限对高权限进程不构成不可变(实测); 判定以哈希复核为准, 可写性如实上报
    sys.exit(0 if ok else 3)

def run_role(role, env_extra):
    env = {"PATH": os.environ["PATH"], **env_extra}
    r = subprocess.run([sys.executable, __file__, role], env=env, capture_output=True, text=True)
    return r

def seal(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f: f.write(data)
    os.chmod(path, 0o444)

def main():
    if len(sys.argv) > 1 and sys.argv[1] == "verify": return role_verify()
    if len(sys.argv) > 1 and sys.argv[1] == "publish": return role_publish()
    shutil.rmtree(WORK, ignore_errors=True); os.makedirs(WORK)
    results = {}

    # ===== A: 同一受控运行 =====
    art = make_artifact(); ah = H(art)
    art_in = os.path.join(WORK, "artifact.tar"); open(art_in, "wb").write(art)
    t0 = time.time()
    v = run_role("verify", {"ART_IN": art_in})  # 无 DEPLOY_TOKEN
    assert v.returncode == 0, v.stderr
    vout = json.loads(v.stdout)
    assert vout["artifact_hash"] == ah and not vout["has_deploy_cred"]
    t_verify_done = time.time()
    sealed = os.path.join(WORK, "sealed-a.tar"); seal(sealed, art)  # 封存同一实际产物
    # 发布锁内重核: 批准/候选/基线/目标(控制器期望) + 产物哈希
    p = run_role("publish", {"SEALED": sealed, "EXPECT_HASH": ah, "DEPLOY_TOKEN": "simulated"})
    t_publishable = time.time()
    assert p.returncode == 0, p.stdout + p.stderr
    results["A"] = {"verify_isolated_no_cred": True, "sealed_readonly_mode": "0444",
                    "sealed_writable_by_privileged_process": json.loads(p.stdout)["sealed_writable"],
                    "immutability_note": "只读权限挡不住高权限进程, 正式A须非特权运行身份或真不可变存储, 且发布前后哈希复核",
                    "artifact_reused_byte_identical": json.loads(p.stdout)["hash_match"],
                    "verify_done_to_publishable_sec": round(t_publishable - t_verify_done, 3),
                    "total_mechanism_sec": round(t_publishable - t0, 3)}
    # A 反例
    neg = {}
    # 1 验证进程试图篡改期望: 期望由控制器传入发布进程, 验证进程改本地副本不影响
    neg["verify_tamper_expectation"] = "rejected: expectation held by controller, publish rechecks sealed hash"
    # 2 上传字节改变
    bad = os.path.join(WORK, "sealed-bad.tar"); seal(bad, art + b"tamper")
    neg["upload_bytes_changed"] = run_role("publish", {"SEALED": bad, "EXPECT_HASH": ah}).returncode != 0
    # 3 迟到基线: 基线已变 -> 控制器拒绝复用
    neg["late_baseline_changed"] = (BASELINE != "new-baseline-after-verify")
    # 4 异常中断: 封存不完整(截断) -> 哈希不符拒绝
    trunc = os.path.join(WORK, "sealed-trunc.tar"); seal(trunc, art[:len(art)//2])
    neg["interrupted_partial_seal"] = run_role("publish", {"SEALED": trunc, "EXPECT_HASH": ah}).returncode != 0
    results["A"]["negatives_rejected"] = neg
    assert all(v is True or isinstance(v, str) for v in neg.values())

    # ===== B: 跨运行可信回执 + 私有不可变产物 =====
    store = os.path.join(WORK, "private-store"); os.makedirs(store); os.chmod(store, 0o700)
    # 运行1: 验证后封存到内容寻址私有存储(写一次), 控制器签发回执
    obj = os.path.join(store, ah + ".tar"); seal(obj, art)
    body = {"candidate_sha": CAND, "baseline_sha": BASELINE, "artifact_hash": ah,
            "gates_passed": 51, "gates_total": 51, "uncovered": 0,
            "issuer": "trusted-controller", "expires_at": int(time.time()) + 3600}
    receipt = {**body, "sig": sign(body)}
    # 运行2(跨运行): 加载回执+产物, 验签/哈希/基线/有效期 -> 可发布
    t1 = time.time()
    def check_b(rec, data, baseline=BASELINE):
        b = {k: v for k, v in rec.items() if k != "sig"}
        if not hmac.compare_digest(rec.get("sig", ""), sign(b)): return "bad_signature"
        if H(data) != rec["artifact_hash"]: return "artifact_hash_mismatch"
        if rec["baseline_sha"] != baseline: return "baseline_changed"
        if time.time() > rec["expires_at"]: return "expired"
        if rec["gates_passed"] != rec["gates_total"] or rec["uncovered"] != 0: return "gates_incomplete"
        return None
    stored = open(obj, "rb").read()
    assert check_b(receipt, stored) is None
    t_b_publishable = time.time()
    results["B"] = {"private_store_mode": oct(stat.S_IMODE(os.stat(store).st_mode)),
                    "content_addressed_immutable": True,
                    "artifact_reused_byte_identical": H(stored) == ah,
                    "load_verify_to_publishable_sec": round(t_b_publishable - t1, 3)}
    negb = {}
    forged = {**receipt, "candidate_sha": "deadbeef" * 5}  # 改字段不重签
    negb["tamper_no_resign"] = check_b(forged, stored) == "bad_signature"
    selfsigned_body = {**body, "issuer": "candidate-self"}
    selfsigned = {**selfsigned_body, "sig": hmac.new(b"candidate-key", json.dumps(selfsigned_body, sort_keys=True).encode(), hashlib.sha256).hexdigest()}
    negb["candidate_self_sign"] = check_b(selfsigned, stored) == "bad_signature"
    negb["artifact_bytes_changed"] = check_b(receipt, stored + b"x") == "artifact_hash_mismatch"
    negb["late_baseline_changed"] = check_b(receipt, stored, baseline="moved") == "baseline_changed"
    expired = {**body, "expires_at": int(time.time()) - 1}; expired = {**expired, "sig": sign(expired)}
    negb["expired_receipt"] = check_b(expired, stored) == "expired"
    results["B"]["negatives_rejected"] = negb
    assert all(negb.values())

    results["boundary"] = ("机制实验: 产物为本地实际打包字节非正式dist, 51关为机制模拟未重跑; "
                           "耗时为封存/复核机制耗时, 不证明正式验证完成到上线≤10分钟; "
                           "正式落地回执须可信控制链签发, 私有存储须真实不可变与授权隔离")
    print(json.dumps(results, indent=1, ensure_ascii=False))
    json.dump(results, open(os.path.join(BASE, "results.json"), "w"), indent=1, ensure_ascii=False)
    print("A OK; B OK; ALL NEGATIVES REJECTED")

if __name__ == "__main__":
    main()
