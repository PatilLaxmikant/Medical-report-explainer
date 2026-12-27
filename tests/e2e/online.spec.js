// The version that runs on Vercel: built page, password, and Vercel's 4.5 MB request limit. The AI is simulated.
import {test, expect} from "@playwright/test";
import http from "node:http";
import {createHandler, page as builtPage} from "../../server/handler.js";
import fs from "node:fs";

const SITE = "https://demo.example", PASSWORD = "a long test password";
let server, seen, sizes;
test.beforeEach(async ({page}) => {
  seen = []; sizes = [];
  const ai = {name: "Gemini", model: "test", ask: async r => { seen.push(r); return {answer: {summary: "ONLINE-OK", tests: [], medicines: [], questions: []}, usage: {}}; }};
  server = http.createServer(createHandler({online: true, password: PASSWORD, providers: [ai], log() {}}));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  await page.route(/^https:\/\//, async route => {
    const q = route.request(), u = new URL(q.url());
    if (u.origin !== SITE) return route.abort();
    if (u.pathname === "/") return route.fulfill({contentType: "text/html", body: builtPage()});
    if (u.pathname === "/local-ai.js") return route.fulfill({contentType: "text/javascript", body: fs.readFileSync(new URL("../../server/local-ai.js", import.meta.url), "utf8")});
    const data = q.postDataBuffer(); if (data) sizes.push(data.length);
    const [status, body] = await new Promise((ok, no) => {
      const r = http.request({port: server.address().port, host: "127.0.0.1", method: q.method(), path: u.pathname, headers: {...q.headers(), host: u.host}}, async x => { const c = []; for await (const b of x) c.push(b); ok([x.statusCode, Buffer.concat(c)]); });
      r.on("error", no); r.end(data ?? undefined);
    });
    await route.fulfill({status, contentType: "application/json", body});
  });
  await page.goto(SITE);
});
test.afterEach(() => server.close());

test("asks for a password, refuses a wrong one, and remembers the right one in this tab", async ({page}) => {
  await page.locator("#text").fill("Hb 9.8"); await page.locator("#password").fill("wrong"); await page.locator("#go").click();
  await expect(page.locator("#msg")).toHaveText("The password is not correct."); expect(seen).toHaveLength(0);
  await page.locator("#password").fill(PASSWORD); await page.locator("#go").click();
  await expect(page.locator("#res")).toContainText("ONLINE-OK");
  await page.reload(); await expect(page.locator("#password")).toHaveValue(PASSWORD);
});
test("six large, detailed photos are made small enough to send", async ({page}) => {
  await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 3000; c.height = 4000; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 3000, 4000); x.fillStyle = "#000"; x.font = "34px Arial";
    for (let y = 40; y < 4000; y += 44) x.fillText("Haemoglobin 9.8 g/dL 12.0 - 15.0  ".repeat(5) + y, 20, y);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", .95)), d = new DataTransfer();
    for (let i = 0; i < 6; i++) d.items.add(new File([b], i + ".jpg", {type: "image/jpeg"}));
    const f = document.getElementById("file"); f.files = d.files; f.dispatchEvent(new Event("change"));
  });
  await expect(page.locator("#thumbs figure")).toHaveCount(6);
  await page.locator("#password").fill(PASSWORD); await page.locator("#go").click();
  await expect(page.locator("#msg")).toHaveText(/Done|too large/, {timeout: 25000});
  for (const s of sizes) expect(s).toBeLessThanOrEqual(4.2e6);
  console.log("result:", await page.locator("#msg").textContent(), "sizes:", sizes);
});
