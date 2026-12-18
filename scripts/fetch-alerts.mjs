// Fetches Transport for NSW realtime alerts and writes a small alerts.json for alerts.html.
// Needs Node 18+ and the TFNSW_API_KEY environment variable. No other dependencies.
import { writeFile } from "node:fs/promises";

const KEY = process.env.TFNSW_API_KEY;
if (!KEY) { console.error("TFNSW_API_KEY is not set"); process.exit(1); }

const OUT = process.argv[2] || "alerts.json";
const MODES = ["sydneytrains", "metro", "lightrail", "ferries", "buses"];
const BASE = "https://api.transport.nsw.gov.au/v2/gtfs/alerts/";
const PER_MODE_LIMIT = 15;   // the page scrolls, so allow plenty

const text = (t) => (t && t.translation && t.translation[0] && t.translation[0].text) || "";
// GTFS-R effects that mean the service is meaningfully disrupted
const MAJOR_EFFECTS = new Set(["NO_SERVICE", "REDUCED_SERVICE", "SIGNIFICANT_DELAYS", "DETOUR", "STOP_MOVED"]);

async function fetchMode(mode) {
  const res = await fetch(`${BASE}${mode}?format=json`, { headers: { Authorization: `apikey ${KEY}`, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${mode}: HTTP ${res.status}`);
  const feed = await res.json();
  const now = Math.floor(Date.now() / 1000);
  const seen = new Set();
  const items = [];
  for (const e of feed.entity || []) {
    const a = e.alert;
    if (!a) continue;
    const periods = a.active_period || a.activePeriod || [];
    const active = periods.length === 0 || periods.some((p) => (!p.start || +p.start <= now) && (!p.end || +p.end >= now));
    if (!active) continue;
    const title = text(a.header_text || a.headerText);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const p = periods.find((p) => p.end) || {};
    items.push({
      title,
      detail: text(a.description_text || a.descriptionText).slice(0, 220),
      start: periods[0] && periods[0].start ? +periods[0].start : null,
      end: p.end ? +p.end : null,
      major: MAJOR_EFFECTS.has(a.effect),
    });
  }
  items.sort((x, y) => (y.major ? 1 : 0) - (x.major ? 1 : 0));
  return items.slice(0, PER_MODE_LIMIT);
}

const out = { generated: new Date().toISOString(), modes: {} };
let ok = 0;
for (const m of MODES) {
  try { out.modes[m] = await fetchMode(m); ok++; }
  catch (err) { console.error(err.message); out.modes[m] = []; }
}
if (ok === 0) { console.error("All modes failed, not writing alerts.json"); process.exit(1); }
await writeFile(OUT, JSON.stringify(out, null, 1));
console.log(`Wrote ${OUT}: ` + MODES.map((m) => `${m}=${out.modes[m].length}`).join(" "));
