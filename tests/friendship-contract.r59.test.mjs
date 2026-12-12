import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

/* B03-05 / R59：好友动态可信关系最小合同的合成正反测试。
 * 全部使用合成账号与合成角色；不读取真实用户数据、不请求网络。
 * 生产默认拒绝：未注册 RoleFriendshipAuthority 时 phone_context 按非好友处理，
 * 本测试同时验证合同本身不会放行任何未验证记录。 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contractSource = readFileSync(resolve(root, 'shared/js/phone/role-friendship-contract.js'), 'utf8');

function loadContract() {
  const sandbox = {Object, Array, String, Number, JSON, console};
  sandbox.window = sandbox;
  runInNewContext(contractSource, sandbox);
  return sandbox.window.RoleFriendship;
}

const ACCOUNT = 'MAO-SYNTHACCOUNT01';
const AUTHOR = 'role_synth_author';
const VIEWER = 'role_synth_viewer';

function grant(overrides = {}) {
  return {
    issuer: 'mao-social-server',
    accountId: ACCOUNT,
    authorRoleId: AUTHOR,
    viewerRoleId: VIEWER,
    relationshipVersion: 3,
    grantedAt: 1_800_000_000_000,
    verifiedBy: 'server',
    status: 'accepted',
    userAuthorized: true,
    revoked: false,
    revokedAt: null,
    ...overrides
  };
}

function authority(records, issuer = 'mao-social-server') {
  return loadContract().create({issuer, readRecords: () => records});
}

const versionOf = read => (read && read.version) || null;

test('正向：服务端已验证的授权按稳定角色 ID 建立关系', () => {
  const read = authority([grant()]).read(ACCOUNT, AUTHOR, VIEWER);
  assert.equal(versionOf(read), '3');
  assert.equal(read.status, 'accepted');
  assert.equal(read.userAuthorized, true);
  assert.equal(read.revoked, false);
  assert.equal(read.accountId, ACCOUNT);
  assert.equal(read.authorRoleId, AUTHOR);
  assert.equal(read.viewerRoleId, VIEWER);
});

test('反向：撤销后即使记录仍在也不建立关系', () => {
  assert.equal(authority([grant({revoked: true})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({revokedAt: 1_800_000_001_000})]).read(ACCOUNT, AUTHOR, VIEWER), null);
});

test('反向：用户未授权 / 关系未接受时拒绝', () => {
  assert.equal(authority([grant({userAuthorized: false})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({userAuthorized: 'true'})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({status: 'pending'})]).read(ACCOUNT, AUTHOR, VIEWER), null);
});

test('反向：账号不一致 / 角色 ID 不一致 / 自关系一律拒绝', () => {
  const provider = authority([grant()]);
  assert.equal(provider.read('MAO-SYNTHACCOUNT02', AUTHOR, VIEWER), null);
  assert.equal(provider.read(ACCOUNT, 'role_other', VIEWER), null);
  assert.equal(provider.read(ACCOUNT, AUTHOR, 'role_other'), null);
  assert.equal(provider.read(ACCOUNT, AUTHOR, AUTHOR), null);
});

test('反向：未带服务端验证标记的旧记录不得被当作好友授权', () => {
  const legacyNoFlag = grant();
  delete legacyNoFlag.verifiedBy;
  assert.equal(authority([legacyNoFlag]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({verifiedBy: 'client-import'})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({verifiedBy: 'nickname-match'})]).read(ACCOUNT, AUTHOR, VIEWER), null);
});

test('反向：缺版本 / 缺签发方 / 缺时间 / 缺角色 ID 的记录一律忽略', () => {
  assert.equal(authority([grant({relationshipVersion: 0})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({relationshipVersion: '3'})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({issuer: ''})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({grantedAt: 0})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({authorRoleId: ''})]).read(ACCOUNT, AUTHOR, VIEWER), null);
  assert.equal(authority([grant({revokedAt: 'yesterday'})]).read(ACCOUNT, AUTHOR, VIEWER), null);
});

test('反向：签发方不一致的记录不得冒充当前签发方', () => {
  const provider = authority([grant({issuer: 'someone-else'})]);
  assert.equal(provider.read(ACCOUNT, AUTHOR, VIEWER), null);
});

test('版本语义：取最高有效版本，低版本回放不能降级已有授权', () => {
  const provider = authority([
    grant({relationshipVersion: 5}),
    grant({relationshipVersion: 2}),
    grant({relationshipVersion: 4})
  ]);
  assert.equal(versionOf(provider.read(ACCOUNT, AUTHOR, VIEWER)), '5');
});

test('反向：读取方抛错或返回非数组时失败关闭（按非好友）', () => {
  const contract = loadContract();
  const throwing = contract.create({issuer: 'mao-social-server', readRecords: () => { throw new Error('db down'); }});
  assert.equal(throwing.read(ACCOUNT, AUTHOR, VIEWER), null);
  const notArray = contract.create({issuer: 'mao-social-server', readRecords: () => ({records: [grant()]})});
  assert.equal(notArray.read(ACCOUNT, AUTHOR, VIEWER), null);
  const missing = contract.create({issuer: 'mao-social-server', readRecords: () => [null, 'junk', 42]});
  assert.equal(missing.read(ACCOUNT, AUTHOR, VIEWER), null);
});

test('反向：未配置签发方或读取方时拒绝创建，避免空授权被误用', () => {
  const contract = loadContract();
  assert.throws(() => contract.create({}), /FRIENDSHIP_AUTHORITY_CONFIG_REQUIRED/);
  assert.throws(() => contract.create({issuer: 'mao-social-server'}), /FRIENDSHIP_AUTHORITY_CONFIG_REQUIRED/);
});

test('集成：合同提供者接入 phone_context 后，好友动态按版本授权才可见', () => {
  const contract = loadContract();
  const context = {
    window: {}, Date, JSON, Array, String, Number, Object, Boolean, Math, console
  };
  context.window.document = {
    querySelector(selector) {
      if (selector === 'meta[name="mao-account-id"]') return {content: ACCOUNT};
      return null;
    }
  };
  context.window.__MAO_ACCOUNT_SCOPE__ = {accountId: ACCOUNT, role: 'user', ready: true};
  context.window.PhoneStorage = {
    getCharacters: () => [{id: AUTHOR, name: '合成作者'}, {id: VIEWER, name: '合成查看者'}]
  };
  runInNewContext(readFileSync(resolve(root, 'shared/js/phone/phone_context.js'), 'utf8'), context);
  const NS = context.window.PhoneContext;

  // 未注册签发方：默认拒绝。
  const anonymous = NS.prepareFriendAudience(undefined);
  assert.equal(anonymous.isFriend(AUTHOR, VIEWER), false, '生产默认必须拒绝好友关系');

  // 授权可见，撤销后不可见。
  let records = [grant()];
  const provider = contract.create({issuer: 'mao-social-server', readRecords: () => records});
  const audience = NS.prepareFriendAudience(provider.read.bind(provider));
  assert.equal(audience.isFriend(AUTHOR, VIEWER), true);
  records = [grant({revokedAt: 1_800_000_002_000})];
  const revoked = NS.prepareFriendAudience(provider.read.bind(provider));
  assert.equal(revoked.isFriend(AUTHOR, VIEWER), false, '撤销后必须立即失效');

  // 关系版本在同一轮内变化时 verify 必须失败（迟到授权不得混入）。
  records = [grant()];
  const mutable = NS.prepareFriendAudience(provider.read.bind(provider));
  assert.equal(mutable.isFriend(AUTHOR, VIEWER), true);
  records = [grant({relationshipVersion: 4})];
  assert.throws(() => mutable.verify(), /FRIEND_AUDIENCE_CHANGED/);
});
