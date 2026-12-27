// Loads the real, non-DOM logic out of index.html, so tests never run against a copy.
import fs from "node:fs";
const html = fs.readFileSync(new URL("../../index.html", import.meta.url), "utf8");
// Spaces are optional, so reformatting the page does not break the tests.
const a = html.search(/const LANGS\s*=/), b = html.search(/const el\s*=/);
if (a < 0 || b < a) throw new Error("'const LANGS' or 'const el' not found in index.html");
export const app = new Function(html.slice(a, b) +
  "\nreturn{LANGS,EN,LABELS,EXAMPLE,buildPrompt,num,parseRange,judge,medOk:typeof medOk==='function'?medOk:undefined}")();
