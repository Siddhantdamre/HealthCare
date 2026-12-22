// Score lab-result extraction on the held-out IDSP narratives (eval/idsp/heldout.jsonl).
//   node surveil/score-lab.mjs [--json]
import fs from "node:fs";
import { lab, labNaive, PATHOGENS } from "./lab.mjs";

const rows = fs.readFileSync(new URL("../eval/idsp/heldout.jsonl", import.meta.url), "utf8").trim().split("\n").map(JSON.parse);

// Baseline 2: take the pathogen named in IDSP's own "Disease" column as confirmed
const fromColumn = (d) => ({ positive: Object.entries(PATHOGENS).filter(([, res]) => res.some((re) => re.test(d.toLowerCase()))).map(([k]) => k), negative: [] });

function score(fn, key) {
  let tp = 0, fp = 0, fn_ = 0;
  const errors = [];
  for (const r of rows) {
    const got = new Set(fn(r)[key]), want = new Set(r[key]);
    for (const x of got) want.has(x) ? tp++ : (fp++, errors.push(`${r.id}: extra ${key} ${x}`));
    for (const x of want) if (!got.has(x)) { fn_++; errors.push(`${r.id}: missed ${key} ${x}`); }
  }
  const p = tp + fp ? tp / (tp + fp) : null, rc = tp + fn_ ? tp / (tp + fn_) : null;
  return { tp, fp, fn: fn_, precision: p, recall: rc, errors };
}

const methods = {
  "keyword (any mention = confirmed)": (r) => labNaive(r.narrative),
  "IDSP disease column": (r) => fromColumn(r.disease),
  "clause rules (this repo)": (r) => lab(r.narrative),
};
const out = { n: rows.length, labels: { positive: rows.reduce((s, r) => s + r.positive.length, 0), negative: rows.reduce((s, r) => s + r.negative.length, 0) }, methods: {} };
for (const [name, fn] of Object.entries(methods)) out.methods[name] = { positive: score(fn, "positive"), negative: score(fn, "negative") };

if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
else {
  const f = (x) => (x == null ? "  -  " : x.toFixed(2));
  console.log(`held-out: ${out.n} narratives, ${out.labels.positive} confirmed and ${out.labels.negative} negative pathogen labels\n`);
  console.log("method".padEnd(36), "confirmed P/R (wrong)", "  negative P/R");
  for (const [name, m] of Object.entries(out.methods))
    console.log(name.padEnd(36), `${f(m.positive.precision)} / ${f(m.positive.recall)} (${m.positive.fp})`.padEnd(22), ` ${f(m.negative.precision)} / ${f(m.negative.recall)}`);
  const mine = out.methods["clause rules (this repo)"];
  console.log("\nerrors (clause rules):", [...mine.positive.errors, ...mine.negative.errors].join("; ") || "none");
}
