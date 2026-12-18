// Local page regression fixture only. No server session or cloud delivery.
export async function installLifeFixture(context) {
  await context.route(/\.html(?:\?|$)/, async route => {
    const response = await route.fetch();
    const html = await response.text();
    const injection = '<meta name="mao-account-id" content="MAO-TEST0000000001"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"MAO-TEST0000000001",ready:true}</script>';
    await route.fulfill({response,body:html.replace(/<head[^>]*>/i, match => match+injection)});
  });
}
