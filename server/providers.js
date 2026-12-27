// The AIs that can read a report, in the order they are tried. Used by the server and the accuracy test.
import Anthropic from "@anthropic-ai/sdk";

// A problem with the key, quota or connection. Not an AI mistake, so it is never scored.
export class AccessError extends Error {
  constructor(message, code = "upstream_error") { super(message); this.code = code; }
}
const NOTE = "\n\nYour reply will be parsed as JSON.";
const toJson = text => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
// Treats an empty value or the text from .env.example as "no key"
export const realKey = k => k && k.trim() && k.trim() !== "your-key-here" ? k.trim() : null;

export function claude({model, client = new Anthropic()}) {
  return {name: "Claude", model, parallel: 4, async ask({prompt, images = [], signal}) {
    const content = [];
    for (const image of images) content.push({type: "image", source: {type: "base64", media_type: "image/jpeg", data: image.toString("base64")}});
    content.push({type: "text", text: prompt + NOTE});
    let m;
    // No fallback model inside the request on purpose: a refusal must count as a failure, not be hidden.
    try { m = await client.messages.stream({model, max_tokens: 32000, output_config: {effort: "medium"}, messages: [{role: "user", content}]}, {signal}).finalMessage(); }
    catch (e) { throw e instanceof Anthropic.AnthropicError ? new AccessError(e.message, e.status === 429 ? "rate_limited" : [401, 403].includes(e.status) || /credit/i.test(e.message) ? "key_problem" : "upstream_error") : e; }
    const usage = {input: m.usage.input_tokens, output: m.usage.output_tokens};
    if (m.stop_reason !== "end_turn") throw new Error(`Stopped early: ${m.stop_reason}`);
    return {answer: toJson(m.content.filter(b => b.type === "text").map(b => b.text).join("")), usage};
  }};
}

// Less hidden "thinking" makes the answer faster.
const THINKING = {"gemini-3.6-flash": "low", "gemini-3.5-flash-lite": "minimal"};
// Makes Gemini return exactly the fields the page reads.
const S = {type: "STRING"}, list = items => ({type: "ARRAY", items}), obj = properties => ({type: "OBJECT", properties, required: Object.keys(properties), propertyOrdering: Object.keys(properties)});
const SCHEMA = obj({
  summary: S, urgent: S, unreadable: list(S),
  tests: list(obj({name: S, value: S, unit: S, range: S, status: {type: "STRING", enum: ["low", "high", "normal", "abnormal", "unknown"]}, meaning: S})),
  medicines: list(obj({name: S, as_written: S, how: S, purpose: S, sure: {type: "BOOLEAN"}})),
  questions: list(S),
});
export function gemini({model, key, fetch = globalThis.fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log, attempts = 5, timeout = 90000}) {
  return {name: "Gemini", model, parallel: 3, async ask({prompt, images = [], signal}) {
    const parts = [];
    for (const image of images) parts.push({inline_data: {mime_type: "image/jpeg", data: image.toString("base64")}});
    parts.push({text: prompt + NOTE});
    const body = JSON.stringify({contents: [{role: "user", parts}], generationConfig: {responseMimeType: "application/json", responseSchema: SCHEMA, maxOutputTokens: 32000, ...(THINKING[model] ? {thinkingConfig: {thinkingLevel: THINKING[model]}} : {})}});
    for (let attempt = 1; ; attempt++) {
      let r, d;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {method: "POST", headers: {"content-type": "application/json", "x-goog-api-key": key}, body, signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])])});
        d = await r.json();
      } catch (e) { throw new AccessError(e.name === "TimeoutError" ? `${model} did not answer in ${timeout / 1000} s` : `Connection problem: ${e.cause?.code ?? e.message}`); }
      if (r.ok) {
        const c = d.candidates?.[0], u = d.usageMetadata ?? {};
        if (!c) throw new Error(`Blocked: ${d.promptFeedback?.blockReason ?? "no answer"}`);
        if (c.finishReason !== "STOP") throw new Error(`Stopped early: ${c.finishReason}`);
        return {answer: toJson((c.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? "").join("")), usage: {input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)}};
      }
      const text = d.error?.message ?? `HTTP ${r.status}`, details = d.error?.details ?? [];
      if (/PerDay/i.test(JSON.stringify(details))) throw new AccessError("The daily free limit is used up. Continue after it resets with: npm run test:ai -- --resume", "rate_limited");
      if (![429, 500, 503].includes(r.status) || attempt >= attempts) throw new AccessError(text, r.status === 429 ? "rate_limited" : [400, 401, 403].includes(r.status) && /key|permission/i.test(text) ? "key_problem" : "upstream_error");
      const asked = parseFloat(details.find(x => x.retryDelay)?.retryDelay), wait = Math.min(120, (asked || 15 * attempt) + 1);
      log(`      Gemini is busy or limited. Waiting ${Math.round(wait)} s...`);
      await sleep(wait * 1000);
    }
  }};
}

// Fastest first: about 6 s against 17-33 s, and it passed all 21 accuracy scenarios (25 December 2026).
// Run "npm run test:ai" again before changing this. gemini-3.8-flash and 3.7-flash gave no answer on the free tier.
export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"];
export const CLAUDE_MODEL = "claude-sonnet-5-6";
// For the server: someone is waiting, so give up on a busy model quickly and try the next.
export function providersFromEnv(env) {
  const list = [], c = realKey(env.ANTHROPIC_API_KEY), g = realKey(env.GEMINI_API_KEY);
  if (c) list.push(claude({model: env.EVAL_MODEL || CLAUDE_MODEL, client: new Anthropic({apiKey: c, maxRetries: 1, timeout: 90000})}));
  if (g) for (const model of env.GEMINI_MODEL ? [env.GEMINI_MODEL] : GEMINI_MODELS) list.push(gemini({model, key: g, attempts: 1, timeout: 30000}));
  return list;
}

// Runs every scenario on ONE provider. If its access fails, starts again on the next one,
// so a result never mixes two AIs. Partial results are kept only when no provider is left.
export async function runAll({providers, list, request, score, log = console.log, done = () => []}) {
  let last = {results: [], usage: {input: 0, output: 0}, error: new AccessError("No API key found")};
  for (const [i, p] of providers.entries()) {
    const results = [...done(p)], usage = {input: 0, output: 0}, queue = list.filter(s => !results.some(r => r.id === s.id));
    let error = null;
    log(`\nUsing ${p.name} (${p.model})`);
    await Promise.all(Array.from({length: p.parallel}, async () => {
      for (let s; !error && (s = queue.shift());) {
        let answer = null, r;
        try { const a = await p.ask(request(s)); answer = a.answer; usage.input += a.usage.input; usage.output += a.usage.output; r = score(s, answer); }
        catch (e) {
          if (e instanceof AccessError) { error ??= e; return; }
          r = {critical: [e.message], minor: []};
        }
        results.push({id: s.id, lang: s.lang, why: s.why, ...r, answer});
        log(`${r.critical.length ? "FAIL" : "pass"}  ${s.id} (${s.lang})`);
        r.critical.forEach(x => log(`      CRITICAL ${x}`));
        r.minor.forEach(x => log(`      minor    ${x}`));
      }
    }));
    last = {provider: p, results, usage, error};
    if (!error) return last;
    log(`\n${p.name} is not working: ${error.message}`);
    if (providers[i + 1]) log(`Starting again with ${providers[i + 1].name}.`);
  }
  return last;
}
