// Serves only index.html, on this machine only.
import http from "node:http";
import fs from "node:fs";
const page = new URL("../../index.html", import.meta.url);
http.createServer((q, r) => {
  if (q.url !== "/") return r.writeHead(404).end();
  r.writeHead(200, {"content-type": "text/html; charset=utf-8"}).end(fs.readFileSync(page));
}).listen(8766, "127.0.0.1");
