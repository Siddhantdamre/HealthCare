// Parse IDSP weekly outbreak reports (PDF) into structured rows.
//
// IDSP (Integrated Disease Surveillance Programme, NCDC, Government of India) publishes
// one PDF per epidemiological week. Each lists the outbreaks states reported that week:
// unique ID, state, district, disease, cases, deaths, date of start, date of reporting,
// status and a free-text narrative ("Comments - Action Taken"). The PDFs are the only
// public form of this data. This module rebuilds the table from text positions.

import fs from "node:fs";

// state/district/year/week/serial. Source typos seen: no week ("MH/PAR/2025/1906"),
// zero for O ("0R/BHA/..."), short year ("WB/ALI/205/40/1845"); build-feed repairs them.
const ID = /^[A-Z0][A-Z0]\/[A-Z]{2,4}\/\d{2,4}(?:\/\d{1,2})?\/\d+$/;
const DATE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/;

// Header words that mark each column's left edge (first match on a page wins).
const HEADERS = [
  ["id", /Unique/i], ["state", /^(Name of )?State\b/i], ["district", /District$/i],
  ["disease", /^Diseas/i], ["cases", /Cases$/i], ["deaths", /^Deaths$/i],
  ["start", /^(Date of )?Start\b/i], ["reported", /^Reporting$/i], ["status", /^Current/i],
  ["comments", /^Comments/i],
];
const COLS = HEADERS.map(([k]) => k);

async function loadPdfjs() {
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

/** Text items of every page: {page, x, y, w, str}, plus horizontal ruling lines {page, y, x0, x1}. */
export async function pdfItems(bytes) {
  const { getDocument, OPS } = await loadPdfjs();
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false }).promise;
  const out = [];
  out.lines = [];
  out.heights = {};
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    out.heights[p] = page.view[3] - page.view[1];
    // table borders are drawn as thin filled rectangles; keep the horizontal ones
    const ol = await page.getOperatorList();
    for (let i = 0; i < ol.fnArray.length; i++) {
      if (ol.fnArray[i] !== OPS.constructPath) continue;
      const [ops, args] = ol.argsArray[i];
      let k = 0;
      for (const op of ops) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = args.slice(k, k + 4);
          if (Math.abs(h) < 1.5 && Math.abs(w) > 40) out.lines.push({ page: p, y: y + h / 2, x0: Math.min(x, x + w), x1: Math.max(x, x + w) });
          k += 4;
        } else if (op === OPS.moveTo || op === OPS.lineTo) k += 2;
        else if (op === OPS.curveTo) k += 6;
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) k += 4;
      }
    }
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      out.push({ page: p, x: it.transform[4], y: it.transform[5], w: it.width, str: it.str });
    }
  }
  return mergeTouching(out);
}

// pdf.js often splits one word or ID into several items ("OD/MAY" + "/2026/41/1694", "t" + "hese");
// glue items on the same baseline whose gap is under ~1pt
function mergeTouching(items) {
  const out = [];
  out.lines = items.lines;
  out.heights = items.heights;
  for (const it of items) {
    const prev = out[out.length - 1];
    if (prev && prev.page === it.page && Math.abs(prev.y - it.y) < 0.8 && it.x - (prev.x + prev.w) < 1.0 && it.x >= prev.x) {
      prev.str += it.str; prev.w = it.x + it.w - prev.x;
    } else out.push({ ...it });
  }
  return out;
}

/** Column left edges from a page's header row, or null if the page has none. */
function edgesFrom(items, lines = []) {
  const found = {};
  const anchor = items.find((i) => /^\W*Unique\b/i.test(i.str.trim()));
  if (!anchor) return null;
  // header cells sit within ~25pt of the "Unique ID." label
  const near = items.filter((i) => Math.abs(i.y - anchor.y) < 25 && i.y >= anchor.y - 14);
  // the comments header is rightmost; narrative text beside the header (e.g. "District") must not count
  const comments = near.filter((i) => /^Comments/i.test(i.str.trim())).sort((a, b) => a.x - b.x)[0];
  const hits = [];
  for (const [k, re] of HEADERS) {
    const hit = near.find((i) => re.test(i.str.trim()) && (k === "comments" || !comments || i.x < comments.x - 5));
    if (hit) { found[k] = hit.x; hits.push(hit); }
  }
  if (Object.keys(found).length < 8) return null;
  // header text is centred, so put each boundary midway between neighbouring header starts,
  // pulled left a little: cell text can start left of its centred header.
  // A column missing from this table (the late-reports table has no reporting date) gets zero width.
  const present = COLS.filter((k) => found[k] != null);
  const edge = {};
  present.forEach((k, j) => {
    edge[k] = j === 0 ? -Infinity : (found[present[j - 1]] + found[k]) / 2 + (found[k] - found[present[j - 1]]) * 0.15;
  });
  // better: the table draws each cell's border as its own segment, so a header's column is the
  // segment under it. Use the segments of the rule just below the header when they exist.
  const below = lines.filter((l) => l.y < anchor.y && l.y > anchor.y - 60 && l.x1 - l.x0 > 15 && l.x1 - l.x0 < 300);
  if (below.length >= 6) {
    const ruleY = Math.max(...below.map((l) => l.y));
    const segs = below.filter((l) => Math.abs(l.y - ruleY) < 2).sort((a, b) => a.x0 - b.x0);
    // when the rule has one segment per column, column order is enough (some headers are misaligned in the source)
    const order = segs.length === COLS.length ? COLS : segs.length === COLS.length - 1 && found.reported == null ? COLS.filter((k) => k !== "reported") : null;
    if (order) {
      order.forEach((k, j) => { edge[k] = j === 0 ? -Infinity : segs[j].x0 - 1; });
      if (!order.includes("reported")) edge.reported = undefined;
      const out = COLS.map((k) => edge[k]);
      for (let i = out.length - 1; i >= 0; i--) if (out[i] == null) out[i] = out[i + 1];
      out.headerBottom = Math.min(...hits.map((i) => i.y)) - 14;
      out.headerTop = Math.max(...hits.map((i) => i.y)) + 10;
      return out;
    }
    for (const k of present.slice(1)) {
      const hit = near.find((i) => i.x === found[k]);
      const cx = hit ? hit.x + (hit.w || 0) / 2 : found[k];
      const seg = segs.find((g) => g.x0 - 2 <= cx && cx <= g.x1 + 2);
      if (seg) edge[k] = seg.x0 - 1;
    }
  }
  const out = COLS.map((k) => edge[k]);
  for (let i = out.length - 1; i >= 0; i--) if (out[i] == null) out[i] = out[i + 1];
  // header labels wrap onto up to three lines (~12pt apart); row text starts below that
  out.headerBottom = Math.min(...hits.map((i) => i.y)) - 14;
  out.headerTop = Math.max(...hits.map((i) => i.y)) + 10;
  return out;
}

const colOf = (x, edges) => {
  let c = 0;
  for (let i = 0; i < edges.length; i++) if (x >= edges[i]) c = i;
  return COLS[c];
};

function joinLines(parts, { glueLower }) {
  // parts: [{x,y,str}] already in reading order
  let out = "", lastY = null, lastEnd = null;
  for (const p of parts) {
    const s = p.str.replace(/\s+/g, " ");
    if (lastY === null) out = s.trim();
    else if (Math.abs(p.y - lastY) < 2) {
      const touching = lastEnd != null && p.x - lastEnd < 1.2; // pieces of one word
      out += (touching || out.endsWith(" ") || s.startsWith(" ") ? "" : " ") + (touching ? s.trimEnd() : s.trim());
    }
    else {
      const t = s.trim();
      // a disease name broken mid-word ("Gastroente" / "ritis"): no space when the next line starts lower-case
      const glue = glueLower && /[a-z]$/.test(out) && /^[a-z]/.test(t);
      out += (glue ? "" : " ") + t;
    }
    lastY = p.y;
    lastEnd = p.x + (p.w || 0);
  }
  return out.replace(/\s+/g, " ").replace(/\s+([,.;)])/g, "$1").trim();
}

export function parseDate(s) {
  const m = DATE.exec((s || "").trim());
  if (!m) return null;
  let [, d, mo, y] = m.map(Number);
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Parse a weekly report into outbreak rows. */
export function parseItems(items) {
  const pages = [...new Set(items.map((i) => i.page))];
  let edges = null;
  const rows = [];
  let cur = null;
  let section = "current";
  // longest serial number in this report: a shorter one may have lost digits to a line wrap
  const serialLen = Math.max(0, ...items.filter((i) => ID.test(i.str.trim())).map((i) => i.str.trim().split("/").at(-1).length));

  // one table segment of a page: rows between y = hi (exclusive) and y = lo
  function segment(p, its, segEdges, segSection, hi, lo, H) {
    const idX = segEdges[1] - 5;
    const ys = [...new Set((items.lines || []).filter((l) => l.page === p && l.x0 <= idX && l.x1 >= idX && l.x1 - l.x0 < 300 && l.y < hi + 3 && l.y > lo - 3) // cell borders, not page-wide boxes
      .map((l) => Math.round(l.y * 2) / 2))].sort((a, b) => b - a);
    const band = (y) => { let b = 0; for (let i = 0; i < ys.length; i++) if (y + 3 < ys[i]) b = i + 1; return b; };
    its = its.filter((i) => i.y < hi && i.y > lo).sort((a, b) => b.y - a.y || a.x - b.x);
    // an ID wrapped over two lines ("MH/BHA/2025/23/" + "979", or "…/42/190" + "6"): join the pieces.
    // A head that already ends in digits is only extended when its serial is shorter than the report's longest.
    for (const it of its) {
      const parts = it.str.trim().split("/");
      if (parts.length >= 4 && ID.test(it.str.trim()) && parts.at(-1).length >= serialLen) continue;
      if (colOf(it.x, segEdges) !== "id" || !/^[A-Z0][A-Z0]\/[A-Z]{2,4}\/\d{2,4}(?:\/\d{1,2})?\/?\d*$/.test(it.str.trim())) continue;
      const tail = its.find((j) => j !== it && colOf(j.x, segEdges) === "id" && j.y < it.y && it.y - j.y < 16 && /^\/?\d{1,4}$/.test(j.str.trim()));
      if (!tail) continue;
      const head = it.str.trim();
      it.str = /\/$/.test(head) || /^\//.test(tail.str.trim()) || /\/\d{1,2}$/.test(head) && !/\/20\d\d\/\d{1,2}\/\d+$/.test(head)
        ? head.replace(/\/$/, "") + "/" + tail.str.trim().replace(/^\//, "")
        : head + tail.str.trim();
      tail.str = "";
    }
    const ids = new Map(); // band -> [{row, y}] (several when a rule between rows is missing)
    for (const it of its) {
      const t = it.str.trim();
      if (colOf(it.x, segEdges) === "id" && ID.test(t)) {
        const row = { id: t, section: segSection, cells: Object.fromEntries(COLS.map((k) => [k, []])) };
        rows.push(row);
        const b = band(it.y);
        if (!ids.has(b)) ids.set(b, []);
        ids.get(b).push({ row, y: it.y });
      }
    }
    // within a band, an item belongs to the nearest ID at or above it (IDs sit on their row's first line)
    const owner = (b, y) => {
      const list = ids.get(b);
      if (!list) return null;
      if (list.length === 1) return list[0].row;
      const above = list.filter((r) => r.y >= y - 3).sort((a, c) => a.y - c.y)[0];
      return (above || list[0]).row;
    };
    const first = ids.size ? Math.min(...ids.keys()) : Infinity;
    // the page label ("3 | Page") sits at the top right; find its line
    const labelY = items.filter((i) => i.page === p && i.y > H - 60 && /P\s*a\s*g\s*e/.test(i.str)).map((i) => i.y);
    const inner = ys.filter((y) => y < H - 45);
    const wide = (items.lines || []).filter((l) => l.page === p && l.x1 - l.x0 >= 300 && l.y < H - 45 && l.y < hi).map((l) => l.y);
    const boxTop = wide.length ? Math.max(...wide) : null;
    for (const it of its) {
      const col = colOf(it.x, segEdges);
      const t = it.str.trim();
      if (!t || (col === "id" && ID.test(t))) continue;
      if (labelY.some((y) => Math.abs(it.y - y) < 2) && it.x > 600 && /^[\d\s|]*(P\s*a\s*g\s*e)?$/.test(t)) continue; // "3 | Page" label
      const b = band(it.y);
      // on a page that only continues a row, text below the table's closing rule is a footnote
      if (!ids.size && inner.length && it.y + 3 < inner[inner.length - 1]) continue;
      // a page-wide box below the table (the COVID-19 status note) ends it too
      if (!ids.size && boxTop != null && it.y < boxTop) continue;
      // below the segment's last rule with no ID there: the table has ended (e.g. the COVID-19 status box)
      if (ids.size && inner.length && b === ys.length && !ids.has(b) && ys[ys.length - 1] < H - 45) continue;
      // text above the segment's first ID continues the previous page's last row
      const row = owner(b, it.y) || (b < first ? cur : null);
      if (row) row.cells[col].push(it);
    }
    if (rows.length) cur = rows[rows.length - 1];
  }

  for (const p of pages) {
    const its = items.filter((i) => i.page === p);
    const H = (items.heights && items.heights[p]) || 595;
    const fresh = edgesFrom(its, (items.lines || []).filter((l) => l.page === p));
    if (!fresh) { if (edges) segment(p, its, edges, section, H - 4, -Infinity, H); continue; }
    // a header on this page: rows above it belong to the previous table, rows below to the new one
    const title = its.find((i) => /REPORTED LATE/i.test(i.str));
    const headerTop = title ? title.y + 2 : fresh.headerTop;
    if (edges) segment(p, its, edges, section, H - 4, headerTop, H);
    if (title) section = "late";
    cur = null; // a new table starts; nothing continues into it
    edges = fresh;
    segment(p, its, edges, section, fresh.headerBottom, -Infinity, H);
  }
  return rows.map(({ id, section, cells }) => {
    const txt = (k, glueLower = false) => joinLines(cells[k], { glueLower }).replace(/\s*\d+\s*\|\s*P\s*a\s*g\s*e\b\s*/g, " ").trim();
    const parts = id.split("/");
    const [st, , yr] = parts;
    const wk = parts.length === 5 ? parts[3] : null;
    const num = (s) => { const m = /\d[\d,]*/.exec(s); return m ? Number(m[0].replace(/,/g, "")) : null; };
    return {
      id, section, state_code: st, week: wk == null ? null : Number(wk), year: Number(yr),
      state: txt("state", true), district: txt("district", true), disease: txt("disease", true),
      cases: num(txt("cases")), deaths: num(txt("deaths")),
      start: parseDate(txt("start").replace(/\s+/g, "")), reported: parseDate(txt("reported").replace(/\s+/g, "")),
      status: txt("status", true), narrative: txt("comments"),
    };
  });
}

export async function parsePdf(file) {
  return parseItems(await pdfItems(fs.readFileSync(file)));
}
