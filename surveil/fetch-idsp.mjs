// Download IDSP weekly outbreak reports listed on the official index page.
//   node surveil/fetch-idsp.mjs [year ...]      (default: this year and last year)
// Files go to data/idsp/<year>-w<week>.pdf; existing files are skipped, so a weekly
// scheduled run only fetches what is new. data/idsp/manifest.json records URL, size, sha256.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const INDEX = "https://idsp.mohfw.gov.in/index4.php?lang=1&level=0&linkid=406&lid=3689";
const OUT = path.resolve("data/idsp");
const UA = { "User-Agent": "Mozilla/5.0 (compatible; outbreak-feed/1.0)" };

/** [{year, week, url}] for PDFs hosted on idsp.mohfw.gov.in (some old weeks link to Google Drive; skipped). */
export function listReports(html) {
  const parts = html.split(/<strong>\s*(20\d\d)\s*<\/strong>/);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    const year = Number(parts[i]);
    const seg = parts[i + 1];
    for (const m of seg.matchAll(/<a[^>]*href="([^"]+)"[^>]*>\s*(\d{1,2})(?:st|nd|rd|th)?\s*(?:&nbsp;)?\s*<\/a>/gi)) {
      if (!/idsp\.mohfw\.gov\.in\/WriteReadData\/.+\.pdf$/i.test(m[1])) continue;
      out.push({ year, week: Number(m[2]), url: m[1] });
    }
  }
  return out;
}

/** The site answered, and said no (HTTP 403). It does this to GitHub's servers. We do not work around it. */
export class Refused extends Error {
  constructor(url) { super(`${url}: HTTP 403, the site refuses requests from this machine`); }
}

async function get(url, tries = 4) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.status === 403) throw new Refused(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (e instanceof Refused) throw e;
      if (t >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 2000 * t));
    }
  }
}

export async function fetchReports(years) {
  fs.mkdirSync(OUT, { recursive: true });
  const manifestFile = path.join(OUT, "manifest.json");
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : {};
  const html = (await get(INDEX)).toString("utf8");
  const list = listReports(html).filter((r) => years.includes(r.year));
  let fresh = 0;
  for (const r of list) {
    const name = `${r.year}-w${String(r.week).padStart(2, "0")}.pdf`;
    const file = path.join(OUT, name);
    if (fs.existsSync(file) && manifest[name]) continue;
    const buf = await get(r.url);
    if (buf.subarray(0, 4).toString() !== "%PDF") { console.warn(`skip ${name}: not a PDF`); continue; }
    fs.writeFileSync(file, buf);
    manifest[name] = { ...r, bytes: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") };
    fresh++;
    console.log(`${name}  ${(buf.length / 1e6).toFixed(1)} MB`);
  }
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
  console.log(`${list.length} listed, ${fresh} downloaded`);
  return { listed: list.length, fresh };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("fetch-idsp.mjs")) {
  const y = new Date().getFullYear();
  const years = process.argv.slice(2).map(Number).filter(Boolean);
  try {
    await fetchReports(years.length ? years : [y - 1, y]);
  } catch (e) {
    // In the scheduled job a refusal is reported and the published feed stays as it was. Every other error fails.
    if (!(e instanceof Refused) || !process.env.GITHUB_OUTPUT) throw e;
    console.log(`::warning title=Feed not refreshed::${e.message}. Run "npm run fetch" elsewhere to refresh it.`);
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "refused=1\n");
  }
}
