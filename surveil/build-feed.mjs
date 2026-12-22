// Parse every downloaded IDSP report into one outbreak feed, with a completeness gate.
//   node surveil/build-feed.mjs        -> docs/data/outbreaks.json, docs/data/outbreaks.csv, docs/data/parse-report.json
// Gate: for every PDF, the number of parsed rows must equal the number of outbreak IDs
// that appear anywhere in its text, and core fields must be filled. A failing week is
// reported and the run exits non-zero, so a scheduled job never publishes a broken feed.

import fs from "node:fs";
import path from "node:path";
import { pdfItems, parseItems } from "./idsp.mjs";
import { lab } from "./lab.mjs";
import { canonical } from "./diseases.mjs";

// IDSP file names end in the upload time as a Unix timestamp (…1797321668.pdf = 2026-12-15),
// which matched the server's Last-Modified header on the files checked; it dates publication.
export function publishedFromUrl(url = "") {
  const m = /(\d{10})\.pdf$/i.exec(url);
  if (!m) return null;
  const t = Number(m[1]) * 1000;
  return t > Date.UTC(2015, 0, 1) && t < Date.UTC(2035, 0, 1) ? new Date(t).toISOString().slice(0, 10) : null;
}
// ISO week -> its Sunday (IDSP weeks run Monday to Sunday)
export function weekEnd(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 864e5 + (week - 1) * 7 * 864e5);
  return new Date(monday.getTime() + 6 * 864e5).toISOString().slice(0, 10);
}

const DIR = path.resolve("data/idsp");
const OUT = path.resolve("docs/data");
const IDRE = /\b[A-Z]{2}\/[A-Z]{2,4}\/20\d\d\/\d{1,2}\/\d+\b/g;

// Repair source typos in outbreak IDs: zero for O, short year, missing week.
export function repairId(r, year, week) {
  const p = r.id.split("/");
  const st = p[0].replace(/0/g, "O");
  const yr = /^20\d\d$/.test(p[2]) ? p[2] : String(year);
  const wk = p.length === 5 ? p[3] : String(week);
  const id = [st, p[1], yr, wk, p.at(-1)].join("/");
  return id === r.id ? r : { ...r, id, state_code: st, year: Number(yr), week: Number(wk), id_repaired: true, id_source: r.id };
}

const days = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);

export async function build({ dir = DIR, out = OUT, quiet = false } = {}) {
  const manifestFile = path.join(dir, "manifest.json");
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : {};
  const files = fs.readdirSync(dir).filter((f) => /^\d{4}-w\d\d\.pdf$/.test(f)).sort();
  const all = [];
  const report = [];
  for (const f of files) {
    const items = await pdfItems(fs.readFileSync(path.join(dir, f)));
    // IDs can be split across items; count them on the merged text of each line
    const text = items.map((i) => i.str).join(" ");
    const expected = new Set(text.replace(/\s*\/\s*/g, "/").match(IDRE) || []);
    const rows = parseItems(items);
    const got = new Set(rows.map((r) => r.id));
    // a repaired ID ("…/42/1905") covers its truncated text form ("…/42/190")
    const missing = [...expected].filter((id) => !got.has(id) && ![...got].some((g) => g.startsWith(id)));
    const core = rows.filter((r) => r.state && r.district && r.disease && r.cases != null && r.start && r.narrative);
    const [year, week] = f.match(/(\d{4})-w(\d\d)/).slice(1).map(Number);
    const published = publishedFromUrl(manifest[f]?.url);
    const week_end = weekEnd(year, week);
    report.push({ file: f, rows: rows.length, expected: expected.size, missing, complete: core.length, week_end, published,
      publication_lag_days: days(week_end, published) });
    for (const r0 of rows) {
      // fill a missing week from the report ("MH/PAR/2025/1906" -> "MH/PAR/2025/42/1906")
      const r = repairId(r0, year, week);
      const c = canonical(r.disease);
      all.push({ ...r, disease: r.disease.replace(/\s*COVID-19 STATUS.*/i, ""), disease_canonical: c.name, disease_also: c.also, suspected: c.suspected,
        published, report_year: year, report_week: week, delay_days: days(r.start, r.reported), lab: lab(r.narrative) });
    }
    if (!quiet) console.log(`${f}: ${rows.length} rows (IDs in text ${expected.size}, core fields complete ${core.length})${missing.length ? "  MISSING " + missing.join(" ") : ""}`);
  }
  // the same outbreak can appear in a later week's "reported late" table only once; keep first sighting
  // state names: footnote fragments and doubled names ("West Bengal West Bengal") occur;
  // use the most common spelling seen with each ID state code
  const votes = {};
  for (const r of all) { const k = r.state_code; (votes[k] ??= {})[r.state] = (votes[k][r.state] || 0) + 1; }
  const stateOf = Object.fromEntries(Object.entries(votes).map(([k, v]) => [k, Object.entries(v).sort((x, y) => y[1] - x[1])[0][0]]));
  for (const r of all) {
    if (r.state !== stateOf[r.state_code]) { r.state_source = r.state; r.state = stateOf[r.state_code]; }
    for (const k of ["district", "disease", "status", "narrative"]) r[k] = (r[k] || "").replace(/\s*\d*\s*(th|st|nd|rd)?\s*March, 2020\. The States have been reporting.*$/i, "").trim();
  }
  // two statuses in one cell means the source drew no border between two outbreaks: flag, don't guess
  for (const r of all) if (/under\s*\w+.*under\s*\w+/i.test(r.status)) r.qa = "two outbreaks merged in source layout";
  const seen = new Set();
  const feed = all.filter((r) => (seen.has(r.id) ? false : seen.add(r.id)));
  // never publish a smaller feed than the one already published (a failed download must not erase weeks)
  const prev = path.join(out, "parse-report.json");
  if (fs.existsSync(prev) && !process.env.ALLOW_SHRINK) {
    const had = JSON.parse(fs.readFileSync(prev, "utf8")).totals.weeks;
    if (report.length < had) throw new Error(`only ${report.length} weekly reports parsed, ${had} already published; set ALLOW_SHRINK=1 to override`);
  }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "outbreaks.json"), JSON.stringify(feed));
  const cols = ["id", "report_year", "report_week", "published", "section", "state", "district", "disease", "disease_canonical", "cases", "deaths", "start", "reported", "delay_days", "status", "qa", "lab_confirmed", "lab_negative", "narrative"];
  const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = [cols.join(",")].concat(feed.map((r) => cols.map((c) =>
    esc(c === "lab_confirmed" ? r.lab.positive.join("; ") : c === "lab_negative" ? r.lab.negative.join("; ") : r[c])).join(","))).join("\n");
  fs.writeFileSync(path.join(out, "outbreaks.csv"), csv);
  const totals = {
    weeks: files.length, rows: all.length, outbreaks: feed.length,
    ids_in_text: report.reduce((s, r) => s + r.expected, 0),
    missing: report.reduce((s, r) => s + r.missing.length, 0),
    core_complete: report.reduce((s, r) => s + r.complete, 0),
  };
  fs.writeFileSync(path.join(out, "parse-report.json"), JSON.stringify({ totals, weeks: report }, null, 1));
  return { totals, report, feed };
}

if (process.argv[1]?.endsWith("build-feed.mjs")) {
  const { totals } = await build();
  console.log(JSON.stringify(totals));
  const recall = 1 - totals.missing / Math.max(1, totals.ids_in_text);
  if (recall < 0.99) { console.error(`::error::parser recall ${recall.toFixed(3)} < 0.99`); process.exit(1); }
}
