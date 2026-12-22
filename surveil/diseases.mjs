// Normalise IDSP's free-typed disease labels ("Acute Diarrheal Disease", "Acute Diarrhoeal
// Disease", "Feverwith Rash", "Chikeckenpox", "Malaria (P.vivax)") to canonical names.
// Matching is done on the label with spaces and punctuation removed, so line-wrap glue
// ("Fever ofunknownorigin") and spacing variants map to the same entry.

const TABLE = [
  // [canonical, pattern on the squashed lower-case label]; order matters: specific first
  ["Crimean-Congo Haemorrhagic Fever", /crimeancongo|cchf/],
  ["Hand, Foot and Mouth Disease", /handfoot(and)?(&)?mouth|hfmd/],
  ["Acute Encephalitis Syndrome", /acuteencephalitic|aes\b/],
  ["Japanese Encephalitis", /japaneseencephalitis|^je$/],
  ["Amoebic Encephalitis", /amoebicencephalitis|amoebicmeningo/],
  ["Chandipura Virus", /chandipura|chpv/],
  ["West Nile Fever", /westnile/],
  ["Nipah Virus", /nipah/],
  ["Zika Virus", /zika/],
  ["Mpox", /mpox|monkeypox/],
  ["Guillain-Barre Syndrome", /guillain|gbs/],
  ["Meningococcal Meningitis", /meningococcal/],
  ["Meningitis", /meningitis/],
  ["Acute Diarrhoeal Disease", /diarr?h?o?eal|^add$|diarrhoea|diarrhea/],
  ["Acute Gastroenteritis", /gastroenteritis|^age$/],
  ["Food Poisoning", /food\s*poisoning|foodpoisoning|mushroompoisoning/],
  ["Cholera", /cholera/],
  ["Shigellosis", /shigell/],
  ["Dysentery", /dysent/],
  ["Salmonellosis", /salmonellosis/],
  ["Paratyphoid", /paratyphoid/],
  ["Typhoid", /typhoid|enteric/],
  ["Hepatitis A & E", /hepatitisa(&|and)e/],
  ["Hepatitis B & C", /hepatitisb(&|and)c/],
  ["Hepatitis A", /hepatitisa|hepa$/],
  ["Hepatitis E", /hepatitise/],
  ["Hepatitis (unspecified)", /hepatitis|jaundice/],
  ["Chickenpox", /chi\w*pox|varicella/],
  ["Measles", /measles/],
  ["Rubella", /rubella/],
  ["Mumps", /mumps/],
  ["Diphtheria", /diphtheri/],
  ["Pertussis", /pertussis|whooping/],
  ["Dengue", /dengue/],
  ["Chikungunya", /chikungunya/],
  ["Malaria", /malaria|plasmodium|falciparum|vivax/],
  ["Scrub Typhus", /scrubtyphus/],
  ["Leptospirosis", /leptospir/],
  ["Leishmaniasis", /leishmania|kalaazar/],
  ["Human Rabies", /rabies/],
  ["Anthrax", /anthrax/],
  ["Haemorrhagic Fever", /ha?emorrhagicfever/],
  ["Fever with Rash", /feverwithrash/],
  ["Fever of Unknown Origin", /unknownorigin|pyrexiaofunknown|pyrexia|undifferentiated|undifferentiatedfever|undifferentiated/],
  ["Fever", /fever/],
];

const squash = (s) => s.toLowerCase().replace(/covid-19 status.*/i, "").replace(/[^a-z&]/g, "");

/** {name, also, suspected}: name is the first (primary) disease; also lists any further ones. */
export function canonical(label = "") {
  const raw = label.replace(/COVID-19 STATUS.*/i, "").trim();
  const sq = squash(raw);
  const suspected = /suspect|surpect|probable|^suspected/i.test(raw);
  // split multi-disease labels ("Dengue & Chikungunya", "Japanese Encephalitis & Dengue")
  const parts = raw.split(/\s*(?:&|\band\b|,|\+)\s*(?![^()]*\))/i).map(squash).filter(Boolean);
  const names = [];
  const pick = (s) => { for (const [name, re] of TABLE) if (re.test(s)) return name; return null; };
  // whole label first (keeps "Hepatitis A & E", "Hand, Foot and Mouth Disease" together)
  const whole = pick(sq);
  if (whole && (/hepatitisa(&|and)e|hepatitisb(&|and)c|handfoot|crimeancongo/.test(sq) || parts.length < 2)) names.push(whole);
  else for (const p of parts) { const n = pick(p); if (n && !names.includes(n)) names.push(n); }
  if (!names.length && whole) names.push(whole);
  return { name: names[0] || (raw || "Unknown"), also: names.slice(1), suspected };
}
