import React, { useState } from "react";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import { bolText, parseBol, bolCounts } from "./offsite.js";

// Off-site stock: the pallet list is the starting count, then each BOL moves pallets in or out.
// BOLs are read, shown for a check, and only counted once "Add" is pressed.
const card = { background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "1rem 1.25rem", marginBottom: 16 };
const small = { fontSize: 12, color: "var(--text-muted)" };
const btn = (kind) => ({
  padding: "5px 12px", borderRadius: 6, fontSize: 13, fontWeight: 600,
  border: `1px solid ${kind === "go" ? "var(--accent)" : "var(--border-mid)"}`,
  background: kind === "go" ? "var(--accent)" : "transparent",
  color: kind === "go" ? "#000" : "var(--text-secondary)",
});
const sel = { background: "var(--bg-input)", color: "var(--text-primary)", border: "1px solid var(--border-mid)", borderRadius: 6, padding: "3px 6px", fontSize: 13 };
const fmt = (d) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}/${d.slice(2, 4)}` : "no date");
const sameLines = (a, b) => JSON.stringify([...(a || [])].sort((x, y) => x.item.localeCompare(y.item))) === JSON.stringify([...(b || [])].sort((x, y) => x.item.localeCompare(y.item)));

export default function OffsiteStock({ TK, codes, stock, availability, onSave }) {
  const [pending, setPending] = useState([]);
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);
  const base = stock?.base;
  const bols = stock?.bols || {};
  const places = [{ code: "MAIN", name: "Metronet" }, ...codes.map((c) => ({ code: c, name: c }))];

  const readFiles = async (files) => {
    const list = Array.from(files || []).filter((f) => /\.docx?$/i.test(f.name));
    if (!list.length) return;
    setReading(true);
    const out = [];
    for (const f of list) {
      try {
        const text = await bolText(new Uint8Array(await f.arrayBuffer()), JSZip);
        const b = parseBol(text, f.name, TK);
        if (!b.lines.length) b.notes.push("No part lines were found. Check the file");
        out.push({ ...b, key: Math.random().toString(36).slice(2) });
      } catch (e) {
        out.push({ file: f.name, no: "", date: "", from: null, to: null, lines: [], total: 0, notes: [`Couldn't read this file: ${e.message}`], key: Math.random().toString(36).slice(2) });
      }
    }
    setPending((p) => [...p, ...out]);
    setReading(false);
  };
  const browse = () => {
    const i = document.createElement("input");
    i.type = "file"; i.multiple = true; i.accept = ".doc,.docx";
    i.onchange = (e) => readFiles(e.target.files);
    i.click();
  };
  const edit = (key, ch) => setPending((p) => p.map((b) => (b.key === key ? { ...b, ...ch } : b)));
  const skip = (key) => setPending((p) => p.filter((b) => b.key !== key));
  const ready = (b) => b.from && b.to && b.from !== b.to && b.lines.length && !(b.no && bols[b.no]);
  // Looks like the same truck as one already added or another file in this batch. "Add all" leaves these for a person to decide.
  const twinOf = (b) => {
    const sameNo = b.no && pending.find((x) => x.key !== b.key && x.no === b.no);
    if (sameNo) return { text: `Same BOL number as ${sameNo.file}. Add just one`, first: pending.indexOf(sameNo) < pending.indexOf(b) };
    const old = Object.values(bols).find((x) => x.no !== b.no && x.date === b.date && sameLines(x.lines, b.lines));
    if (old) return { text: `Same date and parts as BOL ${old.no || "already added"}. Same truck twice?` };
    const p = b.lines.length && pending.find((x) => x.key !== b.key && x.date === b.date && sameLines(x.lines, b.lines));
    if (p) return { text: `Same date and parts as ${p.file}. Same truck twice?` };
    return null;
  };
  const autoOk = (b) => ready(b) && !twinOf(b);
  const add = (keys) => {
    const next = { ...bols };
    for (const b of pending.filter((x) => keys.includes(x.key) && ready(x))) {
      const id = b.no || `${b.date}-${b.from}-${b.to}-${b.key}`;
      next[id] = { no: b.no, date: b.date, from: b.from, to: b.to, lines: b.lines, total: b.total, file: b.file, addedAt: new Date().toISOString() };
    }
    const n = Object.keys(next).length - Object.keys(bols).length;
    if (n > 0) window.toolkitLog?.("truck", "Off-site BOLs added", { bols: n });
    onSave({ ...stock, bols: next });
    setPending((p) => p.filter((x) => !(keys.includes(x.key) && ready(x))));
  };
  const remove = (id) => { const next = { ...bols }; delete next[id]; onSave({ ...stock, bols: next }); };

  // totals for the tiles
  const tiles = codes.map((c) => {
    let now = 0, start = 0;
    if (availability) for (const e of availability.values()) now += e.byWarehouse?.[c]?.length || 0;
    for (const e of Object.values(base?.byItem || {})) start += +(e.wh?.[c]) || 0;
    return { code: c, now, moved: now - start };
  });
  const short = availability?.short || [];
  // The count as an Excel file: one row per part, a column per warehouse, plus the BOLs it's built from.
  const download = () => {
    if (!availability) return;
    const startOf = (item, c) => +(base?.byItem?.[item]?.wh?.[c]) || 0;
    const rows = [...availability.entries()]
      .map(([item, e]) => {
        const r = { Item: item, Description: e.description || "" };
        let tot = 0, st = 0;
        for (const c of codes) { const n = e.byWarehouse?.[c]?.length || 0; r[c] = n; tot += n; st += startOf(item, c); }
        r.Total = tot; r["Change since list"] = tot - st;
        return r;
      })
      .filter((r) => r.Total || r["Change since list"])
      .sort((a, b) => a.Item.localeCompare(b.Item));
    const totals = { Item: "TOTAL", Description: "" };
    for (const k of [...codes, "Total", "Change since list"]) totals[k] = rows.reduce((a, r) => a + r[k], 0);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([...rows, totals]);
    ws["!cols"] = [{ wch: 10 }, { wch: 40 }, ...codes.map(() => ({ wch: 8 })), { wch: 8 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, "Count");
    const bl = Object.values(bols).filter((b) => bolCounts(b, base)).sort((a, b) => (a.date || "").localeCompare(b.date || ""))
      .flatMap((b) => b.lines.map((l) => ({ Date: b.date, BOL: b.no, From: b.from, To: b.to, Item: l.item, Pallets: b.to === "MAIN" ? -l.pallets : l.pallets })));
    const ws2 = XLSX.utils.json_to_sheet(bl.length ? bl : [{ Date: "", BOL: "No BOLs since the list" }]);
    ws2["!cols"] = [{ wch: 11 }, { wch: 20 }, { wch: 7 }, { wch: 7 }, { wch: 9 }, { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, ws2, "BOLs since list");
    const d = new Date(), name = `Off-site count ${d.getMonth() + 1}-${d.getDate()}-${d.getFullYear()}.xlsx`;
    saveAs(new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: "application/octet-stream" }), name);
  };
  const history = Object.entries(bols).sort((a, b) => (b[1].date || "").localeCompare(a[1].date || ""));

  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
        <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Off-site stock</p>
        <span style={small}>
          {base ? <>Starting count: pallet list from{" "}
            <input type="date" value={base.date} onChange={(e) => e.target.value && onSave({ ...stock, base: { ...base, date: e.target.value } })} style={{ ...sel, padding: "1px 4px", fontSize: 12 }} />
            {" "}· {history.filter(([, b]) => bolCounts(b, base)).length} BOLs counted</> : "Upload a pallet list above to start the count"}
          {base && <button style={{ ...btn(), marginLeft: 10, padding: "3px 10px", fontSize: 12 }} onClick={download}>Download count (Excel)</button>}
        </span>
      </div>

      {base && (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${tiles.length}, 1fr)`, gap: 12, marginBottom: 12 }}>
          {tiles.map((t) => (
            <div key={t.code} style={{ background: "var(--bg-input)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", textAlign: "center" }}>
              <div style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>{t.code}</div>
              <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{t.now}</div>
              <div style={{ fontSize: 12, color: t.moved > 0 ? "var(--green-light)" : t.moved < 0 ? "var(--amber-light)" : "var(--text-muted)" }}>
                {t.moved ? `${t.moved > 0 ? "+" : ""}${t.moved} since the list` : "pallets"}
              </div>
            </div>
          ))}
        </div>
      )}

      {short.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--amber-light)", marginBottom: 12 }}>
          ⚠ {short.length === 1 ? "A BOL takes" : `${short.length} BOL lines take`} back more pallets than the count shows there
          {" "}({short.slice(0, 4).map((x) => `${x.item} at ${x.wh}, ${x.missing} short`).join("; ")}{short.length > 4 ? "; …" : ""}).
          {" "}Check the pallet list date. A BOL from before the list is already in its count.
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); readFiles(e.dataTransfer.files); }}
        onClick={() => !reading && browse()}
        style={{ border: `1.5px dashed ${drag ? "var(--accent-light)" : "var(--border-mid)"}`, borderRadius: 8, background: drag ? "var(--bg-card-hover)" : "var(--bg-input)", padding: "14px 16px", textAlign: "center", cursor: "pointer", userSelect: "none" }}
      >
        <div style={{ fontSize: 13, fontWeight: 600 }}>{reading ? "Reading BOLs…" : "Drop BOLs here (.doc / .docx), or click"}</div>
        <div style={small}>Going out (adds pallets) and coming back (takes them off). You can drop several at once.</div>
      </div>

      {pending.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Check {pending.length === 1 ? "this BOL" : `these ${pending.length} BOLs`}, then add</span>
            <span style={{ display: "flex", gap: 8 }}>
              <button style={btn()} onClick={() => setPending([])}>Skip all</button>
              <button style={btn("go")} onClick={() => add(pending.filter(autoOk).map((b) => b.key))} disabled={!pending.some(autoOk)}>Add all ready ({pending.filter(autoOk).length})</button>
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 10 }}>
            {pending.map((b) => {
              const dupe = b.no && bols[b.no];
              const twin = !dupe && twinOf(b);
              const early = base && b.date && !bolCounts(b, base);
              const warns = [...b.notes];
              if (dupe) warns.unshift("Already added (same BOL number)");
              if (twin) warns.push(twin.text);
              if (!b.from || !b.to) warns.push("Pick where it went from and to");
              const dir = b.from === "MAIN" ? "out" : b.to === "MAIN" ? "back" : "";
              return (
                <div key={b.key} style={{ display: "flex", flexDirection: "column", border: "1px solid var(--border-mid)", borderRadius: 10, padding: 10, opacity: dupe || early ? 0.6 : 1, background: "var(--bg-input)" }}>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={b.file}>{b.file}</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "6px 0" }}>
                    <select style={sel} value={b.from || ""} onChange={(e) => edit(b.key, { from: e.target.value || null })}>
                      <option value="">From?</option>{places.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                    </select>
                    <span>→</span>
                    <select style={sel} value={b.to || ""} onChange={(e) => edit(b.key, { to: e.target.value || null })}>
                      <option value="">To?</option>{places.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                    </select>
                    <input type="date" style={sel} value={b.date || ""} onChange={(e) => edit(b.key, { date: e.target.value })} />
                    {dir && <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: dir === "out" ? "var(--green-bg)" : "var(--amber-bg)", color: dir === "out" ? "var(--green-light)" : "var(--amber-light)" }}>{dir === "out" ? `+${b.total} out` : `−${b.total} back`}</span>}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", fontFamily: "var(--mono)" }}>
                    BOL {b.no || "—"} · {b.lines.map((l) => `${l.item}×${l.pallets}`).join("  ") || "no parts"}
                  </div>
                  {early && <div style={{ ...small, marginTop: 4 }}>Dated before the pallet list, so it's already in that count. Adding it keeps it in the history only.</div>}
                  {warns.map((w, i) => <div key={i} style={{ fontSize: 12, color: "var(--amber-light)", marginTop: 4 }}>⚠ {w}</div>)}
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: "auto", paddingTop: 8 }}>
                    <button style={btn()} onClick={() => skip(b.key)}>Skip</button>
                    <button style={btn("go")} disabled={!ready(b)} onClick={() => add([b.key])}>Add</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {history.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, color: "var(--text-secondary)" }}>BOLs added ({history.length})</summary>
          <table style={{ fontSize: 12, marginTop: 6 }}>
            <thead><tr style={{ color: "var(--text-muted)" }}><th style={{ padding: 4 }}>Date</th><th style={{ padding: 4 }}>BOL</th><th style={{ padding: 4 }}>Route</th><th style={{ padding: 4 }}>Pallets</th><th style={{ padding: 4 }}></th></tr></thead>
            <tbody>
              {history.map(([id, b]) => {
                const counts = bolCounts(b, base);
                return (
                  <tr key={id} style={{ borderTop: "1px solid var(--border)", opacity: counts ? 1 : 0.5 }}>
                    <td style={{ padding: 4 }}>{fmt(b.date)}</td>
                    <td style={{ padding: 4, fontFamily: "var(--mono)" }}>{b.no || "—"}</td>
                    <td style={{ padding: 4 }}>{b.from} → {b.to}{counts ? "" : " (before list)"}</td>
                    <td style={{ padding: 4, color: b.to === "MAIN" ? "var(--amber-light)" : "var(--green-light)" }}>{b.to === "MAIN" ? "−" : "+"}{b.total}</td>
                    <td style={{ padding: 4, textAlign: "right" }}><button style={{ ...btn(), padding: "1px 8px" }} onClick={() => remove(id)} title="Remove this BOL from the count">×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
