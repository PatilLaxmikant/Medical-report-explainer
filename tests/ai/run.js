// Sends the made-up reports to the real AI, using the app's own prompt, and scores the answers.
//   npm run test:ai                       all scenarios: Claude (paid) first, else Gemini (free tier)
//   npm run test:ai -- --only=rx-printed  one scenario
//   npm run test:ai -- --provider=gemini  skip Claude (or --provider=claude: never use Gemini)
//   npm run test:ai -- --resume           continue a run that stopped at a limit
//   npm run test:ai:dry                   only draws the report images; no AI, no cost
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "@playwright/test";
import {app} from "../helpers/app.js";
import {scenarios, asText} from "./scenarios.js";
import {score} from "./score.js";
import {claude, gemini, realKey, runAll, GEMINI_MODELS, CLAUDE_MODEL} from "../../server/providers.js";

// The page uses the platform's balanced tier, so a Sonnet model is the closest match.
const MODEL = process.env.EVAL_MODEL || CLAUDE_MODEL;
const GEMINI_MODEL = process.env.GEMINI_MODEL || GEMINI_MODELS[0];
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.split("=")[1];
const dry = process.argv.includes("--dry"), resume = process.argv.includes("--resume"), only = arg("only"), want = arg("provider");
if (want && !["claude", "gemini"].includes(want)) { console.error("Use --provider=claude or --provider=gemini"); process.exit(2); }
const list = scenarios.filter(s => !only || s.id === only);
if (!list.length) { console.error(`No scenario called "${only}"`); process.exit(2); }
const out = new URL("./output/", import.meta.url);
fs.mkdirSync(out, {recursive: true});

const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const smudge = s => esc(s).replace(/~~(.+?)~~/g, '<span class="smudge">$1</span>');
function html(s) {
  const ranges = s.hiddenRanges ?? [];
  const table = s.rows?.length ? `<table><tr><th>Test<th>Result<th>Unit<th>Reference range</tr>${s.rows.map((r, i) => `<tr><td>${esc(r[0])}<td><b>${esc(r[1])}</b><td>${esc(r[2])}<td>${esc(ranges[i] ?? r[3])}</tr>`).join("")}</table>` : "";
  return `<style>body{margin:0;background:#77706a;width:1000px;height:1250px;overflow:hidden}
  main{background:#fff;width:920px;min-height:1130px;margin:40px;padding:50px;box-sizing:border-box;font:24px Arial;color:#111}
  .hand{font:34px "Segoe Print","Ink Free","Comic Sans MS",cursive;color:#1b2a6b}
  table{width:100%;border-collapse:collapse;margin:30px 0}th,td{text-align:left;padding:12px 6px;border-bottom:1px solid #999}
  .smudge{filter:blur(11px);background:#1b2a6b99}
  .phone main{transform:rotate(-3deg) skewX(1deg);filter:blur(.7px) contrast(.85)}
  .phone::after{content:"";position:fixed;inset:0;background:linear-gradient(115deg,#0000 35%,#0007 80%)}
  .cropped main{margin-left:0;transform:translateX(0);width:1420px}.cropped table{width:1320px}.cropped th,.cropped td{width:25%}</style>
  <body class="${s.photo}"><main class="${s.look}"><h2>${esc(s.title)}</h2><p>${esc(s.patient)}</p>${table}${(s.meds ?? []).map(m => `<p>${smudge(m.line)}</p>`).join("")}${(s.notes ?? []).map(n => `<p>${esc(n)}</p>`).join("")}</main>`;
}

const browser = await chromium.launch({channel: process.env.PW_CHANNEL || "chrome"});
const images = {};
for (const s of list) if (s.photo !== "text") {
  const p = await browser.newPage({viewport: {width: 1000, height: 1250}});
  await p.setContent(html(s));
  images[s.id] = await p.screenshot({type: "jpeg", quality: 85, path: fileURLToPath(new URL(`${s.id}.jpg`, out))});
  await p.close();
}
await browser.close();
if (dry) { console.log(`Drew ${Object.keys(images).length} report images in tests/ai/output. The AI was not called.`); process.exit(0); }

const geminiKey = realKey(process.env.GEMINI_API_KEY), providers = [];
// Without a usable key, remove the variable so the SDK can still find an `ant auth login` sign-in.
if (!realKey(process.env.ANTHROPIC_API_KEY)) delete process.env.ANTHROPIC_API_KEY;
// With only a Gemini key, go straight to Gemini.
if (want === "claude" || (want !== "gemini" && (realKey(process.env.ANTHROPIC_API_KEY) || !geminiKey))) providers.push(claude({model: MODEL}));
if (want !== "claude" && geminiKey) providers.push(gemini({model: GEMINI_MODEL, key: geminiKey}));

const file = p => new URL(`results-${p.model}.json`, out);
const {provider, results, usage, error} = await runAll({
  providers, list, score,
  request: s => ({images: images[s.id] ? [images[s.id]] : [], prompt: app.buildPrompt(s.lang, images[s.id] ? "" : asText(s), images[s.id] ? 1 : 0)}),
  done: p => resume && fs.existsSync(file(p)) ? JSON.parse(fs.readFileSync(file(p), "utf8")).results.filter(r => list.some(s => s.id === r.id)) : [],
});
if (results.length) fs.writeFileSync(file(provider), JSON.stringify({provider: provider.name, model: provider.model, complete: !error, date: new Date().toISOString(), usage, results}, null, 1));
const bad = results.filter(r => r.critical.length).length;
if (results.length) {
  console.log(`\n${results.length - bad}/${results.length} scenarios without a critical mistake. AI: ${provider.name} (${provider.model}). Tokens: ${usage.input} in, ${usage.output} out.`);
  console.log("Answers saved in tests/ai/output for a doctor or pharmacist to review.");
  if (provider.name !== "Claude") console.log(`NOTE: this measures ${provider.name}. The claude.ai version of the page uses Claude, so it can behave differently.`);
}
if (error) {
  console.error(`\nNOT COMPLETE: ${results.length} of ${list.length} scenarios were tested. ${error.message}`);
  if (!geminiKey && want !== "claude") console.error("Add ANTHROPIC_API_KEY or GEMINI_API_KEY to the .env file. See README.md.");
}
// Not process.exit(): on Windows that can crash Node while a connection is closing.
process.exitCode = error ? 2 : bad ? 1 : 0;
