# Evaluation sets

Written by hand and committed **before** `surveil/` existed. d01-d07 are the seven sample
reports from `latesttry.ipynb`; the rest are new and fictional (no real patients).
`dev.jsonl` may be used to tune the extractor; `heldout.jsonl` is scored once and not tuned on.

Each case is `(pincode, disease, status)`, status one of `confirmed`, `suspected`, `negated`,
`historical`. A surveillance count should include only confirmed and suspected cases.

Labelling choices worth knowing: "likely"/"probable"/"possible"/"suspected"/"rule out" -> suspected;
"known case of", "history of", "resolved", "treatment completed", "diabetic patient" -> historical;
a report-level pincode applies to every disease in the report unless a sentence names its own.
Same author wrote the labels and the extractor, and the sets are small (32 reports, 60 labelled mentions),
so treat the numbers as a smoke test, not a benchmark.
