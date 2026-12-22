// Findings from the outbreak feed: reporting delay, lab confirmation, and records where
// IDSP's disease label and the narrative's lab results disagree.
//   node surveil/insights.mjs   -> docs/data/insights.json
import fs from "node:fs";
import { PATHOGENS } from "./lab.mjs";

const feed = JSON.parse(fs.readFileSync("docs/data/outbreaks.json", "utf8"));
const parse = JSON.parse(fs.readFileSync("docs/data/parse-report.json", "utf8"));
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const named = (d) => Object.entries(PATHOGENS).filter(([, res]) => res.some((re) => re.test(d.toLowerCase()))).map(([k]) => k);

const current = feed.filter((r) => r.section === "current");
const delays = current.map((r) => r.delay_days).filter((d) => d != null && d >= 0 && d < 365);
const late = feed.filter((r) => r.section === "late");

// lab status per outbreak
const labOf = (r) => (r.lab.positive.length ? "confirmed" : r.lab.negative.length ? "tested negative only" : "no lab result stated");
const byStatus = {};
for (const r of feed) byStatus[labOf(r)] = (byStatus[labOf(r)] || 0) + 1;

// syndromic labels ("Fever with Rash", "Acute Diarrhoeal Disease") that a lab result resolved
const syndromic = feed.filter((r) => named(r.disease).length === 0);
const resolved = syndromic.filter((r) => r.lab.positive.length);
// label says pathogen X; narrative reports X negative and nothing confirmed
const conflicts = feed.filter((r) => {
  const said = named(r.disease);
  return said.length && said.every((x) => r.lab.negative.includes(x)) && !said.some((x) => r.lab.positive.includes(x));
}).map((r) => ({ id: r.id, district: r.district, state: r.state, disease: r.disease, negative: r.lab.negative, positive: r.lab.positive }));

// publication: week end -> PDF upload, and outbreak start -> public
const lags = parse.weeks.map((w) => w.publication_lag_days).filter((d) => d != null);
const toPublic = feed.map((r) => (r.start && r.published ? Math.round((Date.parse(r.published) - Date.parse(r.start)) / 864e5) : null)).filter((d) => d != null && d >= 0 && d < 400);
const byUpload = {};
for (const w of parse.weeks) if (w.published) (byUpload[w.published] ??= []).push(w.file.slice(0, 8));
const batches = Object.entries(byUpload).filter(([, v]) => v.length >= 3).map(([date, weeks]) => ({ date, weeks: weeks.length, first: weeks[0], last: weeks.at(-1) }));
// longest stretch with no new public report
const pubs = [...new Set(parse.weeks.map((w) => w.published).filter(Boolean))].sort();
let gap = { days: 0 };
for (let i = 1; i < pubs.length; i++) { const d = (Date.parse(pubs[i]) - Date.parse(pubs[i - 1])) / 864e5; if (d > gap.days) gap = { days: d, from: pubs[i - 1], to: pubs[i] }; }

// top diseases by outbreaks and deaths (canonical names)
const agg = {};
for (const r of feed) {
  const k = r.disease_canonical;
  (agg[k] ??= { outbreaks: 0, cases: 0, deaths: 0 });
  agg[k].outbreaks++; agg[k].cases += r.cases || 0; agg[k].deaths += r.deaths || 0;
}
const top = Object.entries(agg).sort((a, b) => b[1].outbreaks - a[1].outbreaks).slice(0, 15).map(([disease, v]) => ({ disease, ...v }));

// delay by state (states with >= 20 current-week outbreaks)
const st = {};
for (const r of current) if (r.delay_days != null && r.delay_days >= 0 && r.delay_days < 365) (st[r.state] ??= []).push(r.delay_days);
const byState = Object.entries(st).filter(([, v]) => v.length >= 20).map(([state, v]) => ({ state, n: v.length, median: q(v, 0.5), p90: q(v, 0.9) })).sort((a, b) => b.median - a.median || b.p90 - a.p90);

const out = {
  outbreaks: feed.length,
  weeks: new Set(feed.map((r) => `${r.report_year}-${r.report_week}`)).size,
  span: [feed.reduce((m, r) => (r.start && r.start < m ? r.start : m), "9999"), feed.reduce((m, r) => (r.start && r.start > m ? r.start : m), "0000")],
  cases: feed.reduce((s, r) => s + (r.cases || 0), 0),
  deaths: feed.reduce((s, r) => s + (r.deaths || 0), 0),
  publication: { weeks: lags.length, median_lag_days: q(lags, 0.5), min: Math.min(...lags), max: Math.max(...lags),
    start_to_public_median_days: q(toPublic, 0.5), start_to_public_p90_days: q(toPublic, 0.9), batches, longest_silence: gap },
  delay: { n: delays.length, median: q(delays, 0.5), p75: q(delays, 0.75), p90: q(delays, 0.9), over7_pct: pct(delays.filter((d) => d > 7).length, delays.length) },
  reported_late: { n: late.length, pct: pct(late.length, feed.length) },
  lab: byStatus,
  syndromic: { n: syndromic.length, resolved_by_lab: resolved.length, pct: pct(resolved.length, syndromic.length),
    examples: resolved.slice(0, 8).map((r) => ({ id: r.id, disease: r.disease, confirmed: r.lab.positive })) },
  label_conflicts: { n: conflicts.length, items: conflicts },
  top_diseases: top,
  delay_by_state: byState,
};
fs.writeFileSync("docs/data/insights.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, label_conflicts: { n: conflicts.length, sample: conflicts.slice(0, 6) }, top_diseases: top.slice(0, 8), delay_by_state: [...byState.slice(0, 4), "...", ...byState.slice(-3)] }, null, 1));
