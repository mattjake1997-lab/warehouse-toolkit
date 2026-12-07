// Off-site stock: a running count of pallets at each off-site warehouse.
// It starts from a pallet list (the Off Site Combined Inv upload) and then moves with each BOL:
// a BOL from Metronet to a warehouse adds its pallets there; a BOL from a warehouse back to Metronet takes them off.

// ---------- reading BOL text ----------
// .docx is a zip with the text in word/document.xml. Old .doc files keep their text in a binary container;
// every run of readable characters (2-byte and 1-byte text) is pulled out, table cells end up on their own lines.
export async function bolText(buf, JSZip) {
  if (buf[0] === 0x50 && buf[1] === 0x4b && JSZip) {
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (xml)
      return xml
        .replace(/<w:tab\/>/g, "\t")
        .replace(/<\/w:p>|<\/w:tc>|<w:br\/>/g, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  }
  const runs = [];
  let cur = "";
  const ok = (c) => c === 9 || c === 10 || c === 13 || c === 7 || (c >= 32 && c < 127) || (c >= 160 && c < 256) || c === 0x2014 || c === 0x2013;
  const push = () => { if (cur.replace(/\s/g, "").length >= 1) runs.push(cur); cur = ""; };
  // 2-byte text can start on an even or an odd byte, so both are read.
  for (const start of [0, 1]) { for (let i = start; i + 1 < buf.length; i += 2) { const c = buf[i] | (buf[i + 1] << 8); if (ok(c)) cur += String.fromCharCode(c); else push(); } push(); }
  // runs of single characters are noise from reading the wrong way
  const wide = runs.filter((r) => r.replace(/\s/g, "").length >= 2 || /^\s*\d\s*$/.test(r)).join("\n"); runs.length = 0;
  for (let i = 0; i < buf.length; i++) { const c = buf[i]; if (ok(c)) cur += String.fromCharCode(c); else push(); }
  push();
  const narrow = runs.join("\n");
  // Old Word files keep some parts as 2-byte and some as 1-byte text, so both are kept.
  return (wide + "\n" + narrow).replace(/[\x07\r]/g, "\n");
}

// ---------- understanding a BOL ----------
const rx = (p, f) => { try { return p ? new RegExp(p, f) : null; } catch { return null; } };
export function siteList(TK) {
  return (TK.sites || []).map((x) => ({ code: x.main ? "MAIN" : x.code, name: x.short || x.code || x.name, re: rx(x.match, "i") || /(?!)/, zip: rx(x.zip) || /(?!)/ }));
}
function block(text, startRe, endRe) {
  const m = text.match(startRe); if (!m) return "";
  const rest = text.slice(m.index + m[0].length), e = rest.search(endRe);
  return rest.slice(0, e > 0 ? Math.min(e, 300) : 300);
}
function siteIn(text, SITES) {
  for (const key of ["re", "zip"]) {
    let best = null, at = Infinity;
    for (const s of SITES) { const m = text.match(s[key]); if (m && m.index < at) { best = s.code; at = m.index; } }
    if (best) return best;
  }
  return null;
}
// Names people use in file names for each place ("Drop to WSI Gateway", "Henderson to Metronet", "EAB to MET").
const NAME_HINTS = [[/\bmet(ronet)?\b|\bwalnut\b/i, "MAIN"], [/\bgateway\b/i, "WSI"], [/\bhenderson\b/i, "WS2"], [/\bblind\b/i, "EAB"]];
function siteInName(word, SITES) {
  const w = " " + word + " ";
  for (const [re, code] of NAME_HINTS) if (re.test(w)) return code === "MAIN" || SITES.some((s) => s.code === code) ? code : null;
  for (const s of SITES) if (s.code !== "MAIN" && s.re.test(w)) return s.code;
  return null;
}
// From the file name: "X to Y" (X → Y), "drop/load to X" (Metronet → X).
function fromFileName(name, SITES) {
  const n = name.replace(/\.[a-z]+$/i, "").replace(/[_\-.]+/g, " ").replace(/\s+/g, " ");
  const m = n.match(/(?:from\s+)?([a-z0-9]+(?:\s+[a-z0-9]+)?)\s+to\s+([a-z0-9]+(?:\s+[a-z0-9]+)?)/i);
  if (m) {
    const before = m[1].split(" "), after = m[2].split(" ");
    let f = null, t = null;
    for (let i = before.length - 1; i >= 0 && !f; i--) f = siteInName(before[i], SITES);
    for (const w of after) { t = t || siteInName(w, SITES); }
    if (/\b(drop|load|ship)\b/i.test(m[1]) && !f) f = "MAIN";
    if (f || t) return { from: f, to: t };
  }
  return { from: null, to: null };
}
function isoDate(s) {
  const m = String(s || "").match(/(\d{1,2})\s*[-\/.]\s*(\d{1,2})\s*[-\/.]\s*(\d{2,4})/);
  if (!m) return "";
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  return `${y}-${String(+m[1]).padStart(2, "0")}-${String(+m[2]).padStart(2, "0")}`;
}

export function parseBol(text, fileName, TK) {
  const SITES = siteList(TK);
  const fromB = block(text, /ship\s*from\s*:?/i, /ship\s*to|bill\s*of\s*lading\s*n|carrier|bill\s*to|third\s*party/i);
  const toB = block(text, /ship\s*to\s*:?/i, /carrier|third\s*party|bill\s*to|special\s*instr|seal|trailer|scac/i);
  let from = siteIn(fromB, SITES), to = siteIn(toB, SITES);
  const byName = fromFileName(fileName || "", SITES);
  const notes = [];
  // Old forms come with Metronet already typed in Ship From, even on trucks coming back. When one side is blank,
  // the file name ("WS2 to MET") says which way it went.
  if (!to && byName.to && byName.from && byName.from !== "MAIN" && from === "MAIN") { from = byName.from; to = byName.to; notes.push("Ship From said Metronet but Ship To was blank, so the file name was used"); }
  if (!from && byName.from) { from = byName.from; notes.push("Ship From was blank, so the file name was used"); }
  if (!to && byName.to) { to = byName.to; notes.push("Ship To was blank, so the file name was used"); }
  // An old form reused for a truck going the other way still has the first trip's addresses. When the file name
  // says exactly the reverse ("WS2 to MET" on a Metronet → WS2 form), the file name is used.
  if (from && to && byName.from && byName.to && byName.from === to && byName.to === from) {
    from = byName.from; to = byName.to;
    notes.push("The form's addresses go the other way from the file name (an old form reused?), so the file name was used. Check it");
  } else if (from && to && byName.to && byName.to !== to && byName.to !== "MAIN" && to !== "MAIN") {
    notes.push(`The file name says ${byName.to}, but the address is ${to}. The address was used`);
  }
  if (from && to && from === to) { notes.push("Ship From and Ship To are the same place"); }

  const noM = text.match(/bill\s*of\s*lading\s*(?:number|no\.?|#)\s*:?[\s\S]{0,160}?\b([0-9]{8,20})\b/i);
  const no = noM ? noM[1] : "";
  // The form's own date (a recent year), not dates Word keeps about the file.
  let date = "";
  for (const re of [/Date\s*:?\s*\|?\s*\n*\s*(\d{1,2}\s*[-\/.]\s*\d{1,2}\s*[-\/.]\s*\d{2,4})/gi, /\b(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})\b/g]) {
    let dm; while (!date && (dm = re.exec(text))) { const d = isoDate(dm[1]); if (d && d >= "2020-01-01" && d <= "2099-12-31" && +d.slice(5, 7) <= 12) date = d; }
    if (date) break;
  }
  const carM = text.match(/carrier\s*name\s*:?\s*\n*\s*([A-Za-z][A-Za-z0-9&.,' \-]{1,40})/i);
  const carrier = carM ? carM[1].trim() : "";

  // The part lines: between the "# of Pallets" header and "Grand Total": a 6-digit part number, then its pallet count.
  // (Old Word files can hold the table more than once; the first copy that reads cleanly is used.)
  let lines = [], e = -1;
  const hre = /#\s*of\s*pallets/gi; let h;
  while ((h = hre.exec(text)) && !lines.length) {
    const rest = text.slice(h.index), ge = rest.search(/grand\s*total/i);
    const body = rest.slice(0, ge > 0 ? ge : 3000);
    const re = /(?:^|\n)[ \t]*(\d{6})\b[^\n]*\n+[ \t]*(\d{1,3})[ \t]*(?=\n|$)/g;
    let m; const found = [];
    while ((m = re.exec(body))) {
      const item = m[1], pallets = +m[2];
      if (pallets > 0) { const ex = found.find((l) => l.item === item); if (ex) ex.pallets += pallets; else found.push({ item, pallets }); }
      re.lastIndex = m.index + m[0].length - 1;
    }
    if (found.length) { lines = found; e = ge > 0 ? h.index + ge : -1; }
  }
  const gtM = e >= 0 ? text.slice(e).match(/grand\s*total[^\n]*\n+[ \t]*(\d{1,3})[ \t]*\n/i) : null;
  const total = gtM ? +gtM[1] : null;
  const sum = lines.reduce((a, l) => a + l.pallets, 0);
  if (total != null && total !== sum) notes.push(`The Grand Total says ${total}, but the part lines add up to ${sum}; the part lines are used`);
  return { no, date, from, to, carrier, lines, total: sum, file: fileName || "", notes };
}

// ---------- the running count ----------
// stock = { base: {date, byItem: {item: {desc, wh: {WSI: [lpn…]}}}}, bols: {no: {...bol, addedAt}} }
// A BOL counts when it's dated on or after the pallet list it's added to.
export function bolCounts(bol, base) { return !base || !bol.date || bol.date >= base.date; }
export function runningAvailability(stock, offsiteCodes) {
  const map = new Map();
  const base = stock && stock.base;
  if (!base) return null;
  const fresh = () => ({ description: "", byWarehouse: {}, estimated: {}, unknownSize: {}, total: {}, moved: {} });
  for (const [item, e] of Object.entries(base.byItem || {})) {
    const x = fresh();
    x.description = e.desc || "";
    // only the count of pallets is kept, so each pallet is a numbered placeholder
    for (const [w, n] of Object.entries(e.wh || {})) x.byWarehouse[w] = Array.from({ length: Array.isArray(n) ? n.length : +n || 0 }, (_, i) => `${w}-${i + 1}`);
    x.estimated = { ...(e.est || {}) };
    map.set(item, x);
  }
  const short = []; // pallets a BOL took back that the count didn't show there
  const bols = Object.values(stock.bols || {}).filter((b) => bolCounts(b, base)).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  for (const b of bols) {
    for (const l of b.lines || []) {
      let e = map.get(l.item);
      if (!e) { e = fresh(); map.set(l.item, e); }
      if (offsiteCodes.includes(b.to)) {
        const list = (e.byWarehouse[b.to] = e.byWarehouse[b.to] || []);
        for (let i = 0; i < l.pallets; i++) list.push(`BOL ${b.no || b.date}`);
        e.moved[b.to] = (e.moved[b.to] || 0) + l.pallets;
      }
      if (offsiteCodes.includes(b.from)) {
        const list = (e.byWarehouse[b.from] = e.byWarehouse[b.from] || []);
        if (list.length < l.pallets) short.push({ item: l.item, wh: b.from, missing: l.pallets - list.length, no: b.no, date: b.date });
        list.splice(Math.max(0, list.length - l.pallets), l.pallets);
        e.moved[b.from] = (e.moved[b.from] || 0) - l.pallets;
      }
    }
  }
  map.kind = base.kind === "totals" ? "totals" : "running";
  map.duplicates = 0;
  map.unknownSize = base.unknownSize || [];
  map.baseDate = base.date;
  map.bolCount = bols.length;
  map.short = short;
  return map;
}
// Turn an uploaded pallet list (the Map from the Excel reader) into the saved starting count (pallets per warehouse).
export function baseFromAvailability(avail, date) {
  const byItem = {};
  for (const [item, e] of avail) {
    const wh = {};
    for (const [w, l] of Object.entries(e.byWarehouse || {})) if (l.length) wh[w] = l.length;
    const est = Object.fromEntries(Object.entries(e.estimated || {}).filter(([, v]) => v));
    byItem[item] = { desc: (e.description || "").slice(0, 120), wh, ...(Object.keys(est).length ? { est } : {}) };
  }
  return { date, kind: avail.kind === "totals" ? "totals" : "pallets", byItem, unknownSize: avail.unknownSize || [], savedAt: new Date().toISOString() };
}
