// Fetches Transport for NSW realtime alerts, keeps those that affect Sydney CBD services,
// and writes a small alerts.json for index.html.
// Needs Node 18+ and the TFNSW_API_KEY environment variable. No other dependencies.
import { writeFile } from "node:fs/promises";

const KEY = process.env.TFNSW_API_KEY;
if (!KEY && !process.env.CBD_TEST) { console.error("TFNSW_API_KEY is not set"); process.exit(1); }

const OUT = process.argv[2] || "alerts.json";
const MODES = ["sydneytrains", "metro", "lightrail", "ferries", "buses"];
const BASE = "https://api.transport.nsw.gov.au/v2/gtfs/alerts/";
const PER_MODE_LIMIT = 15;   // the page scrolls, so allow plenty
const WINDOW_SEC = 10 * 24 * 3600; // only keep alerts active between now and the next 10 days
const RECENT_SEC = 14 * 24 * 3600;  // drop old alerts: anything that started more than 14 days ago

// ---- Sydney CBD filter -------------------------------------------------------------
// An alert is kept if its title or description mentions a CBD place. Edit these lists to tune.
const CBD_TERMS = [
  "sydney cbd", "sydney city", "city circle", "city centre", "the city", "to city", "from city", "citybound", "cbd",
  "central", "town hall", "wynyard", "circular quay", "martin place", "st james", "museum", "barangaroo", "gadigal",
  "haymarket", "chinatown", "railway square", "darling harbour", "the rocks", "convention centre", "exhibition centre",
  "harbour bridge", "cahill expressway", "cross city tunnel", "western distributor",
  "new year", "vivid", "all lines", "network wide",
];
// Extra terms that only count for one mode (e.g. Manly ferries run to Circular Quay)
const MODE_TERMS = { ferries: ["manly", "parramatta river", "f1", "f3", "f4", "f6", "f7", "f9", "f10"] };
// Phrases that look like CBD terms but are not
const NOT_CBD = ["central coast", "central west", "central north", "central tablelands", "central station road"];
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rx = (list) => new RegExp("(?:^|[^a-z0-9])(?:" + list.map(esc).join("|") + ")(?:$|[^a-z0-9])", "i");
const CBD_RX = rx(CBD_TERMS), NOT_RX = rx(NOT_CBD);
const MODE_RX = Object.fromEntries(Object.entries(MODE_TERMS).map(([m, l]) => [m, rx(l)]));
function affectsCbd(mode, title, detail) {
  const t = `${title} ${detail}`.replace(/\s+/g, " ");
  const cleaned = NOT_RX.test(t) ? t.replace(new RegExp(NOT_CBD.map(esc).join("|"), "gi"), " ") : t;
  return CBD_RX.test(cleaned) || (MODE_RX[mode] ? MODE_RX[mode].test(cleaned) : false);
}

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
    const active = periods.length === 0 || periods.some((p) => (!p.start || +p.start <= now + WINDOW_SEC) && (!p.end || +p.end >= now));
    if (!active) continue;
    const started = periods.reduce((m, p) => Math.max(m, +p.start || 0), 0);
    if (started && now - started > RECENT_SEC) continue;
    const title = text(a.header_text || a.headerText);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const p = periods.find((p) => p.end) || {};
    const fullDetail = text(a.description_text || a.descriptionText);
    if (!affectsCbd(mode, title, fullDetail)) continue;
    items.push({
      title,
      detail: fullDetail.slice(0, 220),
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
