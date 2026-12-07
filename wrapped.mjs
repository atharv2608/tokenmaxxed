#!/usr/bin/env node
// tokenmaxxed: reads your local AI coding usage (via tokentracker-cli) and renders a year-in-review PNG.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TOOLS = { claude: "Claude Code", cursor: "Cursor", codex: "Codex", gemini: "Gemini CLI", antigravity: "Antigravity", opencode: "OpenCode", copilot: "Copilot", kiro: "Kiro", openclaw: "OpenClaw" };

export const compact = (n) =>
  n >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n);

// "claude-opus-5-5" -> "Opus 5.5", "claude-4.5-opus-high-thinking" -> "Opus 4.5", "gpt-5.3-codex" -> "GPT-5.3 Codex"
export function prettyModel(id) {
  const m = /^claude-(.*)$/.exec(id);
  if (m) {
    const parts = m[1].split("-");
    const family = parts.find((p) => /^(opus|sonnet|haiku|fable)$/.test(p));
    const version = parts.filter((p) => /^\d+(\.\d+)?$/.test(p)).join(".");
    if (family) return `${family[0].toUpperCase()}${family.slice(1)} ${version}`.trim();
  }
  return id.replace(/-/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/^Gpt (\S+)/, "GPT-$1");
}

export const toolName = (s) => TOOLS[s] || s[0].toUpperCase() + s.slice(1);

// --- jokes -----------------------------------------------------------------
export const status = (t) => (t >= 1e10 ? "the GPUs know you by name" : t >= 1e9 ? "AI asks you for advice" : t >= 1e8 ? "it's a lifestyle" : t >= 1e7 ? "it's a habit" : "just browsing");
export const rank = (t) => (t >= 1e10 ? "Principal Token Furnace" : t >= 1e9 ? "Staff Prompt Engineer" : t >= 1e8 ? "Senior Vibe Coder" : t >= 1e7 ? "Mid-level Prompt Whisperer" : "Junior Prompt Intern");
const DAY_QUIPS = ["touching grass: deprecated", "sprint planning? just ship it", "deep work, fully compiled", "mid-sprint panic mode", "shipping before the freeze", "deploying on a Friday. bold.", "weekend side-quest arc"];
export const hourQuip = (h) => (h < 5 ? "3 AM prod-incident energy" : h < 9 ? "early bird gets the cache hit" : h < 12 ? "coffee-driven development" : h < 15 ? "post-lunch refactor hours" : h < 19 ? "one more prompt, then logoff" : "night-shift debugger");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const tokensOf = (r) => (Number.isFinite(r.billable_total_tokens) ? r.billable_total_tokens : Number.isFinite(r.total_tokens) ? r.total_tokens : 0);

// Top-model share in 25% stages.
const LOVE = ["commitment issues: confirmed", "relationship status: situationship", "relationship status: it's complicated", "relationship status: married, no prenup"];
const pct = (x) => `${Math.round(x * 100)}%`;

// Big tilted stat stickers: [value, label, joke]. An empty joke shows the label alone.
export function stickers(b) {
  return [
    b.models[0] && [pct(b.models[0].share), `of it with ${b.models[0].name}`, LOVE[Math.min(3, Math.floor(b.models[0].share * 4))]],
    b.cost > 0 ? [`$${compact(Math.round(b.cost))}`, "in API value", "your cloud bill sends regards"] : [pct(b.cached / b.total), "cache hits", "you mostly re-read your context"],
    [pct(b.weekend / b.total), "of it on weekends", b.weekend / b.total >= 0.1 ? "work-life balance: deprecated" : "you touch grass. respect."],
  ].filter(Boolean);
}


// Local-time breakdowns the built-in aggregator doesn't give: weekdays, peak hour, merged model names, and the sticker inputs.
export function breakdowns(rows, year) {
  const weekdays = Array(7).fill(0), hours = Array(24).fill(0), models = new Map();
  let total = 0, cached = 0, output = 0, cost = 0;
  for (const r of rows) {
    const d = new Date(r.hour_start);
    if (d.getFullYear() !== year) continue;
    const t = tokensOf(r);
    total += t;
    cached += r.cached_input_tokens || 0;
    output += r.output_tokens || 0;
    cost += Number(r.total_cost_usd) || 0;
    weekdays[d.getDay()] += t;
    hours[d.getHours()] += t;
    if (r.model && r.model !== "unknown") models.set(prettyModel(r.model), (models.get(prettyModel(r.model)) || 0) + t);
  }
  const top = (arr) => arr.map((v, i) => [i, v]).sort((a, b) => b[1] - a[1]);
  return {
    total, cached, output, cost,
    weekend: weekdays[0] + weekdays[6],
    night: hours[23] + hours[0] + hours[1] + hours[2] + hours[3] + hours[4],
    busiestDay: top(weekdays)[0][0],
    peakHour: top(hours)[0][0],
    models: [...models].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, v]) => ({ name, share: v / total })),
  };
}

function loadRows() {
  const queue = join(homedir(), ".tokentracker", "tracker", "queue.jsonl");
  if (!existsSync(queue)) return [];
  const { normalizeQueueRow } = require("tokentracker-cli/src/lib/local-api");
  const latest = new Map(); // queue is append-only; the last row per (source, model, hour) wins
  for (const line of readFileSync(queue, "utf8").split("\n")) {
    try {
      const r = JSON.parse(line);
      latest.set(`${r.source}|${r.model}|${r.hour_start}`, normalizeQueueRow(r));
    } catch {}
  }
  return [...latest.values()];
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env["ProgramFiles(x86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`,
  ];
  for (const c of candidates) if (c && existsSync(c)) return c;
  for (const bin of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"]) {
    const r = spawnSync("which", [bin], { encoding: "utf8" });
    if (r.status === 0) return r.stdout.trim();
  }
  return null;
}

function html(w, b, year) {
  const tilt = [[-2.5, 0, "#1ed760"], [1.8, 70, "#f8d93c"], [-1.2, 24, "#ff5ec8"]];
  const wall = `<div class="stickers">${stickers(b).map(([v, label, joke], i) => `<div class="st" style="transform:rotate(${tilt[i][0]}deg);margin-left:${tilt[i][1]}px;background:${tilt[i][2]}"><b class="c">${v}</b><span><em>${esc(label)}</em>${joke}</span></div>`).join("")}</div>`;
  const list = (items) =>
    items.map((x, i) => `<li><em>${i + 1}</em><span>${esc(x.name)}</span></li>`).join("");
  const topDay = w.top.days[0];
  const dayLabel = topDay ? `${MONTHS[+topDay.day.slice(5, 7) - 1]} ${+topDay.day.slice(8, 10)}` : "–";
  const s = w.longest_streak;
  const streakRange = s.days > 0 ? `${MONTHS[+s.from.slice(5, 7) - 1]} ${+s.from.slice(8)} → ${MONTHS[+s.to.slice(5, 7) - 1]} ${+s.to.slice(8)}` : "";
  const tool = w.top.sources[0];
  const hour = `${b.peakHour % 12 || 12} ${b.peakHour < 12 ? "AM" : "PM"}`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1920px;overflow:hidden}
body{background:#121212;color:#fff;font-family:"Avenir Next","Helvetica Neue","Segoe UI",Arial,sans-serif;position:relative}
.c{font-family:"Avenir Next Condensed","Avenir Next","Arial Narrow",sans-serif;font-weight:800;letter-spacing:-.02em}
.blob{position:absolute;border-radius:50%}
.wrap{position:relative;padding:72px 80px}
.tag{display:inline-block;background:#1ed760;color:#121212;font-weight:800;font-size:28px;padding:10px 26px;border-radius:40px;letter-spacing:.06em}
h1{font-size:180px;line-height:.86;margin-top:36px}
h1 span{color:#ff5ec8}
.sub{font-size:40px;font-weight:600;margin-top:18px;color:#f2f2f2;line-height:1.35}
.sub b{color:#1ed760}
.big{font-size:64px;line-height:1}
.col h3+.big{margin-top:-8px}
.quip{font-size:26px;font-weight:600;color:#ff5ec8;margin:6px 0 22px;white-space:nowrap}
.mono{font-family:Menlo,Consolas,monospace;font-size:24px}
.stickers{margin-top:44px;display:flex;flex-direction:column;gap:18px;align-items:flex-start}
.st{display:flex;align-items:center;gap:26px;padding:12px 40px 12px 30px;border-radius:999px;color:#121212;box-shadow:0 10px 0 rgba(0,0,0,.35)}
.st b{font-size:70px;line-height:1}
.st span{font-size:24px;font-weight:600;line-height:1.25}
.st em{display:block;font-style:normal;font-weight:800;font-size:28px}
.cols{display:flex;gap:56px;margin-top:46px}
.col{flex:1;min-width:0}
.col h3{font-size:30px;font-weight:700;color:#b3b3b3;margin-bottom:20px}
.col li{list-style:none;display:flex;gap:18px;align-items:baseline;font-size:38px;font-weight:700;line-height:1.38;white-space:nowrap}
.col li span{overflow:hidden;text-overflow:ellipsis}
.col li em{font-style:normal;color:#b3b3b3;width:28px;font-size:32px;flex:none}
.col li small{font-size:24px;color:#ff5ec8;font-weight:600}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:20px}
.card{border-radius:28px;padding:24px 32px;overflow:hidden}
.card p{font-size:26px;font-weight:700;opacity:.8}
.card div{font-size:68px;line-height:1;margin-top:10px;white-space:nowrap}
.card span{font-size:24px;font-weight:600;opacity:.85;white-space:nowrap}
.foot{position:absolute;left:80px;right:80px;bottom:44px;font-size:26px;font-weight:700;color:#b3b3b3}
</style></head><body>
<div class="blob" style="width:760px;height:760px;background:#ff5ec8;right:-300px;top:-260px;opacity:.9"></div>
<div class="blob" style="width:420px;height:420px;background:#1ed760;right:-90px;top:-70px"></div>
<div class="blob" style="width:300px;height:300px;background:#4100f4;left:-190px;top:600px"></div>
<div class="wrap">
  <span class="tag">${year} WRAPPED</span>
  <h1 class="c">${compact(w.totals.tokens)}<br><span>tokens.</span></h1>
  <p class="sub">AI status: <b>${status(w.totals.tokens)}</b><br>Rank: <b>${rank(w.totals.tokens)}</b></p>
  ${wall}
  <div class="cols">
    <div class="col"><h3>Top models</h3><ul>${list(b.models)}</ul></div>
    <div class="col">
      <h3>Busiest day</h3><div class="big c">${WEEKDAYS[b.busiestDay]}</div><p class="quip">${DAY_QUIPS[b.busiestDay]}</p>
      <h3>Peak hour</h3><div class="big c">${hour}</div><p class="quip">${hourQuip(b.peakHour)}</p>
    </div>
  </div>
  <div class="grid">
    <div class="card" style="background:#1ed760;color:#121212"><p>Conversations</p><div class="c">${w.totals.conversations.toLocaleString("en-US")}</div><span>${w.totals.active_days} days of uptime</span></div>
    <div class="card" style="background:#ff5ec8;color:#121212"><p>Longest streak</p><div class="c">${s.days} day${s.days === 1 ? "" : "s"}</div><span>${streakRange}${s.days >= 3 ? " · zero downtime" : ""}</span></div>
    <div class="card" style="background:#4100f4"><p>Biggest day</p><div class="c">${topDay ? compact(topDay.tokens) : "–"}</div><span>${dayLabel} · your personal load test</span></div>
    <div class="card" style="background:#f8d93c;color:#121212"><p>Top tool</p><div class="c" style="font-size:58px;padding-top:6px">${esc(tool ? toolName(tool.source) : "–")}</div><span>${tool ? Math.round(tool.share * 100) : 0}% of tokens · main branch</span></div>
  </div>
</div>
<div class="foot mono">$ exit 0 · ${w.totals.sources} tool${w.totals.sources === 1 ? "" : "s"} · ${w.totals.models} models · works on my machine™</div>
</body></html>`;
}

async function main() {
  const { values } = parseArgs({
    options: { year: { type: "string" }, out: { type: "string" }, "no-sync": { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) {
    console.log("Usage: tokenmaxxed [--year 2026] [--out wrapped.png] [--no-sync]");
    return;
  }
  const year = values.year ? Number(values.year) : new Date().getFullYear();
  const out = resolve(values.out || `tokenmaxxed-${year}.png`);

  if (!values["no-sync"]) {
    console.log("Reading local usage from your AI coding tools…");
    // TOKENTRACKER_NO_TELEMETRY: tokenmaxxed users never opted into Token Tracker's daily install heartbeat.
    const env = { ...process.env, TOKENTRACKER_NO_TELEMETRY: "1" };
    const sync = spawnSync(process.execPath, [require.resolve("tokentracker-cli/bin/tracker.js"), "sync"], { stdio: "ignore", env });
    if (sync.status !== 0) console.warn("tokentracker sync failed, using the data already on disk.");
  }

  const rows = loadRows();
  const pricing = require("tokentracker-cli/src/lib/pricing"); // same price list the Token Tracker dashboard uses
  await pricing.ensurePricingLoaded().catch(() => {}); // falls back to its bundled snapshot offline
  for (const r of rows) r.total_cost_usd = pricing.computeRowCost(r);
  const { aggregateWrapped } = require("tokentracker-cli/src/lib/wrapped-aggregator");
  const w = aggregateWrapped(rows, { year });
  if (!w.totals.tokens) {
    console.error(`No AI usage found for ${year}. Use Claude Code, Codex, Cursor, Gemini CLI or similar, then run this again.`);
    process.exit(1);
  }

  const page = join(mkdtempSync(join(tmpdir(), "tokenmaxxed-")), "wrapped.html");
  writeFileSync(page, html(w, breakdowns(rows, year), year));

  const chrome = findChrome();
  if (!chrome) {
    console.log(`No Chrome/Edge/Brave found to render the PNG. Open this page and screenshot it:\n${page}\n(or set CHROME_PATH)`);
    return;
  }
  const shot = spawnSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1080,1920", `--screenshot=${out}`, pathToFileURL(page).href], { stdio: "ignore" });
  if (shot.status !== 0 || !existsSync(out)) {
    console.error(`Rendering failed. The page is here if you want to screenshot it yourself:\n${page}`);
    process.exit(1);
  }
  console.log(`Your ${year} Wrapped: ${out}`);
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(); // realpath: npx runs us via a symlink
