import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aggregate, extract } from "../surveil/extract.mjs";
import { load, score } from "../surveil/score.mjs";

const status = (text, disease) => extract(text).cases.find((c) => c.disease === disease)?.status;

test("negation, history and uncertainty", () => {
  assert.equal(status("Pincode 600001. Dengue ruled out.", "Dengue Fever"), "negated");
  assert.equal(status("Pincode 600001. Patient denies fever.", "Fever"), "negated");
  assert.equal(status("Pincode 600001. History of asthma.", "Asthma"), "historical");
  assert.equal(status("Pincode 600001. Possible influenza.", "Flu"), "suspected");
  assert.equal(status("Pincode 600001. Pneumonia confirmed.", "Pneumonia"), "confirmed");
});

test("a negation does not leak across a clause boundary", () => {
  assert.equal(status("600001: no fever, but cough since Monday.", "Cough"), "confirmed");
});

test("pincodes: 6 digits, no leading zero, phone numbers ignored", () => {
  const pins = extract("Phone 9840012345, code 012345. Malaria in 600028.").cases.map((c) => c.pincode);
  assert.deepEqual(pins, ["600028"]);
});

test("address-only sentences apply to the whole report", () => {
  const pins = extract("Suspected chickenpox in 600001. Pincode: 600007").cases.map((c) => c.pincode).sort();
  assert.deepEqual(pins, ["600001", "600007"]);
});

test("aggregate counts only active cases", () => {
  assert.deepEqual(aggregate(["600001: malaria.", "600001: no malaria.", "600001: h/o malaria."]), { "600001": { Malaria: 1 } });
});

test("committed docs/results.json reproduces", () => {
  const committed = JSON.parse(readFileSync(new URL("../docs/results.json", import.meta.url)));
  for (const set of ["dev", "heldout"]) for (const ctx of [false, true]) {
    const s = score(load(set), { context: ctx });
    const c = committed[set][ctx ? "with_context" : "dictionary_only"];
    assert.equal(s.tp, c.tp); assert.equal(s.fp, c.fp); assert.equal(s.fn, c.fn);
  }
});

test("held-out floor (fails if a change makes the extractor worse)", () => {
  const s = score(load("heldout"), { context: true });
  assert.ok(s.precision >= 0.95 && s.recall >= 0.95, JSON.stringify(s));
});
