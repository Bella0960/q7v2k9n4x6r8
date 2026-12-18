# MAO-LIFE-1218 integration preflight

Rollback baseline d44a9a52bddb6c164a3d20d5970432bfb9f189b5, code beb32aec8dd75b591243404dc7676586d6df50f9. Remote main d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd. Existing untracked QA output excluded. No runtime changes.

1. our-space-enhanced-preview-v2.html SHA256 92A04EA2B8A5CD2B81258B09B417A54C95617EE494283F813DE83E88DB4EA0AE. Global profile and wishes cannot establish account or role ownership. couple/couple.html uses six role-only keys for profile, bucket, moments, msgs, checkin and mood. Preserve those records. Resolve owner mapping and backup before adapting the supplied source. Do not infer ownership from the first login.
2. No maomaoSendChatMessage or couple_invitation implementation found. shared/js/phone/storage/conversation-repository.js appendMessage is a history write. Verify formal send acknowledgement and the durable association transaction before wiring acceptance. Never report preview events as delivery.
3. inspect-phone/inspect-feature.js has data-app and switch-wallet paths. Existing tests/inspect-feature-contract.test.mjs exercises AI refresh safety via the legacy wallet. Preserve that safety test when moving the entry. wallet/js/role-wallet-scope.js replaces non-ASCII characters and truncates. Life assertRoleId permits these IDs. Run from repository root with Node in PowerShell.

~~~powershell
node -e "const vm=require('vm'),s=require('fs').readFileSync('wallet/js/role-wallet-scope.js','utf8');for(let id of ['甲','乙','me','default','A','B']){let window={location:{search:'?id='+id},localStorage:{}};vm.runInNewContext(s,{window,URLSearchParams});console.log(id,window.MaoWalletScope.mapKey?.('workData')||'workData') }"
~~~

Observed both Chinese IDs map to workData:role._ and both reserved IDs to global workData. A and B remain separate. Scope omits account ID. Do not redirect until ambiguous existing keys can be isolated without automatic assignment or destructive migration.

4. LifeEventService deduplicates IDs and idempotency keys and accepts statePatch. This alone does not verify payment, refund or delivery propagation. LifeContextBuilder uses getMemories for longTerm and returns CORE_READER_NOT_CONFIGURED without an injected core reader. Establish the authoritative reader and account ownership before scheduling generation. Live generation NOT VERIFIED.
5. inspect-phone/life/index.js consults InspectPhoneAccountGuard. Missing account falls back to local-demo in life-contracts.js. Verify authenticated account injection and role ownership across both page families. Check worker/lib/account-auth.js authority binding MAO_IDENTITY_AUTHORITY and expected founder configuration in the applicable environment. No remote configuration or credential status inferred.

Baseline only, 63 passed, 0 failed, 0 skipped.

~~~
node --test --experimental-test-isolation=none tests/couple-role-binding.test.mjs tests/inspect-life-core.test.mjs tests/inspect-life-commerce.test.mjs tests/inspect-feature-contract.test.mjs tests/worker-page-auth-runtime.test.mjs
~~~

NOT VERIFIED all new product acceptance criteria, build, device sizes, PWA, production authentication and cloud recovery. No deployment.
