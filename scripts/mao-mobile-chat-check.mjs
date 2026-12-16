import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const origin = "http://127.0.0.1:8765";
  const page = await browser.newPage({
    isMobile: true,
    viewport: { width: 360, height: 740 },
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(origin + "/")
      ? route.continue()
      : route.abort(),
  );
  await page.addInitScript(() => {
    localStorage.ai_custom_characters = JSON.stringify([
      { id: "a", name: "Alpha" },
    ]);
    localStorage.phone_groups = JSON.stringify([
      { id: "g", groupName: "Group" },
    ]);
  });
  await page.goto(origin + "/chat/chat/chat-detail.html?id=a");
  await page.waitForFunction(() => window.MaoV21Chat?.current()?.id === "a");
  const keyboard = await page.evaluate(async () => {
    const viewport = window.visualViewport;
    const phone = document.querySelector("#phone");
    Object.defineProperties(viewport, {
      height: { value: innerHeight - 240, configurable: true },
      offsetTop: { value: 180, configurable: true },
    });
    viewport.dispatchEvent(new Event("resize"));
    const fit =
      phone.dataset.v21Keyboard === "open" &&
      phone.style.getPropertyValue("--v21-vv-offset") === "180px";
    delete viewport.height;
    delete viewport.offsetTop;
    viewport.dispatchEvent(new Event("resize"));
    await new Promise((resolve) => setTimeout(resolve, 180));
    return fit && !phone.hasAttribute("data-v21-keyboard");
  });
  assert.equal(keyboard, true);
  console.log("PASS simulated shifted visual viewport and keyboard close");
  const results = await page.evaluate(async () => {
    const input = document.querySelector("#messageInput");
    const api = window.MaoV21Chat;
    input.value = "first";
    const pending = sendMsg();
    await sendMsg();
    input.value = "next";
    input.dispatchEvent(new Event("input"));
    await pending;
    const rows = () => JSON.parse(localStorage.chat_history_a);
    const view = () => window.__MAO_V21_R21_STATE__.messages.Alpha[0];
    const mid = rows()[0].mid;
    const result = [rows().length, input.value, rows()[0].text];
    await api.saveTranslation(mid, "译文", "ZH");
    api.refresh();
    result.push(view().translation, view().translationLanguage);
    await api.setFavorite(mid, true);
    result.push(rows()[0].favorite);
    await api.editMessage(mid, "edited");
    result.push(rows()[0].text, !!view().translation);
    await api.recallMessage(mid);
    result.push(rows()[0].type);
    api.sendText = async () => ({
      ok: false,
      persisted: true,
      code: "EMPTY_REPLY",
    });
    await sendMsg();
    result.push(input.value);
    input.value = "retain";
    api.sendText = async () => ({ ok: false, code: "HISTORY_WRITE_FAILED" });
    await sendMsg();
    result.push(input.value);
    return result;
  });
  assert.deepEqual(results, [
    1,
    "next",
    "first",
    "译文",
    "ZH",
    true,
    "edited",
    false,
    "recalled",
    "",
    "retain",
  ]);
  console.log(
    "PASS local send, draft, translation, favorite, edit, recall, simulated generation/write failures",
  );
  await page.goto(origin + "/chat/chat/avatar-manager.html?roleId=a");
  await page.click("#backLink", { timeout: 4000 });
  await page.waitForFunction(
    () => window.__MAO_V21_R21_STATE__?.page === "chatSettings",
    null,
    { timeout: 4000 },
  );
  await page.goto(
    origin + "/chat/v21/r21.html?chat=g&name=Group&page=chatSettings",
  );
  await page.waitForFunction(
    () => window.__MAO_V21_R21_STATE__?.page === "groupSettings",
    null,
    { timeout: 4000 },
  );
  assert.equal(await page.evaluate(() => MaoV21Chat.current().type), "group");
  console.log("PASS avatar return and group settings");
  await page.goto(origin + "/chat/v21/r21.html?page=moments");
  await page.waitForFunction(
    () => window.__MAO_V21_R21_STATE__?.page === "moments",
  );
  const moments = await page.evaluate(() => {
    const old = {
      id: "old",
      content: "post",
      comments: ["A: old"],
      likeCount: 1,
      liked: true,
    };
    localStorage.moments = JSON.stringify([old]);
    MaoV21Chat.addMomentComment("old", { text: "new" });
    MaoV21Chat.setMomentLike("old", false);
    MaoV21Chat.setMomentLike("old", true);
    const post = JSON.parse(localStorage.moments)[0];
    const output = [
      post.likes,
      post.comments[0],
      post.comments[1].content,
      post.commentList.length,
    ];
    go("composeMoment");
    const input = document.querySelector("#postText");
    input.value = "draft";
    visibilityDraft = { mode: 2, groups: [], people: ["A"] };
    publishMoment();
    output.push(input.value, JSON.parse(localStorage.moments).length);
    visibilityDraft = { mode: 1, groups: [], people: [] };
    publishMoment();
    output.push(JSON.parse(localStorage.moments)[0].visibility);
    localStorage.moments = "invalid";
    go("composeMoment");
    input.value = "protected";
    publishMoment();
    output.push(localStorage.moments, input.value);
    return output;
  });
  assert.deepEqual(moments, [
    1,
    "A: old",
    "new",
    2,
    "draft",
    1,
    "private",
    "invalid",
    "protected",
  ]);
  console.log(
    "PASS legacy comments, likes, visibility and corrupt storage protection",
  );
} finally {
  await browser.close();
}
