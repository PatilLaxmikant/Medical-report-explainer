// Vercel runs this. It writes only the two public files into dist/.
import fs from "node:fs";
import {page} from "../server/handler.js";
fs.mkdirSync("dist", {recursive: true});
fs.writeFileSync("dist/index.html", page());
fs.copyFileSync("server/local-ai.js", "dist/local-ai.js");
