import { chromium } from "playwright";
const B = "http://127.0.0.1:5173/";
const br = await chromium.launch({ headless: true, args: ["--no-sandbox", "--force-color-profile=srgb"] });
const checks = [
  ["index-desktop", "index.html", 1280, 800, false],
  ["chat-list", "chat/chat/chat.html", 390, 844, true],
  ["chat-detail", "chat/chat/chat-detail.html", 390, 844, true],
  ["profile", "profile/profile.html", 390, 844, true],
];
for (const [key, path, w, h, mobile] of checks) {
  const c = await br.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block" });
  const p = await c.newPage();
  await p.goto(B + path, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(450);
  const res = await p.evaluate(() => {
    const timeText = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode.textContent.trim();
      if (/^\d{1,2}:\d{2}$/.test(t)) timeText.push(t);
    }
    return {
      statusBarDom: document.querySelectorAll('.status-bar,.statusbar:not([data-maomao-system-statusbar])').length,
      timeText,
      editIndicator: !!document.getElementById('editModeIndicator'),
      editBtns: ['editAddWidgetBtn', 'editGlassBtn', 'editDoneBtn'].map(id => !!document.getElementById(id))
    };
  });
  await p.screenshot({ path: `visual-proof/statusbar-removed-${key}.png` });
  console.log(key, JSON.stringify(res));
  await c.close();
}
await br.close();
console.log("verify done");
