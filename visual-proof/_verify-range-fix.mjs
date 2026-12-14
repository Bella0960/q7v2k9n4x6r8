import { chromium } from "playwright";
const B = "http://127.0.0.1:5173/";
const br = await chromium.launch({ headless: true, args: ["--no-sandbox", "--no-proxy-server", "--force-color-profile=srgb"] });
const shots = [
  ["profile-restored", "profile/profile.html", 390, true],
  ["contacts-restored", "chat/contacts/contacts.html", 390, true],
  ["shake-restored", "chat/shake/shake.html", 390, true],
  ["appearance-clean", "settings/appearance.html", 390, true],
];
for (const [key, path, w, mobile] of shots) {
  const c = await br.newContext({ viewport: { width: w, height: 844 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block" });
  const p = await c.newPage();
  await p.goto(B + path, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(450);
  const res = await p.evaluate(() => ({
    statusBarDom: document.querySelectorAll('.status-bar,.status:not(.stage)').length,
    timeText: (() => { const a = []; const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w2.nextNode()) { const t = w2.currentNode.textContent.trim(); if (/^\d{1,2}:\d{2}$/.test(t)) a.push(t); } return a.slice(0, 3); })()
  }));
  await p.screenshot({ path: `visual-proof/range-fix-${key}.png` });
  console.log(key, JSON.stringify(res));
  await c.close();
}
await br.close();
console.log("done");
