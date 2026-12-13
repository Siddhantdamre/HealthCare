// Score the extractor on eval/*.jsonl.  node surveil/score.mjs [--json]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACTIVE, extract } from "./extract.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const load = (name) => readFileSync(join(root, "eval", `${name}.jsonl`), "utf8")
  .trim().split(/\r?\n/).map((l) => JSON.parse(l));

const key = (c) => `${c.pincode}|${c.disease}`;

/** Precision/recall on ACTIVE cases (what a surveillance count would include), plus status accuracy. */
export function score(reports, opts) {
  let tp = 0, fp = 0, fn = 0, statusOk = 0, statusN = 0;
  const errors = [];
  for (const r of reports) {
    const pred = new Map(extract(r.text, opts).cases.map((c) => [key(c), c]));
    const gold = new Map(r.cases.map((c) => [key(c), c]));
    const predActive = new Set([...pred.values()].filter((c) => ACTIVE.has(c.status)).map(key));
    const goldActive = new Set([...gold.values()].filter((c) => ACTIVE.has(c.status)).map(key));
    for (const k of predActive) goldActive.has(k) ? tp++ : (fp++, errors.push({ id: r.id, kind: "false case", case: k, as: pred.get(k).status, gold: gold.get(k)?.status ?? "not mentioned" }));
    for (const k of goldActive) if (!predActive.has(k)) { fn++; errors.push({ id: r.id, kind: "missed case", case: k, as: pred.get(k)?.status ?? "not found", gold: gold.get(k).status }); }
    for (const [k, g] of gold) { statusN++; if (pred.get(k)?.status === g.status) statusOk++; }
  }
  const precision = tp / (tp + fp || 1), recall = tp / (tp + fn || 1);
  return { reports: reports.length, tp, fp, fn, precision, recall, f1: (2 * precision * recall) / (precision + recall || 1),
    status_accuracy: statusOk / statusN, errors };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = {};
  for (const set of ["dev", "heldout"]) {
    const reps = load(set);
    out[set] = { dictionary_only: score(reps, { context: false }), with_context: score(reps, { context: true }) };
  }
  if (process.argv.includes("--json")) writeFileSync(join(root, "docs", "results.json"), JSON.stringify(out, null, 1) + "\n");
  for (const [set, r] of Object.entries(out)) for (const [name, s] of Object.entries(r)) {
    console.log(`${set.padEnd(8)} ${name.padEnd(16)} precision ${s.precision.toFixed(3)}  recall ${s.recall.toFixed(3)}  F1 ${s.f1.toFixed(3)}  false cases ${s.fp}  missed ${s.fn}  status acc ${s.status_accuracy.toFixed(3)}`);
  }
  if (process.argv.includes("--errors")) for (const [set, r] of Object.entries(out)) for (const e of r.with_context.errors) console.log(set, JSON.stringify(e));
}
