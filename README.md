# HealthCare: disease-by-pincode extraction that knows "ruled out" from "confirmed"

**Headline.** A surveillance map counts disease cases per pincode from free-text reports. Counting
every dictionary match (what the notebook's disease mapping does) puts **12 false cases** on the
map across 16 held-out reports: "dengue NS1 negative", "denies cough", "H/o asthma". Reading the
context around each mention brings that to **1**, for one missed case. Held-out case-count
precision 0.63 -> 0.95, recall 1.00 -> 0.95, status accuracy 0.94.

The held-out reports were written and labelled before the extractor existed
([commit ec5cbfa](eval/README.md)). Small, fictional and same-author: read the numbers as a smoke test.

## Quickstart (Node 20+, no dependencies, no keys)

```bash
npm test          # 7 tests, under a second
npm run score     # dev + held-out scores, dictionary-only vs with context
npm run demo      # then open http://localhost:8080 : paste a report, see what counts
```

`index.html` is GitHub Pages ready (the extractor runs in the browser; nothing is sent anywhere).

## Why the notebooks needed this

| Notebook | What the code shows |
|---|---|
| `latesttry.ipynb` | Stops with `SyntaxError` (stored output; line `mapped_diseases =` is unfinished). Even fixed, it asks spaCy's `en_core_web_sm` for `DISEASE`/`SYMPTOM` entities, labels that model does not have, after stripping punctuation and stop words like "no", so it would extract nothing and could never see a negation. Pincodes were typed into a column by hand; the regex is commented out. |
| `Untrainedmodelclustergenerator.ipynb`, `WorkingSinglePDFAnalyzer.ipynb` | `DistilBertForSequenceClassification.from_pretrained("distilbert-base-uncased", num_labels=10)` with no training. The stored output says so: "newly initialized: ['classifier.bias', 'classifier.weight', ...]". Its "disease" labels are random, and HDBSCAN then clusters those random integers. |
| `Untitled4.ipynb` | DistilBERT on 20 Newsgroups; unrelated to healthcare. |

The notebooks are kept unchanged.

## How it works (`surveil/extract.mjs`, ~120 lines)

1. Split into sentences; find 6-digit Indian PIN codes (no leading zero, so phone numbers and codes like 012345 are ignored).
2. Find mentions from a 20-disease lexicon (the notebook's mapping plus malaria, typhoid, cholera, TB, measles, hepatitis A, diarrhoea).
3. Give each mention a status with NegEx-style triggers (Chapman et al., 2001): pre-triggers ("denies", "no evidence of", "history of", "possible") act on the next 6 words, post-triggers ("ruled out", "negative", "resolved") on the words before. Clause boundaries (`,` `;` "but" "now" ...) stop the window, so in "no fever, but cough" only fever is negated.
4. Attribute to pincodes: the sentence's own pincodes plus any from address-only sentences ("Pincode: 600007"); else the report's.
5. One case per (pincode, disease), keeping the most active status. Only confirmed + suspected are counted.

## Results (`docs/results.json`, reproduced by a test)

| Set | Method | true cases | false cases | missed | precision | recall | status acc |
|---|---|---|---|---|---|---|---|
| dev (16) | dictionary only | 21 | 8 | 0 | 0.724 | 1.000 | 0.552 |
| dev (16) | with context | 21 | 0 | 0 | 1.000 | 1.000 | 1.000 |
| held-out (16) | dictionary only | 20 | 12 | 0 | 0.625 | 1.000 | 0.516 |
| held-out (16) | with context | 19 | 1 | 1 | 0.950 | 0.950 | 0.935 |

Process note: one rule was changed after seeing dev errors (pincodes in address-only sentences
apply to the whole report). The held-out aggregate had been printed once before that change; it was
the same before and after (0.95 / 0.95).

**Remaining held-out failures (not tuned away):** "Influenza vaccine given" is counted as a flu
case (no vaccination cue); "Diabetic patient, ..., now with tuberculosis confirmed" marks the
tuberculosis as historical, because the "diabetic patient" cue is applied to the whole sentence.

## Limitations

- 32 fictional reports, 20 diseases, English only, rules written by the labeller. A real test needs
  reports labelled by someone else (e.g. clinicians) and a larger lexicon (UMLS/SNOMED).
- No de-duplication across reports: two reports about the same patient count twice.
- No geocoding: the notebook used Nominatim per pincode; that needs network access and a usage policy check, so it is left out.
- Not a medical device; for a surveillance prototype only.
