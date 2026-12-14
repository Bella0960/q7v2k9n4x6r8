import { chromium } from "playwright";
const B = "http://127.0.0.1:5173/";
const br = await chromium.launch({ headless: true, args: ["--no-sandbox", "--no-proxy-server"] });
const routes = [
  ["index", "index.html", ".phone"],
  ["chat-home", "chat/chat/chat.html", ".phone-mockup"],
  ["contacts", "chat/contacts/contacts.html", ".phone-mockup"],
  ["chat-detail", "chat/chat/chat-detail.html", ".phone-mockup"],
  ["chat-settings", "chat/chat/chat-settings.html", "#archiveSettingsIndex"],
  ["files", "chat/chat/files.html", ".fa-hero"],
  ["diary", "diary/diary.html", ".v4-nav-btn,#moreBtn"],
  ["appearance", "settings/appearance.html", ".v4-hero,#rowGlass"],
  ["date-v5", "chat/date/date.html", "#drawer"],
  ["moments", "chat/moments/moments.html", ".phone-mockup"],
];
let pass = 0, fail = 0;
for (const [key, path, anchor] of routes) {
  const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const p = await c.newPage();
  const errs = [];
  p.on("pageerror", e => errs.push(e.message.slice(0, 60)));
  try {
    await p.goto(B + path, { waitUntil: "domcontentloaded", timeout: 15000 });
    await p.waitForTimeout(650);
    const r = await p.evaluate((sel) => {
      const el = document.querySelector(sel);
      return { anchor: !!el, bodyLen: document.body.innerHTML.length, bg: getComputedStyle(document.body).backgroundColor };
    }, anchor);
    const ok = r.anchor && r.bodyLen > 2000 && errs.length === 0;
    if (ok) pass++; else fail++;
    console.log((ok ? "PASS" : "FAIL") + " " + key + " 锚点=" + r.anchor + " 长度=" + r.bodyLen + (errs.length ? " JS错误:" + errs.join("|") : ""));
  } catch (e) {
    fail++;
    console.log("FAIL " + key + " 加载异常: " + e.message.split("\n")[0]);
  }
  await c.close();
}
await br.close();
console.log("=== 整机回归：" + pass + " pass / " + fail + " fail ===");
