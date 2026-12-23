# India outbreak feed: IDSP weekly reports as data

**Live page:** <https://siddhantdamre.github.io/HealthCare/> · **Data:** [outbreaks.csv](docs/data/outbreaks.csv) · [outbreaks.json](docs/data/outbreaks.json) · [findings](docs/data/insights.json)

India's Integrated Disease Surveillance Programme (IDSP, run by NCDC) publishes the outbreaks that
districts report each week. It publishes them only as PDF tables. Anyone who wants to answer "how many
measles outbreaks were there in Bihar this year?" has to read those PDFs by hand. This repository
reads them automatically: **3,397 outbreaks from 80 weekly reports**
(2025 week 14 to 2026 week 41), each with district, disease, cases, deaths, dates, status, the
narrative, and **the lab result read from the narrative**. New reports are added by running
`npm run fetch` and rebuilding; a rebuild is published only if the parse passes its checks. A daily GitHub job
also tries, but on its first run the ministry's site refused GitHub's servers (HTTP 403), so do not count on it.

## What the data shows

| Finding | Value |
|---|---|
| Median wait from the end of a reporting week to its public PDF | **52 days** (range 30 to 232) |
| Median wait from outbreak start to public report | **59 days** (90th percentile 183) |
| Longest stretch with no new report | **202 days**, 2026-05-19 to 2026-12-07 |
| Weeks uploaded in one batch | 3 weeks (2025-w48 to 2025-w50) on 2026-01-21; 25 weeks (2026-w16 to 2026-w40) on 2026-12-07 |
| District onset to state reporting (median, 90th pct) | 1 and 3 days; 2% take over a week |
| Outbreaks naming a lab-confirmed pathogen | 1,582 (47%) |
| Tested, but every named pathogen negative | 366 (11%) |
| No lab result stated | 1,449 (43%) |
| Syndromic labels ("fever", "acute diarrhoeal disease") that the narrative resolves to a pathogen | 124 of 1662 (7.5%) |
| Disease label contradicted by the outbreak's own lab result | 28 (e.g. KL/PLK/2025/16/680 is labelled Hepatitis A; its narrative says the samples were negative for Hepatitis A) |

The local reporting is fast; the publication is slow. Districts report a median 1 day
after onset, but the public PDF appears 52 days after the week ends, and the 2026
reports for weeks 16 to 40 appeared together after a 202-day gap. The
publication date is the Unix timestamp in each PDF's file name; on the 2026 files checked it equals
the server's `Last-Modified` header.

| Outbreak type (normalised label) | Outbreaks | Cases | Deaths |
|---|---|---|---|
| Acute Diarrhoeal Disease | 658 | 25,965 | 71 |
| Food Poisoning | 518 | 25,783 | 34 |
| Chickenpox | 365 | 5,033 | 7 |
| Hepatitis A | 333 | 9,569 | 17 |
| Measles | 269 | 3,564 | 2 |
| Dengue | 254 | 9,756 | 17 |

## Who this is for

District and state surveillance officers, public-health researchers, NGOs and journalists who need
outbreak history as rows rather than PDFs. Existing tools do not serve this group: commercial
epidemic-intelligence services sell to governments and multinationals and scan news, not the
IDSP line list; the official PDFs have no API. A free, daily, checked feed is the low-end entry
point (Christensen's *Innovator's Dilemma*: start where incumbents see no market, with something
simpler and cheaper that is good enough).

## How it works

| Step | File | What it does |
|---|---|---|
| Fetch | `surveil/fetch-idsp.mjs` | Reads the IDSP index page, downloads new weekly PDFs, checks each is a PDF, records SHA-256 and URL in a manifest. |
| Parse | `surveil/idsp.mjs` | Rebuilds the table from text positions (pdf.js) and the drawn cell borders. It handles header layouts that change between weeks, IDs and dates wrapped over two lines, the "reported late" table (no reporting-date column), and pages holding two tables. |
| Repair | `surveil/build-feed.mjs` | Fixes typos in the source IDs ("0R" for OR, a 3-digit year, a missing week) and keeps the original in `id_source`. Normalises state names by ID code. |
| Check | `surveil/build-feed.mjs` | **Completeness gate:** every outbreak ID found in the PDF text must appear as a row; under 99% fails the run. The feed is never replaced by a smaller one. |
| Read lab results | `surveil/lab.mjs` | Splits narratives into clauses and assigns each pathogen a result. It ignores water and food samples, handles "no Salmonella, Shigella or Vibrio detected", and carries a result stated later in the sentence. |
| Normalise | `surveil/diseases.mjs` | Maps 118 label spellings ("Feverwith Rash", "Chikeckenpox", "ADD") to 44 canonical names. Keeps "Suspected" as a flag. |
| Publish | `.github/workflows/feed.yml` | Daily attempt: fetch, parse, check, test, and commit `docs/data` if anything changed. If the site refuses GitHub's servers, it says so and changes nothing. |

## Accuracy

- **Parse completeness:** 3,337 of 3,338 IDs in the PDF text are recovered (one, AS/DIB/2025/34/1539, is not). Some rows have no ID text because of source typos, which is why there are more rows than IDs.
- **Field audit:** 30 random rows were compared with an independent text extraction (pypdf). The first audit found 28 of 30 rows correct. The two errors (a misaligned status column in the late table, and a column header placed off its column) were fixed by reading column boundaries from the drawn cell borders. A second audit of 30 new random rows found 30 of 30 correct. Six rows still merge two outbreaks where the source draws no border between them; they carry `qa: "two outbreaks merged in source layout"` in the data.
- **Lab results:** 40 narratives held out before the rules were final (seeded random draw, [eval/idsp](eval/idsp/)), scored once.

| Method | Confirmed: precision / recall (wrong) | Negative: precision / recall |
|---|---|---|
| Any pathogen keyword counts as confirmed | 0.61 / 1.00 (13) | - / 0.00 |
| Trust the IDSP disease column | 0.90 / 0.95 (2) | - / 0.00 |
| Clause rules (this repo) | **1.00 / 1.00 (0)** | **1.00 / 1.00** |

40 narratives labelled by the author of the rules: read this as a smoke test, not a benchmark.

## Quickstart (Node 20+)

```bash
npm ci
npm test            # 15 tests; runs without the PDFs
npm run fetch       # download this year's and last year's reports (~85 MB) into data/idsp
npm run feed        # parse, check, write docs/data
npm run score:lab   # held-out lab-result scores
npm run demo        # open http://localhost:8080
```

## Limits

- Covers the reports IDSP posts as PDFs on its own server (2025 week 14 to 2026 week 41 so far). Older weeks link to Google Drive and are skipped.
- Counts are what states report to IDSP; unreported outbreaks are invisible here, as they are in the source.
- The disease column is the reporting district's label. Normalisation merges spellings but does not re-diagnose.
- This is an independent re-publication, not an official NCDC product. Check the source PDF (linked by week) before acting on a row.

---

## Earlier work in this repo: disease-by-pincode extraction

The original prototype (still in `surveil/extract.mjs`, demo at [extractor.html](extractor.html)) counts
cases per pincode in free-text clinical reports and handles negation ("dengue ruled out").

**Headline.** A surveillance map counts disease cases per pincode from free-text reports. Counting
every dictionary match (what the notebook's disease mapping does) puts **12 false cases** on the
map across 16 held-out reports: "dengue NS1 negative", "denies cough", "H/o asthma". Reading the
context around each mention brings that to **1**, for one missed case. Held-out case-count
precision 0.63 -> 0.95, recall 1.00 -> 0.95, status accuracy 0.94.

The held-out reports were written and labelled before the extractor existed
([commit ec5cbfa](eval/README.md)). Small, fictional and same-author: read the numbers as a smoke test.

## Quickstart (Node 20+, no dependencies, no keys)

```bash
npm test          # includes the 7 extractor tests
npm run score     # dev + held-out scores, dictionary-only vs with context
npm run demo      # then open http://localhost:8080 : paste a report, see what counts
```

`extractor.html` is GitHub Pages ready (the extractor runs in the browser; nothing is sent anywhere).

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
