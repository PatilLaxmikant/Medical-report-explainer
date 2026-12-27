import test from "node:test";
import assert from "node:assert/strict";
import {AccessError, gemini, realKey, runAll} from "../../server/providers.js";

const reply = (status, body) => ({ok: status === 200, status, json: async () => body});
const answer = (text, finishReason = "STOP") => reply(200, {candidates: [{finishReason, content: {parts: [{text: "thinking {", thought: true}, {text}]}}], usageMetadata: {promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 2}});
const make = (...replies) => { const calls = [], waits = []; return {calls, waits, p: gemini({model: "m", key: "SECRET", log() {}, sleep: async ms => waits.push(ms), fetch: async (url, o) => { calls.push({url, ...o}); const r = replies.shift(); if (r instanceof Error) throw r; return r; }})}; };

test("Gemini: sends image and prompt, keeps the key out of the URL, ignores thinking text", async () => {
  const {p, calls} = make(answer('{"summary":"ok"}'));
  assert.deepEqual(await p.ask({prompt: "PROMPT", images: [Buffer.from("img")]}), {answer: {summary: "ok"}, usage: {input: 10, output: 7}});
  const parts = JSON.parse(calls[0].body).contents[0].parts;
  assert.equal(parts[0].inline_data.data, Buffer.from("img").toString("base64")); assert.ok(parts[1].text.startsWith("PROMPT"));
  assert.ok(!calls[0].url.includes("SECRET")); assert.equal(calls[0].headers["x-goog-api-key"], "SECRET");
});
test("Gemini: waits as long as asked when rate limited, then continues", async () => {
  const {p, waits} = make(reply(429, {error: {message: "slow", details: [{retryDelay: "20s"}]}}), answer('{"a":1}'));
  assert.deepEqual((await p.ask({prompt: ""})).answer, {a: 1}); assert.deepEqual(waits, [21000]);
});
test("Gemini: daily limit stops at once and explains how to continue", async () => {
  const {p, waits} = make(reply(429, {error: {message: "quota", details: [{violations: [{quotaId: "GenerateRequestsPerDayPerProject-FreeTier"}]}, {retryDelay: "20s"}]}}));
  await assert.rejects(p.ask({prompt: ""}), e => e instanceof AccessError && /--resume/.test(e.message)); assert.equal(waits.length, 0);
});
test("Gemini: bad key and lost connection are access problems; blocked or cut answers are AI failures", async () => {
  await assert.rejects(make(reply(400, {error: {message: "API key not valid"}})).p.ask({prompt: ""}), AccessError);
  await assert.rejects(make(new TypeError("fetch failed")).p.ask({prompt: ""}), AccessError);
  for (const r of [answer("{", "MAX_TOKENS"), reply(200, {promptFeedback: {blockReason: "SAFETY"}}), answer("not json")])
    await assert.rejects(make(r).p.ask({prompt: ""}), e => !(e instanceof AccessError));
});
test("placeholder and empty keys count as no key", () => {
  for (const k of [undefined, "", "  ", "your-key-here"]) assert.equal(realKey(k), null);
  assert.equal(realKey(" abc "), "abc");
});

const list = [{id: "a"}, {id: "b"}, {id: "c"}], base = {list, request: s => s, score: () => ({critical: [], minor: []}), log() {}};
const fake = (name, ask) => ({name, model: name, parallel: 1, ask: async s => { ask?.(s); return {answer: {from: name}, usage: {input: 1, output: 1}}; }});
const down = id => s => { if (s.id === id) throw new AccessError("no credit"); };
test("fallback: Claude failing part-way restarts everything on Gemini, never mixing the two", async () => {
  const r = await runAll({...base, providers: [fake("Claude", down("b")), fake("Gemini")]});
  assert.equal(r.provider.name, "Gemini"); assert.equal(r.error, null);
  assert.deepEqual(r.results.map(x => [x.id, x.answer.from]), [["a", "Gemini"], ["b", "Gemini"], ["c", "Gemini"]]);
});
test("Gemini is not used while Claude works", async () => {
  const r = await runAll({...base, providers: [fake("Claude"), fake("Gemini", () => assert.fail("used"))]}); assert.equal(r.provider.name, "Claude");
});
test("last provider stopping part-way keeps its results and reports the error", async () => {
  const r = await runAll({...base, providers: [fake("Gemini", down("c"))]}); assert.equal(r.results.length, 2); assert.ok(r.error);
});
test("resume asks only for what is missing", async () => {
  const asked = [], r = await runAll({...base, providers: [fake("Gemini", s => asked.push(s.id))], done: () => [{id: "a", critical: [], minor: []}]});
  assert.deepEqual(asked, ["b", "c"]); assert.equal(r.results.length, 3);
});
