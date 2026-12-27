// Runs the page on this computer with the API key from .env:  npm start
import http from "node:http";
import {fileURLToPath} from "node:url";
import {createHandler} from "./handler.js";
import {providersFromEnv} from "./providers.js";

export const createServer = options => http.createServer(createHandler(options));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const providers = providersFromEnv(process.env), port = Number(process.env.PORT) || 3000;
  const server = createServer({providers});
  server.on("error", e => { console.error(e.code === "EADDRINUSE" ? `Port ${port} is already in use. Is the app already running? To use another port, add PORT=3001 to .env.` : e.message); process.exitCode = 1; });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Open http://localhost:${port}`);
    console.log(providers.length ? `AI: ${providers.map(p => `${p.name} (${p.model})`).join(", then ")}` : "No API key found. Add ANTHROPIC_API_KEY or GEMINI_API_KEY to .env, then start again.");
    console.log("Press Ctrl+C to stop.");
  });
}
