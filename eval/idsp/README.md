# Held-out labels for lab-result extraction (IDSP narratives)

`heldout.jsonl`: 40 outbreak narratives drawn at random (seeded LCG, seed 20261222) from the 2025-2026
IDSP weekly reports, excluding week 41 of 2026, which was used while building the parser.
They were labelled **before any extraction rule was written** and committed in their own commit.

Each row gives the pathogens from the fixed vocabulary below that the narrative reports as
**confirmed in human samples** (`positive`) or **tested negative in human samples** (`negative`).

- **Rules for labelling:**
  - Water-sample results don't count: E. coli in a water sample is an environmental finding, not a case.
  - Generic negatives ("negative for enteropathogens", "no bacterial growth", "sterile") are not labelled, because they name no pathogen.
  - "Tested for X" with no result stated is labelled as neither.
  - Organisms outside the vocabulary (e.g. Klebsiella) are not labelled.
- **Vocabulary:** dengue, chikungunya, malaria, measles, rubella, varicella, mumps, hepatitis a, hepatitis e, typhoid, cholera, shigella, salmonella, leptospirosis, scrub typhus, japanese encephalitis, influenza, covid-19, diphtheria, pertussis, rotavirus, norovirus, zika, nipah, rabies, anthrax, kyasanur forest disease, brucellosis, e. coli (stool), plague.
- **Limitation:** one labeller, who also writes the extractor. The set is small (40 narratives; 25 positive and 10 negative pathogen mentions), so read the scores as a smoke test, not a benchmark.
