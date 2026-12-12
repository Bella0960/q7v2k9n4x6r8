// V19 renders the directory and its sections as nested, initially closed details.
// Use the same summary clicks as a user, without forcing a hidden target.
export async function revealSettingsControl(page, selector) {
  await page.locator(selector).waitFor({state:'attached'});
  for (let level = 0; level < 2; level++) {
    const summary = page.locator('details:not([open]):has(' + selector + ') > summary').first();
    if (!await summary.count()) break;
    await summary.click();
  }
  await page.locator(selector).waitFor({state:'visible'});
}
