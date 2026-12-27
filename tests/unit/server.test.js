import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {createServer} from "../../server/index.js";
import {AccessError, providersFromEnv} from "../../server/providers.js";

const ok = (name, seen = []) => ({name, model: "m", ask: async r => { seen.push(r); return {answer: {from: name}, usage: {}}; }});
const bad = e => ({name: "Bad", model: "m", ask: async () => { throw e; }});
async function start(t, providers, options = {}) {
  const logs = [], s = createServer({providers, log: x => logs.push(x), ...options});
  await new Promise(r => s.listen(0, "127.0.0.1", r)); t.after(() => { s.closeAllConnections(); s.close(); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const post = async (body, headers = {}) => { const r = await fetch(url + "/api/explain", {method: "POST", headers: {"content-type": "application/json", ...headers}, body: typeof body === "string" ? body : JSON.stringify(body)}); return [r.status, await r.json()]; };
  return {url, post, logs, port: s.address().port};
}
test("images and prompt reach the AI, and the page is told which AI answered", async t => {
  const seen = [], {post} = await start(t, [ok("A", seen)]);
  assert.deepEqual(await post({prompt: "P", images: [Buffer.from("img").toString("base64")]}), [200, {answer: {from: "A"}, ai: {name: "A", model: "m"}}]);
  assert.equal(seen[0].prompt, "P"); assert.equal(seen[0].images[0].toString(), "img");
});
test("moves to the next AI on an access problem, but not on a bad answer", async t => {
  assert.equal((await (await start(t, [bad(new AccessError("busy")), ok("B")])).post({prompt: "P"}))[1].answer.from, "B");
  assert.deepEqual(await (await start(t, [bad(new SyntaxError("not json")), ok("B")])).post({prompt: "P"}), [502, {code: "invalid_json"}]);
  assert.deepEqual(await (await start(t, [bad(new AccessError("x", "key_problem"))])).post({prompt: "P"}), [502, {code: "key_problem"}]);
});
test("another website or a forged host cannot use the key", async t => {
  const seen = [], {post, port} = await start(t, [ok("A", seen)]);
  assert.equal((await post({prompt: "P"}, {origin: "https://evil.example"}))[0], 403);
  assert.equal((await post({prompt: "P"}, {"content-type": "text/plain"}))[0], 415);
  const status = await new Promise(r => http.get({port, host: "127.0.0.1", path: "/", headers: {host: "evil.example"}}, x => { x.resume(); r(x.statusCode); }));
  assert.equal(status, 403); assert.equal(seen.length, 0);
});
test("bad input is refused before the AI is called", async t => {
  const seen = [], {post} = await start(t, [ok("A", seen)]);
  for (const b of ["{", "null", {}, {prompt: ""}, {prompt: "x".repeat(100001)}, {prompt: "P", images: Array(9).fill("a")}, {prompt: "P", images: [1]}]) assert.equal((await post(b))[0], 400);
  assert.equal((await post({prompt: "P", images: ["a".repeat(26 * 1024 * 1024)]}))[0], 413); assert.equal(seen.length, 0);
});
test("the key, .env and other files are never served", async t => {
  const providers = providersFromEnv({GEMINI_API_KEY: "SECRET-1", ANTHROPIC_API_KEY: "SECRET-2"}), {url, logs} = await start(t, providers);
  assert.deepEqual(providers.map(p => p.name), ["Claude", "Gemini", "Gemini"]);
  for (const p of ["/", "/local-ai.js", "/api/status"]) assert.ok(!(await (await fetch(url + p)).text()).includes("SECRET"));
  for (const p of ["/.env", "/server/index.js", "/../.env", "/%2e%2e/.env"]) assert.equal((await fetch(url + p)).status, 404);
  assert.ok(!logs.join().includes("SECRET"));
});
test("no key: the page can say so", async t => {
  const {url, post} = await start(t, providersFromEnv({GEMINI_API_KEY: "your-key-here"}));
  assert.deepEqual(await (await fetch(url + "/api/status")).json(), {ai: null, locked: false, maxBody: 25 * 1024 * 1024}); assert.deepEqual(await post({prompt: "P"}), [503, {code: "key_problem"}]);
});
test("Stop in the browser also stops the AI request", async t => {
  let stopped; const gone = new Promise(r => { stopped = r; });
  const {url} = await start(t, [{name: "Slow", model: "m", ask: ({signal}) => new Promise((_, no) => signal.addEventListener("abort", () => { stopped(); no(new Error("aborted")); }))}]);
  const c = new AbortController(); setTimeout(() => c.abort(), 100);
  await assert.rejects(fetch(url + "/api/explain", {method: "POST", headers: {"content-type": "application/json"}, body: '{"prompt":"P"}', signal: c.signal})); await gone;
});
test("an AI that just failed is not tried first again", async t => {
  let tries = 0; const slow = {name: "Slow", model: "m", ask: async () => { tries++; throw new AccessError("timeout"); }};
  const {post} = await start(t, [slow, ok("B")]);
  for (let i = 0; i < 3; i++) assert.equal((await post({prompt: "P"}))[1].answer.from, "B");
  assert.equal(tries, 1);
});

test("online: nothing reaches the AI without the right password", async t => {
  const seen = [], password = "correct horse \u0928", {url, post} = await start(t, [ok("A", seen)], {online: true, password});
  assert.equal((await (await fetch(url + "/api/status")).json()).locked, true);
  assert.deepEqual(await post({prompt: "P"}), [401, {code: "wrong_password"}]);
  assert.equal((await post({prompt: "P"}, {"x-app-password": "wrong"}))[0], 401); assert.equal(seen.length, 0);
  assert.equal((await post({prompt: "P"}, {"x-app-password": encodeURIComponent(password)}))[0], 200);
  assert.equal((await post({prompt: "P"}, {"x-app-password": encodeURIComponent(password), origin: "https://evil.example"}))[0], 403);
});
test("online: a missing or short password keeps the app closed", async t => {
  for (const password of [undefined, "", "short"]) {
    const seen = [], {post} = await start(t, [ok("A", seen)], {online: true, password});
    assert.equal((await post({prompt: "P"}, {"x-app-password": password ?? ""}))[0], 503); assert.equal(seen.length, 0);
  }
});
test("report text never reaches the log", async t => {
  const {post, logs} = await start(t, [bad(new SyntaxError("Unexpected token in Sunita's report"))]);
  await post({prompt: "P"}); assert.ok(logs.length && !logs.join().includes("Sunita"));
});
