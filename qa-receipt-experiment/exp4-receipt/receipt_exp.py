import hashlib, json, copy, time

def H(x): return hashlib.sha256(json.dumps(x,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

# 可信期望值：来自可信控制链（正式落地时由无部署验证运行产生），不取自回执自述
trusted = {
 "candidate_sha":"1d295d3c16754c592e6ade858fb2d96f74dbc6ff",
 "baseline_sha":"488-baseline-exact",
 "artifact_hash":H({"dist":"clean-build-of-candidate"}),
 "cache_manifest_hash":H({"lock":"ccbdce08","node":"v24.22.1","playwright":"pinned"}),
 "test_manifest_hash":H({"gates":51,"files":532}),
 "permission_scope":"verify-only-no-deploy",
 "target":"qa-window-pending",
 "issuer":"trusted-verify-run",
 "run_id":"exp4-run-1",
}
now=int(time.time())
receipt={**trusted,"gates_passed":51,"gates_total":51,"failed":0,"uncovered":0,
         "issued_at":now,"expires_at":now+86400}
receipt["receipt_hash"]=H({k:v for k,v in receipt.items()})

def verify(r, exp, now):
    errs=[]
    # 回执自洽哈希（防随手改字段不改哈希）
    body={k:v for k,v in r.items() if k!="receipt_hash"}
    if r.get("receipt_hash")!=H(body): errs.append("receipt_hash_mismatch")
    # 与可信期望逐项比对（防重算哈希的伪造：期望值不来自回执）
    for k in ["candidate_sha","baseline_sha","artifact_hash","cache_manifest_hash",
              "test_manifest_hash","permission_scope","target","issuer","run_id"]:
        if r.get(k)!=exp[k]: errs.append(f"{k}_mismatch")
    if r.get("gates_passed")!=r.get("gates_total") or r.get("failed",1)!=0: errs.append("gates_not_all_passed")
    if r.get("uncovered",1)!=0: errs.append("has_uncovered")
    if now>r.get("expires_at",0): errs.append("expired")
    return errs

def forge(mut):
    r=copy.deepcopy(receipt); mut(r)
    r["receipt_hash"]=H({k:v for k,v in r.items() if k!="receipt_hash"})  # 攻击者重算哈希
    return r

cases={
 "correct_reuse": receipt,
 "wrong_sha": forge(lambda r:r.update(candidate_sha="deadbeef"*5)),
 "stale_cache": forge(lambda r:r.update(cache_manifest_hash=H({"lock":"old"}))),
 "artifact_changed": forge(lambda r:r.update(artifact_hash=H({"dist":"tampered"}))),
 "baseline_changed": forge(lambda r:r.update(baseline_sha="other-baseline")),
 "permission_changed": forge(lambda r:r.update(permission_scope="deploy-prod")),
 "target_changed": forge(lambda r:r.update(target="production")),
 "test_manifest_changed": forge(lambda r:r.update(test_manifest_hash=H({"gates":50}))),
 "gates_incomplete": forge(lambda r:r.update(gates_passed=50)),
 "has_uncovered": forge(lambda r:r.update(uncovered=2)),
 "expired": forge(lambda r:r.update(expires_at=now-1)),
 "tamper_no_rehash": {**receipt,"gates_passed":51,"failed":0,"candidate_sha":"deadbeef"*5},
}
out={k:verify(v,trusted,now) for k,v in cases.items()}
print(json.dumps(out,indent=1,ensure_ascii=False))
assert out["correct_reuse"]==[], out
assert all(out[k] for k in out if k!="correct_reuse"), out
print("CORRECT REUSED; ALL FORGERIES REJECTED", len(out)-1,"/",len(out)-1)
json.dump({"trusted_keys":list(trusted),"results":out},open("results.json","w"),indent=1)
