// Added to the page by server/index.js. Gives the page the same "sample" function that claude.ai
// provides, but sends the request to this computer's server, which holds the API key.
{
  // Longest side in pixels and JPEG quality. Starts sharp, and goes smaller only if the server's limit needs it.
  const STEPS = [[2000, .9], [1800, .8], [1600, .7], [1400, .6]];
  let maxBody = 4.2e6, password = "";
  try { password = sessionStorage.getItem("password") ?? ""; } catch {}
  const toBase64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
  async function shrink(blob, [MAX, quality]) {
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch { throw {code: "image_rejected"}; }
    const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    return toBase64(await new Promise(r => c.toBlob(r, "image/jpeg", quality)));
  }
  const sample = async () => { throw {code: "capability_removed"}; };
  sample.limits = async () => ({images: {maxCount: 8}});
  sample.json = async (prompt, {images = [], signal} = {}) => {
    let body;
    for (const step of STEPS) {
      body = JSON.stringify({prompt, images: await Promise.all([...images].map(i => shrink(i, step)))});
      if (new Blob([body]).size <= maxBody) break;
      body = null;
    }
    if (!body) throw {code: "too_large"};
    const field = document.getElementById("password");
    if (field) password = field.value;
    let r, d;
    try { r = await fetch("/api/explain", {method: "POST", headers: {"content-type": "application/json", ...(password ? {"x-app-password": encodeURIComponent(password)} : {})}, body, signal}); d = await r.json(); }
    catch { throw {code: signal?.aborted ? "cancelled" : "server_down"}; }
    if (!r.ok) throw {code: d.code};
    try { if (field) sessionStorage.setItem("password", password); } catch {}
    showNote(d.ai);
    return d.answer;
  };
  window.claude = {use: async name => name === "sample" ? sample : null};
  // The page's own note says "Claude", which is wrong when another AI reads the report.
  function showNote(ai) {
    const n = document.getElementById("note");
    if (!n) return;
    n.textContent = !ai ? "The app is not set up yet: its API key or password is missing."
      : `Your report is sent to ${ai.name} (${ai.model}) to be read. This page does not save it.` + (ai.name === "Gemini" ? " On the free tier, Google may use what you send to improve its products, so use only made-up reports." : "");
  }
  // The online version needs a password, so strangers can't use up the API key.
  function askPassword() {
    const l = document.createElement("label"), i = document.createElement("input");
    l.htmlFor = i.id = "password"; l.textContent = "Password"; i.type = "password"; i.autocomplete = "current-password"; i.value = password;
    i.style.cssText = "width:100%;font:inherit;font-size:17px;color:var(--ink);background:var(--field);border:1.5px solid var(--ink);border-radius:6px;padding:10px 12px;min-height:46px";
    document.getElementById("go").before(l, i);
  }
  addEventListener("DOMContentLoaded", () => fetch("/api/status").then(r => r.json()).then(d => { maxBody = d.maxBody; showNote(d.ai); if (d.locked) askPassword(); }).catch(() => {}));
}
