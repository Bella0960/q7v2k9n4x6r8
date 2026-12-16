import { chromium } from "playwright";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const paths =
  "index chat/v21/home chat/v21/r21?page=contacts chat/v21/r21?page=moments chat/v21/r21?page=me settings/settings diary/diary chat/date/date worldbook/memory/memory worldbook/characters/characters worldbook/worldbook/worldbook music/music cafe/cafe wallet/takeout games/games forum/forum wallet/wallet inspect-phone/select companion/live novel/novel chat/v21/r21?chat=test&name=Test chat/v21/r21?chat=test&name=Test&page=chatSettings".split(
    " ",
  );
const context = await b.newContext({
  viewport: { width: 360, height: 800 },
  reducedMotion: "reduce",
  isMobile: true,
  hasTouch: true,
  serviceWorkers: "block",
});
await context.route("**/*", (r) =>
  r.request().url().startsWith("http://127.0.0.1:8765/")
    ? r.continue()
    : r.abort(),
);
async function run() {
  while (paths.length) {
    const path = paths.shift(),
      p = await context.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
    await p.goto("http://127.0.0.1:8765/" + path.replace(/^[^?]+/, "$&.html"), {
      waitUntil: "domcontentloaded",
    });
    await p.waitForTimeout(600);
    for (let width of [360, 375, 390, 393, 412, 430, 768]) {
      await p.setViewportSize({ width, height: 800 });
      await p.waitForTimeout(110);
      if (path === "settings/settings") {
        for (let i = 0; i < 13; i++) {
          await p
            .locator(".lp-item")
            .nth(i)
            .evaluate((el) => el.click());
          await p.waitForTimeout(100);
          const info = await p
            .locator("[data-integrated-page]")
            .nth(i)
            .evaluate((el) => {
              const body = el.firstElementChild.shadowRoot || el;
              return {
                active: !el.inert && !el.parentElement.inert,
                offset: Math.round(
                  el.getBoundingClientRect().left -
                    el.parentElement.getBoundingClientRect().left,
                ),
                text: body.textContent.trim().length,
                controls: body.querySelectorAll("button,input,select,textarea")
                  .length,
                overflow: el.scrollWidth - el.clientWidth,
              };
            });
          console.log(JSON.stringify({ path, width, section: i + 1, ...info }));
          await p.evaluate(() => backToIndex());
          await p.waitForTimeout(80);
        }
      }
      console.log(
        JSON.stringify({
          path,
          width,
          errors,
          ...(await p.evaluate(() => ({
            url: location.pathname,
            inner: innerWidth,
            scroll: document.documentElement.scrollWidth,
            body: document.body.scrollWidth,
            len: document.body.innerText.length,
            phone: document.querySelector("#phone")?.getBoundingClientRect()
              .width,
          }))),
        }),
      );
    }
    await p.close();
  }
}
await Promise.all([run(), run(), run()]);
await b.close();
