// Takes a PNG screenshot of a web page with headless Chrome/Edge through the
// Chrome DevTools Protocol. No npm packages needed (Node 22+ has WebSocket).
//   node scripts/screenshot.mjs <url> <out.png> [width] [height] [waitSeconds]
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, out, width = "1600", height = "1300", wait = "15"] = process.argv.slice(2);
if (!url || !out) { console.error("usage: node screenshot.mjs <url> <out.png> [width] [height] [waitSeconds]"); process.exit(2); }

const browser = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(existsSync);
if (!browser) { console.error("Chrome or Edge not found"); process.exit(1); }

const port = 9333;
const proc = spawn(browser, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${port}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "shot-"))}`, `--window-size=${width},${height}`,
  "--force-device-scale-factor=2", url,
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(500);
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch {}
  }
  if (!page) throw new Error("browser did not start");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: Number(width), height: Number(height), deviceScaleFactor: 2, mobile: false });
  await send("Page.reload");
  await sleep(Number(wait) * 1000);            // let the page load its data
  await send("Page.bringToFront");
  const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  if (!shot.result) throw new Error(JSON.stringify(shot.error));
  writeFileSync(out, Buffer.from(shot.result.data, "base64"));
  console.log(`Saved ${out}`);
  ws.close();
} finally {
  proc.kill();
}
