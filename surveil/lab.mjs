// Lab results from an IDSP outbreak narrative: which pathogens were confirmed in human
// samples, and which were tested and found negative. Rules work clause by clause:
// a clause that names a pathogen and says "positive", "isolated", "detected", ... confirms it;
// one that says "negative", "not detected", "no growth" rules it out; water-sample clauses
// are environmental findings and are ignored. A clause that only says "tested for X" decides nothing.

export const PATHOGENS = {
  "dengue": [/\bdengue\b/],
  "chikungunya": [/\bchikungunya\b/, /\bchik\b/],
  "malaria": [/\bmalaria\b/, /\bplasmodium\b/, /\bp\.\s*(vivax|falciparum)\b/, /\b(vivax|falciparum)\b/],
  "measles": [/\bmeasles\b/],
  "rubella": [/\brubella\b/],
  "varicella": [/\bvaricella\b/, /\bv\.\s*zoster\b/, /\bvzv\b/, /\bchicken\s*pox\b/],
  "mumps": [/\bmumps\b/],
  "hepatitis a": [/\bhepatitis[\s-]*a\b/, /\bhav\b/, /\bhep[\s-]*a\b/, /\bhepatitis\s*a\s*(&|and|,)\s*e\b/],
  "hepatitis e": [/\bhepatitis[\s-]*e\b/, /\bhev\b/, /\bhep[\s-]*e\b/, /\bhepatitis\s*a\s*(&|and|,)\s*e\b/],
  "typhoid": [/\btyphoid\b/, /\bs\.\s*typhi\b/, /\bsalmonella\s+typhi\b/, /\bserovar\s+typhi\b/, /\bwidal\b/, /\btyphidot\b/],
  "cholera": [/\bcholerae?\b/, /\bvibrio\b/],
  "shigella": [/\bshigell/],
  "salmonella": [/\bsalmonella\b(?!\s+typhi)/],
  "leptospirosis": [/\bleptospir/],
  "scrub typhus": [/\bscrub\b/, /\borientia\b/, /\btsutsugamushi\b/],
  "japanese encephalitis": [/\bjapanese\s+encephalitis\b/, /\bje\b/],
  "influenza": [/\binfluenza\b/, /\bh1n1\b/, /\bh3n2\b/, /\binfluenza\s*[ab]\b/],
  "covid-19": [/\bcovid/, /\bsars-?cov-?2\b/],
  "diphtheria": [/\bdiphtheri/, /\bc\.\s*diphtheriae\b/],
  "pertussis": [/\bpertussis\b/, /\bbordetella\b/],
  "rotavirus": [/\brotavirus\b/],
  "norovirus": [/\bnorovirus\b/],
  "zika": [/\bzika\b/],
  "nipah": [/\bnipah\b/],
  "rabies": [/\brabies\b/],
  "anthrax": [/\banthrax\b/, /\bb\.\s*anthracis\b/],
  "kyasanur forest disease": [/\bkyasanur\b/, /\bkfd\b/],
  "brucellosis": [/\bbrucell/],
  "e. coli (stool)": [/\be\.\s*coli\b/, /\bescherichia\b/],
  "plague": [/\bplague\b/, /\byersinia\s+pestis\b/],
};

const POS = /\b(positive|isolated|detected|confirmed|grew|growth of|reactive)\b/;
const NEG = /\b(negative|not\s+detected|no\s+growth|non[\s-]?reactive|ruled\s+out|absent)\b/;
const WATER = /\b(water|drinking|potable|well|tank|pipeline|handpump|hand pump|food samples?|food items?|coliforms?|mpn)\b/;
// "no Salmonella, Shigella or Vibrio-like organisms detected": the pathogens between "no" and the verb are negative
const NO_X_DETECTED = /\bno\s+([^.;]{1,90}?)\s+(?:were\s+|was\s+)?(?:detected|isolated|found|grown)\b/;
const HUMAN = /\b(stool|rectal|blood|serum|sera|swab|vesicle|csf|urine|sputum|smear|patients?|cases?|samples? from (cases|patients))\b/;

export const sentencesOf = (text) => text.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/).map((s) => s.trim()).filter(Boolean);
// clauses inside a sentence: ";", "while", "whereas", "but", and ", and" when a new clause starts
// (", and all ...", ", and 3 ...") — not list commas like "Dengue, chikungunya, and leptospirosis"
export const clausesOf = (sentence) => sentence
  .split(/;|\s+(?:while|whereas|but)\s+|,\s*and\s+(?=(?:all|the|\d+|of|only|none|one|two|three|four|five)\b)/i)
  .map((c) => c.trim()).filter(Boolean);
export const clauses = (text) => sentencesOf(text).flatMap(clausesOf);

function named(clause) {
  const low = clause.toLowerCase();
  return Object.entries(PATHOGENS).filter(([, res]) => res.some((re) => re.test(low))).map(([k]) => k);
}

/** {positive: [...], negative: [...]} for one narrative. */
export function lab(narrative = "") {
  const pos = new Set(), neg = new Set();
  let prevEnv = false;
  for (const sent of sentencesOf(narrative)) {
    const sl = sent.toLowerCase();
    // "Of these, 6 samples ..." continues the previous sentence's samples
    const continues = /^(of these|of which|out of these|among these|of them)\b/.test(sl);
    const envSentence = (WATER.test(sl) && !HUMAN.test(sl.replace(/(water|food)\s+samples?/g, ""))) || (continues && prevEnv);
    prevEnv = envSentence;
    let carry = []; // pathogens named in an earlier clause with no result yet ("tested for Dengue ..., and the result was positive")
    for (const c of clausesOf(sent)) {
    const low = c.toLowerCase();
    let names = named(c);
    const envClause = WATER.test(low) && !HUMAN.test(low.replace(/(water|food)\s+samples?/g, ""));
    // environmental results (water, food) are not human results; a clause inherits its sentence's
    // water context unless it names a human sample itself
    if (envClause || (envSentence && !HUMAN.test(low))) { carry = []; continue; }
    const noX = NO_X_DETECTED.exec(low);
    if (noX) { named(noX[1]).forEach((x) => neg.add(x)); continue; }
    if (!names.length) {
      if (carry.length && (POS.test(low) || NEG.test(low))) { names = carry; carry = []; }
      else continue;
    }
    // "S. typhi" also matches the generic salmonella pattern guard; keep the specific one
    if (names.includes("typhoid")) names = names.filter((n) => n !== "salmonella");
    // "IgM ELISA"-style method text after a negative still refers to the pathogen just named
    const p = POS.test(low.replace(/\bnot\s+detected\b/g, "")) && !/\bno\s+\w+\s+positive\b/.test(low);
    const n = NEG.test(low);
    if (n && p) {
      // both in one clause: decide per pathogen by the nearest polarity word
      for (const name of names) {
        const at = Math.min(...PATHOGENS[name].map((re) => { const m = re.exec(low); return m ? m.index : Infinity; }));
        const near = (re) => { let best = Infinity; for (const m of low.matchAll(new RegExp(re.source, "g"))) best = Math.min(best, Math.abs(m.index - at)); return best; };
        (near(NEG) < near(POS) ? neg : pos).add(name);
      }
    } else if (p) names.forEach((x) => pos.add(x));
    else if (n) names.forEach((x) => neg.add(x));
    else carry = names;
    }
  }
  for (const x of pos) neg.delete(x); // confirmed anywhere wins over a negative elsewhere
  return { positive: [...pos].sort(), negative: [...neg].sort() };
}

/** Baseline: every pathogen named anywhere counts as present (what keyword search does). */
export function labNaive(narrative = "") {
  return { positive: named(narrative).sort(), negative: [] };
}
