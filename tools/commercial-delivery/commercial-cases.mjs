// Contract for a local, synthetic Worker + SQLite fixture after account handoff.
// No default network endpoint. No fixture means the suite cannot report success.
import assert from 'node:assert/strict';

export async function runCommercialCases(createFixture) {
  assert.equal(typeof createFixture, 'function', 'local account fixture required');
  const passed = [];
  async function check(name, execute) {
    const fixture = await createFixture();
    try {
      await execute(fixture);
      passed.push(name);
    } finally {
      await fixture.close();
    }
  }
  for (const network of ['wifi', 'mobile', 'vpn']) {
    await check('network-'+network, async f => {
      await f.switchNetwork(network);
      assert.equal(await f.active(), true);
      assert.equal(await f.blocked(), false);
    });
  }
  for (const reason of ['new-device-burst', 'concurrent-sessions', 'access-volume']) {
    await check(reason, async f => {
      await f.simulate(reason);
      assert.equal(await f.warningVisible('admin', reason), true);
      assert.equal(await f.warningVisible('user', reason), false);
      assert.equal(await f.auditContainsPrivateContent(), false);
    });
  }
  await check('single-redemption', async f => {
    const results = await Promise.all([f.redeem(), f.redeem()]);
    assert.equal(results.filter(x=>x===true).length, 1);
    assert.equal(await f.activeGrants(), 1);
    assert.equal(await f.grantAuditCount(), 1);
  });
  for (const reason of ['expired-grant','revoked-session','disabled','banned']) {
    await check(reason, async f => {
      const entries = ['web','pwa','apk','old-entry','background'];
      for (const entry of entries) assert.equal(await f.allowed(entry), true);
      await f.invalidate(reason);
      await f.switchMask();
      for (const entry of entries) assert.equal(await f.allowed(entry), false);
      assert.equal(await f.committedWritesAfterInvalidation(), 0);
    });
  }
  await check('framing', async f => {
    assert.equal(await f.canEmbed('foreign'), false);
    assert.equal(await f.canEmbed('approved-internal'), true);
    assert.equal(await f.topLevelWorks(), true);
  });
  return passed;
}
