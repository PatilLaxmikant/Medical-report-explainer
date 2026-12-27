// Drives the real page in a browser with a simulated AI, so results are repeatable and free.
import {test, expect} from "@playwright/test";
import fs from "node:fs";

const pdfjs = f => fs.readFileSync(new URL(`../../node_modules/pdfjs-dist/build/${f}`, import.meta.url));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const photo = (name = "report.png") => ({name, mimeType: "image/png", buffer: PNG});
const REPLY = {summary: "SUMMARY-A", urgent: "", unreadable: [], tests: [{name: "Haemoglobin", value: "9.8", unit: "g/dL", range: "12.0 - 15.0", status: "low", meaning: "Carries oxygen."}], medicines: [], questions: ["Why is it low?"]};

async function open(page, mock = {}) {
  await page.route(/^https:\/\//, r => {
    const u = r.request().url();
    if (u.endsWith("pdf.min.js")) return r.fulfill({contentType: "text/javascript", body: pdfjs("pdf.min.js"), headers: {"access-control-allow-origin": "*"}});
    if (u.endsWith("pdf.worker.min.js")) return r.fulfill({contentType: "text/javascript", body: pdfjs("pdf.worker.min.js"), headers: {"access-control-allow-origin": "*"}});
    return r.abort();
  });
  await page.addInitScript(m => {
    if (!localStorage.getItem("lang")) localStorage.setItem("lang", "English");
    window.mock = {reply: null, error: null, delay: 0, maxImages: 5, calls: [], spoken: [], ...m};
    if (m.noClaude) return;
    const sample = Object.assign(async () => {}, {
      limits: async () => mock.maxImages ? {images: {maxCount: mock.maxImages}} : {},
      json: async (prompt, o = {}) => {
        mock.calls.push({prompt, images: o.images?.length ?? 0});
        await new Promise((ok, no) => { const t = setTimeout(ok, mock.delay); o.signal?.addEventListener("abort", () => { clearTimeout(t); no({code: "cancelled"}); }); });
        if (mock.error) throw {code: mock.error};
        return structuredClone(mock.reply);
      },
    });
    const tts = {onState(f) { mock.state = f; }, stop() {}, speak: async lines => { mock.spoken = lines; }};
    window.claude = {use: async n => n === "sample" ? sample : n === "tts" && !m.noTts ? tts : null};
  }, {reply: REPLY, ...mock});
  await page.goto("/");
}
const go = page => page.locator("#go").click();
const explain = async (page, text = "Haemoglobin 9.8") => { await page.locator("#text").fill(text); await go(page); };
const res = page => page.locator("#res");
const msg = page => page.locator("#msg");

test.describe("first visit", () => {
  test("starts empty: no result is shown before a report is added", async ({page}) => {
    await open(page);
    await expect(page.locator("#tag")).toHaveText("No report added yet");
    await expect(page.locator("#res .row")).toHaveCount(0); await expect(page.locator("#copy")).toBeDisabled();
  });
  test("example is shown only on request, labelled, and replaced by the real result", async ({page}) => {
    await open(page); await page.locator("#example").click();
    await expect(page.locator("#tag")).toHaveText("Example report, not a real patient");
    await expect(res(page)).toContainText("Ferrous"); await explain(page);
    await expect(res(page)).toContainText("SUMMARY-A"); await expect(res(page)).not.toContainText("Ferrous");
    await expect(page.locator("#tag")).toHaveText("Your report explained");
  });
  test("pressing the button with nothing added does not call the AI", async ({page}) => {
    await open(page); await go(page);
    await expect(msg(page)).toContainText("Add a photo");
    expect(await page.evaluate(() => mock.calls.length)).toBe(0);
  });
  test("signed-out visitor is told what to do", async ({page}) => {
    await open(page, {noClaude: true}); await explain(page);
    await expect(msg(page)).toContainText("signed in");
  });
  test("language choice is remembered", async ({page}) => {
    await open(page); await page.locator("#lang").selectOption("Tamil"); await page.reload();
    await expect(page.locator("#lang")).toHaveValue("Tamil");
  });
});

test.describe("adding a report", () => {
  test("several photos are sent together, in order, and one can be removed", async ({page}) => {
    await open(page);
    await page.locator("#file").setInputFiles([photo("1.png"), photo("2.png"), photo("3.png")]);
    await expect(page.locator("#thumbs figure")).toHaveCount(3);
    await page.getByLabel("Remove page 2").click(); await go(page);
    await expect(res(page)).toContainText("SUMMARY-A");
    expect(await page.evaluate(() => mock.calls[0].images)).toBe(2);
  });
  test("lab PDF: page image and exact text both reach the AI", async ({page, context}) => {
    const p = await context.newPage(); await p.setContent("<p>Haemoglobin 9.8 g/dL 12.0 - 15.0</p>"); const buffer = await p.pdf(); await p.close();
    await open(page); await page.locator("#file").setInputFiles({name: "lab.pdf", mimeType: "application/pdf", buffer});
    await expect(page.locator("#thumbs figure")).toHaveCount(1); await go(page);
    await expect(res(page)).toContainText("SUMMARY-A");
    const c = await page.evaluate(() => mock.calls[0]);
    expect(c.images).toBe(1); expect(c.prompt).toContain("Haemoglobin 9.8 g/dL 12.0 - 15.0");
  });
  test("long PDF says that only the first pages were added", async ({page, context}) => {
    const p = await context.newPage(); await p.setContent('<p style="break-after:page">x</p>'.repeat(10)); const buffer = await p.pdf(); await p.close();
    await open(page); await page.locator("#file").setInputFiles({name: "long.pdf", mimeType: "application/pdf", buffer});
    await expect(msg(page)).toContainText("Only the first 8 pages");
    await expect(page.locator("#thumbs figure")).toHaveCount(8);
  });
  test("password-protected PDF gives a way forward", async ({page}) => {
    await open(page); await page.locator("#file").setInputFiles({name: "locked.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(new URL("../fixtures/locked.pdf", import.meta.url))});
    await expect(msg(page)).toContainText("password");
  });
  test("damaged PDF is reported and the page stays usable", async ({page}) => {
    await open(page); await page.locator("#file").setInputFiles({name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf")});
    await expect(msg(page)).toContainText("could not be opened"); await expect(page.locator("#go")).toBeEnabled();
  });
  test("iPhone HEIC photo is refused clearly", async ({page}) => {
    await open(page); await page.locator("#file").setInputFiles({name: "IMG_1.heic", mimeType: "image/heic", buffer: PNG});
    await expect(msg(page)).toContainText("JPG, PNG, WebP or PDF");
  });
  test("file with no type, as some Android file managers send, still works", async ({page}) => {
    await open(page);
    await page.evaluate(b => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], "REPORT.PNG", {type: ""})); const f = document.getElementById("file"); f.files = d.files; f.dispatchEvent(new Event("change")); }, PNG.toString("base64"));
    await expect(page.locator("#thumbs figure")).toHaveCount(1);
  });
  test("too many photos for one request is explained before sending", async ({page}) => {
    await open(page, {maxImages: 2}); await page.locator("#file").setInputFiles([photo(), photo(), photo()]); await go(page);
    await expect(msg(page)).toContainText("at most 2 pages");
    expect(await page.evaluate(() => mock.calls.length)).toBe(0);
  });
  test("very long text is never cut silently", async ({page}) => {
    await open(page); await page.locator("#text").evaluate(e => { e.value = "Haemoglobin 9.8\n".repeat(5000) + "LAST-RESULT"; }); await go(page);
    await expect(msg(page)).toContainText("too long");
    expect(await page.evaluate(() => mock.calls.length)).toBe(0);
  });
});

test.describe("patient safety", () => {
  test("AI says normal, arithmetic says low: shows Low and asks the reader to check", async ({page}) => {
    await open(page, {reply: {...REPLY, tests: [{...REPLY.tests[0], status: "normal", meaning: "This is fine."}]}}); await explain(page);
    const row = page.locator("#res .row").first();
    await expect(row.locator(".tag").first()).toHaveText("Low");
    await expect(row).toContainText("Check this with your doctor or pharmacist");
  });
  test("problem results come before normal ones", async ({page}) => {
    const t = REPLY.tests[0];
    await open(page, {reply: {...REPLY, tests: [{...t, name: "OK1", value: "13"}, {...t, name: "NORANGE", range: "", status: "unknown"}, {...t, name: "BAD1"}]}}); await explain(page);
    await expect(page.locator("#res .row > .head:first-child b")).toHaveText(["BAD1", "NORANGE", "OK1"]);
  });
  for (const [name, m] of Object.entries({
    "AI is unsure": {name: "Amlodipine", as_written: "Tab. Am[?] 5 mg", how: "daily", purpose: "BP", sure: false},
    "AI claims certainty but marked a doubtful part": {name: "Amlodipine", as_written: "Tab. Am[?] 5 mg", how: "daily", purpose: "BP", sure: true},
    "certainty is missing": {name: "Amlodipine", as_written: "Tab. Am 5 mg", how: "daily", purpose: "BP"},
    "nothing was actually read": {name: "Amlodipine", as_written: "", how: "daily", purpose: "BP", sure: true},
  })) test(`unclear medicine is never named (${name})`, async ({page}) => {
    await open(page, {reply: {...REPLY, medicines: [m]}}); await explain(page);
    await expect(res(page)).toContainText("Check this with your doctor or pharmacist");
    await expect(res(page)).not.toContainText("Amlodipine"); await expect(res(page)).not.toContainText("daily");
  });
  test("urgent warning is the first thing shown and read aloud", async ({page}) => {
    await open(page, {reply: {...REPLY, urgent: "GO-NOW"}}); await explain(page);
    await expect(page.locator("#res > *").first()).toHaveText("GO-NOW");
    await page.locator("#listen").click();
    expect((await page.evaluate(() => mock.spoken))[0].text).toBe("GO-NOW");
  });
  test("the AI cannot change the disclaimer", async ({page}) => {
    await open(page, {reply: {...REPLY, labels: {disclaimer: "Take any medicine you like"}}}); await explain(page);
    await expect(res(page)).toContainText("It is not a diagnosis");
  });
  for (const error of ["rate_limited", "invalid_json", "refused", "upstream_error", "session_expired"])
    test(`second report fails (${error}): first patient's result is not left on screen`, async ({page}) => {
      await open(page); await explain(page); await expect(res(page)).toContainText("SUMMARY-A");
      await page.evaluate(e => { mock.error = e; }, error); await explain(page, "Another patient");
      await expect(page.locator("#go")).toHaveText("Explain my report"); await expect(msg(page)).not.toBeEmpty();
      await expect(res(page)).not.toContainText("SUMMARY-A");
    });
  test("old result is cleared while the next report is being read", async ({page}) => {
    await open(page); await explain(page); await expect(res(page)).toContainText("SUMMARY-A");
    await page.evaluate(() => { mock.delay = 3000; }); await explain(page, "Another patient");
    await expect(page.locator("#go")).toHaveText("Stop"); await expect(res(page)).not.toContainText("SUMMARY-A");
  });
});

test.describe("things going wrong", () => {
  test("Stop cancels, and the next try works", async ({page}) => {
    await open(page, {delay: 5000}); await explain(page); await go(page);
    await expect(msg(page)).toHaveText("Stopped.");
    await page.evaluate(() => { mock.delay = 0; }); await go(page); await expect(res(page)).toContainText("SUMMARY-A");
  });
  test("photos not supported: suggests pasting text", async ({page}) => {
    await open(page, {maxImages: 0}); await page.locator("#file").setInputFiles(photo()); await go(page);
    await expect(msg(page)).toContainText("Paste the text");
  });
  test("malformed answer still shows its valid parts", async ({page}) => {
    await open(page, {reply: {summary: "PARTIAL", tests: [null, "x", REPLY.tests[0]], medicines: [null, 5], questions: "none", unreadable: null, labels: null}}); await explain(page);
    await expect(res(page)).toContainText("PARTIAL"); await expect(page.locator("#res .row")).toHaveCount(1);
  });
  test("HTML hidden in an answer is shown as text and never runs", async ({page}) => {
    const x = '<img src=x onerror="window.hacked=1">';
    await open(page, {reply: {summary: x, urgent: x, unreadable: [x], questions: [x], labels: {results: x, disclaimer: x}, tests: [{name: x, value: x, unit: x, range: x, status: x, meaning: x}], medicines: [{name: x, as_written: x, how: x, purpose: x, sure: true}]}}); await explain(page);
    await expect(page.locator("#res .sum")).toHaveText(x);
    expect(await page.locator("#res img").count()).toBe(0); expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  });
  test("Listen is hidden where speech is unavailable", async ({page}) => { await open(page, {noTts: true}); await expect(page.locator("#listen")).toBeHidden(); });
});

test.describe("every reader", () => {
  test("Urdu is laid out right to left, with numbers left to right", async ({page}) => {
    await open(page); await page.locator("#lang").selectOption("Urdu"); await explain(page);
    await expect(res(page)).toHaveAttribute("dir", "rtl"); await expect(page.locator("#res .val")).toHaveCSS("direction", "ltr");
  });
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024]])
    test(`no sideways scrolling at ${width}px`, async ({page}) => {
      await page.setViewportSize({width, height});
      await open(page, {reply: {...REPLY, tests: [{...REPLY.tests[0], name: "Anti-Cyclic-Citrullinated-Peptide-Antibody-Quantitative", range: "Negative: < 17.00, Equivocal 17.00-20.00, Positive > 20.00"}]}}); await explain(page);
      await expect(res(page)).toContainText("SUMMARY-A");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  test("can be used with the keyboard only", async ({page}) => {
    await open(page); await page.locator("#text").fill("Hb 9.8"); await page.keyboard.press("Tab"); await expect(page.locator("#go")).toBeFocused();
    await page.keyboard.press("Enter"); await expect(res(page)).toContainText("SUMMARY-A");
  });
  test("privacy: the report is not stored in the browser", async ({page}) => {
    await open(page); await explain(page, "PRIVATE-TEXT"); await expect(res(page)).toContainText("SUMMARY-A");
    expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + document.cookie)).not.toMatch(/PRIVATE-TEXT|SUMMARY-A/);
  });
});
