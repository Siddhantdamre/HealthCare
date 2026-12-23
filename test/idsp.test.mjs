// Tests for the IDSP outbreak feed. They use small synthetic inputs, so they run without the PDFs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseItems, parseDate } from "../surveil/idsp.mjs";
import { lab, labNaive, clauses } from "../surveil/lab.mjs";
import { canonical } from "../surveil/diseases.mjs";
import { listReports } from "../surveil/fetch-idsp.mjs";
import { repairId, publishedFromUrl, weekEnd } from "../surveil/build-feed.mjs";

// a two-row table on one page, laid out like the real reports (x = column, y = baseline)
function page() {
  const t = (x, y, str, w = 30) => ({ page: 1, x, y, w, str });
  const items = [
    t(51, 518, "Unique ID."), t(142, 523, "Name of State"), t(234, 512, "District"), t(304, 523, "Disease"),
    t(368, 512, "Cases"), t(411, 512, "Deaths"), t(455, 523, "Date of Start"), t(524, 512, "Reporting"),
    t(595, 523, "Current"), t(654, 518, "Comments"),
    // row 1: disease name wrapped mid-word, narrative over two lines
    t(18, 480, "AS/KOK/2026/41/1666", 100), t(158, 480, "Assam"), t(230, 480, "Kokrajhar"),
    t(308, 480, "Acute"), t(296, 467, "Gastroente"), t(304, 454, "ritis"),
    t(372, 480, "4"), t(425, 480, "1"), t(455, 480, "9/10/2026"), t(518, 480, "11/10/2026"),
    t(597, 480, "Under"), t(583, 467, "Surveillance"),
    t(654, 480, "Cases of loose stools were reported."), t(654, 467, "Rectal swabs were negative for Vibrio cholerae."),
    // row 2: ID wrapped over two lines
    t(18, 380, "BR/BEG/2026/41/", 80), t(60, 368, "1667", 20), t(158, 380, "Bihar"), t(230, 380, "Begusarai"),
    t(308, 380, "Measles"), t(372, 380, "8"), t(425, 380, "0"), t(455, 380, "07-10-"), t(459, 368, "2026"),
    t(518, 380, "8/10/2026"), t(597, 380, "Under"), t(583, 367, "Control"),
    t(654, 380, "5 serum samples tested positive for measles (IgM ELISA)."),
  ];
  items.lines = [
    { page: 1, y: 500, x0: 10, x1: 133 }, { page: 1, y: 400, x0: 10, x1: 133 }, { page: 1, y: 330, x0: 10, x1: 133 },
  ];
  items.heights = { 1: 595 };
  return items;
}

test("parseItems rebuilds rows from text positions and ruling lines", () => {
  const rows = parseItems(page());
  assert.equal(rows.length, 2);
  const [a, b] = rows;
  assert.equal(a.id, "AS/KOK/2026/41/1666");
  assert.equal(a.disease, "Acute Gastroenteritis"); // "Gastroente" + "ritis" glued
  assert.equal(a.cases, 4); assert.equal(a.deaths, 1);
  assert.equal(a.start, "2026-10-09"); assert.equal(a.reported, "2026-10-11");
  assert.equal(a.status, "Under Surveillance");
  assert.match(a.narrative, /negative for Vibrio cholerae\.$/);
  assert.equal(b.id, "BR/BEG/2026/41/1667"); // wrapped ID joined
  assert.equal(b.start, "2026-10-07"); // "07-10-" + "2026"
  assert.equal(b.status, "Under Control");
});

test("parseDate accepts the formats seen in reports", () => {
  assert.equal(parseDate("2/10/2026"), "2026-10-02");
  assert.equal(parseDate("17-10-2025"), "2025-10-17");
  assert.equal(parseDate("19.09.26"), "2026-09-19");
  assert.equal(parseDate("31/13/2026"), null);
});

test("lab: confirmed, negative, water and food samples, carried results", () => {
  assert.deepEqual(lab("4 stool samples were negative for Vibrio cholerae. 2 of 6 sera tested positive for Hepatitis A (IgM ELISA)."),
    { positive: ["hepatitis a"], negative: ["cholera"] });
  // water and food findings are not human results, also after a clause break or in an "Of these" sentence
  assert.deepEqual(lab("3 water samples were collected, and all 3 tested positive for coliforms and E. coli."), { positive: [], negative: [] });
  assert.deepEqual(lab("12 water samples were sent to DPHL. Of these 6 samples tested positive for E. coli."), { positive: [], negative: [] });
  assert.deepEqual(lab("7 food samples were tested, of which one tested positive for Salmonella."), { positive: [], negative: [] });
  // "no X detected"
  assert.deepEqual(lab("Rectal swabs showed normal flora, with no Salmonella, Shigella, or Vibrio-like organisms detected."),
    { positive: [], negative: ["cholera", "salmonella", "shigella"] });
  // a result stated in the next clause
  assert.deepEqual(lab("1 serum sample was tested for Dengue IgM ELISA at the District Hospital, and the result was positive."),
    { positive: ["dengue"], negative: [] });
  // mixed polarity in one sentence
  assert.deepEqual(lab("13 cases were Measles IgM positive, and all cases were negative for Rubella."),
    { positive: ["measles"], negative: ["rubella"] });
  // a test with no result decides nothing
  assert.deepEqual(lab("30 blood samples were tested for Hepatitis A by Anti-HAV IgM ELISA."), { positive: [], negative: [] });
  assert.deepEqual(labNaive("samples negative for measles").positive, ["measles"]);
  assert.ok(clauses("A, and all were negative. B").length >= 2);
});

test("lab extraction beats keyword matching on the held-out narratives", () => {
  const rows = fs.readFileSync(new URL("../eval/idsp/heldout.jsonl", import.meta.url), "utf8").trim().split("\n").map(JSON.parse);
  let tp = 0, fp = 0, fn = 0, ktp = 0, kfp = 0;
  for (const r of rows) {
    const got = new Set(lab(r.narrative).positive), want = new Set(r.positive);
    for (const x of got) want.has(x) ? tp++ : fp++;
    for (const x of want) if (!got.has(x)) fn++;
    for (const x of labNaive(r.narrative).positive) want.has(x) ? ktp++ : kfp++;
  }
  const p = tp / (tp + fp), rc = tp / (tp + fn), kp = ktp / (ktp + kfp);
  assert.ok(p >= 0.95 && rc >= 0.95, `precision ${p}, recall ${rc}`);
  assert.ok(p - kp >= 0.2, `keyword precision ${kp}`);
});

test("canonical disease names merge spelling and wrapping variants", () => {
  for (const [raw, want] of [["Acute Diarrheal Disease", "Acute Diarrhoeal Disease"], ["Fever ofunknownorigin", "Fever of Unknown Origin"],
    ["Feverwith Rash", "Fever with Rash"], ["Chikeckenpox", "Chickenpox"], ["Malaria (P.vivax)", "Malaria"], ["Hepatitis A & E", "Hepatitis A & E"],
    ["Hand, Foot, and Mouth Disease (HFMD)", "Hand, Foot and Mouth Disease"], ["Measles COVID-19 STATUS", "Measles"]]) {
    assert.equal(canonical(raw).name, want, raw);
  }
  assert.deepEqual(canonical("Dengue & Chikungunya"), { name: "Dengue", also: ["Chikungunya"], suspected: false });
  assert.equal(canonical("Suspected Food Poisoning").suspected, true);
});

test("ID repair, publication date and week end", () => {
  assert.equal(repairId({ id: "0R/BHA/2025/26/1164" }, 2025, 26).id, "OR/BHA/2025/26/1164");
  assert.equal(repairId({ id: "WB/ALI/205/40/1845" }, 2025, 40).id, "WB/ALI/2025/40/1845");
  assert.equal(repairId({ id: "MH/PAR/2025/1906" }, 2025, 42).id, "MH/PAR/2025/42/1906");
  assert.equal(publishedFromUrl("https://idsp.mohfw.gov.in/WriteReadData/l892s/5773512371797321668.pdf"), "2026-12-15");
  assert.equal(weekEnd(2026, 41), "2026-10-11"); // report header: 5th to 11th October 2026
  assert.equal(weekEnd(2025, 1), "2025-01-05");
});

test("listReports reads the index page's year rows", () => {
  const html = `<td><strong>2026</strong></td><td><a title="1st week of 2026" href="https://idsp.mohfw.gov.in/WriteReadData/l892s/32425736611771394393.pdf">1st</a>&nbsp;<a href="https://idsp.mohfw.gov.in/WriteReadData/l892s/97194154481779188517.pdf" target="_blank">15th&nbsp;</a></td>
    <td><strong>2016</strong></td><td><a href="https://drive.google.com/file/d/x/view">1st</a></td>`;
  assert.deepEqual(listReports(html).map((r) => [r.year, r.week]), [[2026, 1], [2026, 15]]);
});

test("published feed passes its own completeness gate", () => {
  const rep = JSON.parse(fs.readFileSync(new URL("../docs/data/parse-report.json", import.meta.url), "utf8"));
  const recall = 1 - rep.totals.missing / rep.totals.ids_in_text;
  assert.ok(recall >= 0.99, `ID recall ${recall}`);
  assert.ok(rep.totals.core_complete / rep.totals.rows >= 0.97);
});

test("a refusal by the site is reported in CI and leaves the feed alone; other errors still fail", async () => {
  const { spawnSync } = await import("node:child_process");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "idsp-")), out = path.join(dir, "out");
  const script = path.resolve("surveil/fetch-idsp.mjs");
  const run = (status, ci) => {
    fs.writeFileSync(out, "");
    const stub = path.join(dir, "stub.mjs");
    fs.writeFileSync(stub, `globalThis.fetch = async () => new Response("", { status: ${status} }); globalThis.setTimeout = (f) => queueMicrotask(f);`);
    const env = { ...process.env, GITHUB_OUTPUT: ci ? out : "" };
    const r = spawnSync(process.execPath, ["--import", "file:///" + stub.replace(/\\/g, "/").replace(/^\//, ""), script], { cwd: dir, env, encoding: "utf8" });
    return [r.status, fs.readFileSync(out, "utf8")];
  };
  assert.deepEqual(run(403, true), [0, "refused=1\n"]);
  assert.deepEqual(run(403, false), [1, ""]);
  assert.deepEqual(run(500, true), [1, ""]);
});
