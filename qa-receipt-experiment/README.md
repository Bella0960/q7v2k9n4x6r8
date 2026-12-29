合成实验交接（无敏感数据、无正式产物）：exp4 回执绑定、exp5 A/B、exp6 A真实控制边界。
已登记哈希见 MANIFEST.sha256，可逐文件核验；exp6 为新增。
运行：python3 exp6-boundary/boundary_exp.py（需 root 控制器以 nobody 身份跑验证，工作目录 /tmp/mao-exp6-boundary）。

exp7-ci-boundary.py: supplementary boundary evidence run in Muse cloud environment (not GitHub CI). Proven: nobody uid isolation, control dir read denied, cleared env, no docker socket, child process-group kill, synthetic 51-gate per-exit coverage list, sealed bytes hash + tamper detection. NOT proven: real GitHub CI runner isolation, host control/signing write denial in CI, formal 51 gates via fixed executor, formal artifact sealing. B stopped.

exp8-negative: real negative tests per control review (0/0, shortened total, wrong/duplicate/missing gate ids, extended expiry, parent rename replacement, setsid late-write, hardlink/FIFO/symlink, file replacement race, sealed tamper, upload bytes mismatch); correct path actually run. Synthetic only.
