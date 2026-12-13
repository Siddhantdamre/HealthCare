// Disease-by-pincode extraction from free-text reports, with context (negation,
// history, uncertainty). No dependencies; runs in Node and in the browser.
//
// Context rules follow the NegEx idea (Chapman et al., 2001): a trigger phrase
// changes the status of disease mentions inside a short window after it (or,
// for post-triggers like "ruled out" / "negative" / "resolved", before it), and
// the window stops at a clause boundary ("but", ";", "now", ...).

export const LEXICON = {
  // canonical name: surface forms (lower case). The first block is the notebook's mapping.
  "Heart Attack": ["myocardial infarction", "heart attack"],
  "Flu": ["influenza-like illness", "influenza a", "influenza b", "influenza", "flu"],
  "Gastroenteritis": ["gastroenteritis"],
  "Pneumonia": ["pneumonia"],
  "Asthma": ["asthma"],
  "Conjunctivitis": ["conjunctivitis"],
  "Chickenpox": ["chickenpox", "chicken pox", "varicella"],
  "Dengue Fever": ["dengue fever", "dengue ns1", "dengue"],
  "Hypertension": ["hypertension"],
  "Diabetes": ["diabetes", "diabetic"],
  "Fever": ["viral fever", "high fever", "fever"],
  "Cough": ["cough"],
  "Sore Throat": ["sore throat"],
  // added for the new reports
  "Malaria": ["malaria"],
  "Typhoid": ["typhoid"],
  "Cholera": ["cholera"],
  "Tuberculosis": ["tuberculosis"],
  "Measles": ["measles"],
  "Hepatitis A": ["hepatitis a"],
  "Diarrhoea": ["diarrhoea", "diarrhea"],
};

// [phrase, status, direction]; "pre" acts on what follows, "post" on what precedes
export const TRIGGERS = [
  ["no evidence of", "negated", "pre"], ["negative for", "negated", "pre"], ["denies", "negated", "pre"],
  ["without", "negated", "pre"], ["no", "negated", "pre"], ["ruled out", "negated", "post"],
  ["negative", "negated", "post"], ["not detected", "negated", "post"],
  ["rule out", "suspected", "pre"], ["suspected", "suspected", "pre"], ["suspected", "suspected", "post"],
  ["possible", "suspected", "pre"], ["probable", "suspected", "pre"], ["likely", "suspected", "pre"],
  ["history of", "historical", "pre"], ["h/o", "historical", "pre"], ["known case of", "historical", "pre"],
  ["resolved", "historical", "post"], ["treatment completed", "historical", "post"],
  ["in 20\\d\\d", "historical", "post"], ["since 20\\d\\d", "historical", "post"],
  ["diabetic patient", "historical", "self"],
];
const TERMINATORS = /\b(but|however|now|today|presents|admitted|although|which|tested positive|confirmed)\b|[;:,.]/g;
const WINDOW = 6; // words

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MENTION = new RegExp(
  "\\b(" + Object.values(LEXICON).flat().sort((a, b) => b.length - a.length).map(esc).join("|") + ")\\b", "gi");
const CANON = Object.fromEntries(Object.entries(LEXICON).flatMap(([k, vs]) => vs.map((v) => [v, k])));
export const PINCODE = /\b[1-9]\d{5}\b/g; // Indian PIN: 6 digits, no leading 0

export function sentences(text) {
  // split on . ! ? followed by space, but not inside numbers
  return text.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/).map((s) => s.trim()).filter(Boolean);
}

const words = (s) => (s.match(/\S+/g) || []).length;

function statusOf(sentence, start, end, phrase) {
  const low = sentence.toLowerCase();
  if (TRIGGERS.some(([t, , d]) => d === "self" && new RegExp(`\\b${t}\\b`).test(low) && low.includes(phrase))) return "historical";
  let best = null; // closest trigger wins
  for (const [t, status, dir] of TRIGGERS) {
    if (dir === "self") continue;
    const re = new RegExp(`\\b${t}\\b`, "g");
    for (const m of low.matchAll(re)) {
      const between = dir === "pre" ? low.slice(m.index + m[0].length, start) : low.slice(end, m.index);
      if (dir === "pre" && m.index + m[0].length > start) continue;
      if (dir === "post" && m.index < end) continue;
      if (words(between) > WINDOW) continue;
      if (new RegExp(TERMINATORS.source).test(between)) continue;
      const dist = between.length;
      if (!best || dist < best.dist) best = { status, dist, trigger: t };
    }
  }
  return best ? best.status : "confirmed";
}

/** Extract mentions: [{disease, status, pincodes, sentence, surface}] and the case tuples. */
export function extract(text, { context = true } = {}) {
  const sents = sentences(text);
  const reportPins = [...new Set(text.match(PINCODE) || [])];
  // pincodes in sentences that name no disease (address lines like "Pincode: 600007")
  // describe the whole report; a sentence that names its own pincode also keeps those
  const addressPins = sents.filter((s) => !new RegExp(MENTION.source, "i").test(s)).flatMap((s) => s.match(PINCODE) || []);
  const mentions = [];
  for (const s of sents) {
    const ownPins = [...new Set([...(s.match(PINCODE) || []), ...addressPins])];
    for (const m of s.matchAll(MENTION)) {
      const surface = m[0].toLowerCase();
      const disease = CANON[surface];
      const status = context ? statusOf(s, m.index, m.index + m[0].length, surface) : "confirmed";
      mentions.push({ disease, status, surface: m[0], sentence: s, pincodes: ownPins.length ? ownPins : reportPins });
    }
  }
  // one case per (pincode, disease); keep the most "active" status seen
  const rank = { confirmed: 3, suspected: 2, historical: 1, negated: 0 };
  const cases = new Map();
  for (const m of mentions) for (const p of m.pincodes) {
    const k = `${p}|${m.disease}`;
    if (!cases.has(k) || rank[m.status] > rank[cases.get(k).status]) cases.set(k, { pincode: p, disease: m.disease, status: m.status });
  }
  return { mentions, cases: [...cases.values()] };
}

export const ACTIVE = new Set(["confirmed", "suspected"]);

/** Count active cases per pincode and disease across many reports. */
export function aggregate(reports, opts) {
  const counts = {};
  for (const r of reports) for (const c of extract(r, opts).cases) {
    if (!ACTIVE.has(c.status)) continue;
    (counts[c.pincode] ??= {})[c.disease] = ((counts[c.pincode] ?? {})[c.disease] ?? 0) + 1;
  }
  return counts;
}
