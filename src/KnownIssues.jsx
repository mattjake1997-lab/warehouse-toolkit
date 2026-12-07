import React, { useState, useEffect } from "react";
import TK from "./settings.js";

// Known issues for the off-site audit: things that are off and will stay off for a while (an extra LPN, a pallet
// that's split, a label that's wrong). Saved in the toolkit's data so they carry from one audit to the next.
// During an audit, an exception on the same warehouse + part is marked "Known issue" and stops counting against the %.
export const KNOWN_TYPES = ["Extra LPN", "Missing LPN", "Wrong qty on LPN", "Wrong part on LPN", "Duplicate LPN", "Other"];
export const KNOWN_REASON = "Known issue (on list)";
const LS = "palletAudit.knownIssues";

export function useKnownIssues() {
  // Starts from what's saved; the first time, from the starter list in the settings file (knownIssues).
  const [list, setList] = useState(() => { try { const s = localStorage.getItem(LS); if (s) return JSON.parse(s); } catch { /* none */ } return TK.knownIssues || []; });
  useEffect(() => {
    let off = null, alive = true;
    (async () => {
      try {
        const db = window.toolkitUse && (await window.toolkitUse("db"));
        if (!db || !alive) return;
        off = db.doc("audit/known").onSnapshot((s) => { if (s.exists) setList(s.data().items || []); }, () => {});
      } catch { /* this computer only */ }
    })();
    return () => { alive = false; if (off) off(); };
  }, []);
  const save = async (items) => {
    setList(items);
    try { localStorage.setItem(LS, JSON.stringify(items)); } catch { /* blocked */ }
    try { const db = window.toolkitUse && (await window.toolkitUse("db")); if (db) await db.doc("audit/known").set({ items }); } catch { /* kept here */ }
  };
  return [list, save];
}

// The known issue for one exception line, if any. "match" is false when the list says a different amount off.
export function knownFor(list, wh, part, variance) {
  const k = list.find((x) => x.wh === wh && String(x.part) === String(part));
  if (!k) return null;
  const match = k.off === "" || k.off == null || +k.off === +variance;
  return { ...k, match };
}

const inp = { padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border-mid)", background: "var(--bg-input)", color: "var(--text-primary)", fontSize: 14, outline: "none", width: "100%" };
const th = { padding: "10px 12px", color: "var(--text-muted)", fontWeight: 700, fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em", textAlign: "left" };
const td = { padding: "10px 12px", fontSize: 14, borderTop: "1px solid var(--border)" };
const blank = { wh: "WSI", part: "", lpn: "", type: "Extra LPN", off: "", note: "" };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export default function KnownIssues({ list, onSave, draft, onDraftUsed }) {
  const [f, setF] = useState(blank);
  useEffect(() => { if (draft) { setF({ ...blank, ...draft }); onDraftUsed && onDraftUsed(); } }, [draft]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const add = () => {
    if (!f.part.trim()) return;
    const item = { ...f, part: f.part.trim(), lpn: f.lpn.trim(), note: f.note.trim(), off: f.off === "" ? "" : +f.off, added: today(), id: Math.random().toString(36).slice(2) };
    onSave([...list.filter((x) => !(x.wh === item.wh && String(x.part) === item.part)), item]);
    setF(blank);
  };
  const remove = (id) => onSave(list.filter((x) => x.id !== id));
  const sorted = [...list].sort((a, b) => a.wh.localeCompare(b.wh) || String(a.part).localeCompare(String(b.part)));
  const counts = ["EAB", "WSI", "WS2"].map((w) => ({ w, n: list.filter((x) => x.wh === w).length }));

  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 6 }}>Known issues</h2>
        <p style={{ fontSize: 15, color: "var(--text-secondary)" }}>
          Things that are off and won't change soon. Saved between audits. In an audit, an exception on the same warehouse and part is marked
          {" "}<b>{KNOWN_REASON}</b> and doesn't count against the %. If you fill in <b>Off by</b>, it only matches when the variance is that amount.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14, marginBottom: 20 }}>
        {counts.map((c) => (
          <div key={c.w} style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", padding: 16, textAlign: "center" }}>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", fontWeight: 700 }}>{c.w}</div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{c.n}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>known issue{c.n === 1 ? "" : "s"}</div>
          </div>
        ))}
      </div>

      <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", padding: 18, marginBottom: 20 }}>
        <div style={{ display: "grid", gridTemplateColumns: "90px 1fr 1fr 1fr 90px", gap: 10, marginBottom: 10 }}>
          <label style={{ fontSize: 12, color: "var(--text-muted)" }}>Warehouse<select style={inp} value={f.wh} onChange={set("wh")}>{["EAB", "WSI", "WS2"].map((w) => <option key={w}>{w}</option>)}</select></label>
          <label style={{ fontSize: 12, color: "var(--text-muted)" }}>Part number<input style={inp} value={f.part} onChange={set("part")} placeholder="117627" /></label>
          <label style={{ fontSize: 12, color: "var(--text-muted)" }}>LPN(s) (optional)<input style={inp} value={f.lpn} onChange={set("lpn")} placeholder="LPN numbers" /></label>
          <label style={{ fontSize: 12, color: "var(--text-muted)" }}>What's wrong<select style={inp} value={f.type} onChange={set("type")}>{KNOWN_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label style={{ fontSize: 12, color: "var(--text-muted)" }}>Off by<input style={inp} type="number" value={f.off} onChange={set("off")} placeholder="+1" /></label>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <input style={inp} value={f.note} onChange={set("note")} placeholder="Note: what happened, who knows about it" onKeyDown={(e) => e.key === "Enter" && add()} />
          <button onClick={add} disabled={!f.part.trim()} style={{ padding: "7px 22px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#000", fontWeight: 700, fontSize: 14, opacity: f.part.trim() ? 1 : 0.4, whiteSpace: "nowrap" }}>Add</button>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>No known issues yet. Add one above, or click <b>+ Known</b> on a row in Exceptions.</div>
      ) : (
        <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", overflowX: "auto" }}>
          <table>
            <thead><tr>{["Warehouse", "Part", "LPN(s)", "What's wrong", "Off by", "Note", "Added", ""].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {sorted.map((k) => (
                <tr key={k.id}>
                  <td style={td}><b>{k.wh}</b></td>
                  <td style={{ ...td, fontFamily: "var(--mono)" }}>{k.part}</td>
                  <td style={{ ...td, fontFamily: "var(--mono)", fontSize: 12 }}>{k.lpn || "—"}</td>
                  <td style={td}>{k.type}</td>
                  <td style={{ ...td, fontFamily: "var(--mono)" }}>{k.off === "" || k.off == null ? "any" : (k.off > 0 ? "+" : "") + k.off}</td>
                  <td style={{ ...td, color: "var(--text-secondary)" }}>{k.note || "—"}</td>
                  <td style={{ ...td, fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{k.added}</td>
                  <td style={{ ...td, textAlign: "right" }}><button onClick={() => remove(k.id)} title="Fixed, take it off the list" style={{ whiteSpace: "nowrap", padding: "2px 10px", borderRadius: 6, border: "1px solid var(--border-mid)", background: "transparent", color: "var(--text-secondary)" }}>Fixed ×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
