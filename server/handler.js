// Answers the page's requests. Shared by the local server (index.js) and Vercel (../api).
// The key is never sent to the browser, and reports are never written to the log.
import fs from "node:fs";
import {createHash, timingSafeEqual} from "node:crypto";
import {AccessError} from "./providers.js";

const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");
export const page = () => read("../index.html").replace("<head>", '<head><meta name="robots" content="noindex"><script src="/local-ai.js"></script>');
const TOO_LARGE = Symbol("too large");
async function readBody(req, max) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size <= max) chunks.push(c); }
  if (size > max) return TOO_LARGE;
  try { return JSON.parse(Buffer.concat(chunks)); } catch { return undefined; }
}

// online: running on Vercel. Then a password is required and only the site's own page may call it.
export function createHandler({providers, log = console.log, online = false, password = null, maxBody = online ? 4.2e6 : 25 * 1024 * 1024}) {
  const locked = online, ready = !online || (password?.length ?? 0) >= 12;
  const digest = x => createHash("sha256").update(String(x)).digest();
  const allowed = req => !locked || timingSafeEqual(digest(req.headers["x-app-password"] ?? ""), digest(encodeURIComponent(password)));
  let busy = 0;
  // An AI that just failed is tried last for 5 minutes, so nobody waits for it again.
  const failedAt = new Map(), resting = p => Date.now() - (failedAt.get(p) ?? -Infinity) < 300000;
  return async (req, res) => {
    const send = (status, body, type = "application/json") => {
      if (res.destroyed) return;
      res.writeHead(status, {"content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer"});
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    try {
      // Only the app's own page may use the key, not another website open in the browser.
      const host = req.headers.host ?? "", origin = req.headers.origin;
      if ((!online && !/^(localhost|127\.0\.0\.1):\d+$/.test(host)) || (origin && origin !== `${online ? "https" : "http"}://${host}`)) return send(403, {code: "forbidden"});
      const path = req.url.split("?")[0];
      if (req.method === "GET" && path === "/") return send(200, page(), "text/html");
      if (req.method === "GET" && path === "/local-ai.js") return send(200, read("local-ai.js"), "text/javascript");
      if (req.method === "GET" && path === "/api/status") return send(200, {ai: ready && providers[0] ? {name: providers[0].name, model: providers[0].model} : null, locked, maxBody});
      if (req.method !== "POST" || path !== "/api/explain") return send(404, {code: "not_found"});
      if (!/^application\/json/.test(req.headers["content-type"] ?? "")) return send(415, {code: "invalid_request"});
      if (!ready || !providers.length) return send(503, {code: "key_problem"});
      if (!allowed(req)) {
        await new Promise(r => setTimeout(r, 1000)); // slows down guessing
        return send(401, {code: "wrong_password"});
      }
      if (busy >= 2) return send(429, {code: "rate_limited"});

      busy++;
      const stop = new AbortController();
      res.on("close", () => { if (!res.writableEnded) stop.abort(); });
      try {
        const body = await readBody(req, maxBody);
        if (body === TOO_LARGE) return send(413, {code: "too_large"});
        if (body === undefined) return send(400, {code: "invalid_request"});
        const {prompt, images = []} = body ?? {};
        if (typeof prompt !== "string" || !prompt || prompt.length > 100000 || !Array.isArray(images) || images.length > 8 || !images.every(i => typeof i === "string")) return send(400, {code: "invalid_request"});

        let last;
        for (const p of [...providers.filter(p => !resting(p)), ...providers.filter(resting)]) {
          const t = Date.now(), took = () => `${((Date.now() - t) / 1000).toFixed(1)} s`;
          try {
            const {answer} = await p.ask({prompt, images: images.map(i => Buffer.from(i, "base64")), signal: stop.signal});
            log(`${p.name} (${p.model}) answered in ${took()}`);
            return send(200, {answer, ai: {name: p.name, model: p.model}});
          } catch (e) {
            if (stop.signal.aborted) return log("Stopped by the visitor");
            last = e;
            log(`${p.name} (${p.model}) failed after ${took()}: ${e instanceof AccessError ? e.message : "unusable answer"}`); // never log report text
            if (e instanceof AccessError) failedAt.set(p, Date.now());
            else break; // the AI answered, but badly: do not hide that
          }
        }
        return send(502, {code: last instanceof AccessError ? last.code : /^Blocked/.test(last.message) ? "refused" : "invalid_json"});
      } finally { busy--; }
    } catch (e) { log(`Server error: ${e.name}`); send(500, {code: "upstream_error"}); }
  };
}
