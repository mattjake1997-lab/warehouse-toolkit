import React, { useState, useEffect, useRef } from "react";

// The email asking a warehouse to schedule a load, written from a BOL.
// Site names come from the settings file: emailName ("WSI Gateway"), else the short code.
export function loadEmailText(record, TK) {
  const sites = TK.sites || [];
  const nameOf = (code) => {
    const s = sites.find((x) => x.code === code);
    return (s && (s.emailName || s.short || s.bolName)) || code;
  };
  const main = sites.find((s) => s.main);
  const to = (main && (main.emailName || main.short || main.bolName)) || "Metronet";
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : "Good afternoon";
  const notes = (TK.emailNotes || {});
  const lines = (record.items || []).map((it) => {
    const n = +it.skids || 0;
    const note = notes[String(it.item)] ? ` ${notes[String(it.item)]}` : "";
    return `${it.item} - ${n} ${n === 1 ? "Skid" : "Skids"}${note}`;
  });
  const from = nameOf(record.warehouse);
  return {
    subject: `Load from ${from} to ${to} (BOL ${record.bolNumber})`,
    body: `${hello}, Could we get on the schedule for a load going from ${from} to ${to}?\nWhat we are needing is:\n${lines.join("\n")}\n\nTotal: ${record.totalSkids} skids\nBOL # ${record.bolNumber}`,
  };
}

const btn = (go) => ({
  padding: "6px 14px", borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: "pointer", textDecoration: "none",
  border: `1px solid ${go ? "var(--accent)" : "var(--border-mid)"}`,
  background: go ? "var(--accent)" : "transparent",
  color: go ? "#000" : "var(--text-secondary)",
});

export default function LoadEmail({ record, TK, onClose }) {
  const first = loadEmailText(record, TK);
  const [subject, setSubject] = useState(first.subject);
  const [body, setBody] = useState(first.body);
  const [copied, setCopied] = useState("");
  const ref = useRef(null);
  useEffect(() => { const t = loadEmailText(record, TK); setSubject(t.subject); setBody(t.body); setCopied(""); }, [record]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(body); }
    catch { ref.current.select(); document.execCommand("copy"); }
    setCopied("Copied. Paste it into your email.");
  };
  const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div style={{ background: "var(--bg-card)", border: "1px solid var(--accent)", borderRadius: 12, padding: "1rem 1.25rem", marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Email for {record.warehouse} · BOL {record.bolNumber}</p>
        <button style={btn()} onClick={onClose} aria-label="Close the email">✕</button>
      </div>
      <input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"
        style={{ width: "100%", marginBottom: 8, padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border-mid)", background: "var(--bg-input)", color: "var(--text-primary)", fontSize: 13 }} />
      <textarea ref={ref} value={body} onChange={(e) => { setBody(e.target.value); setCopied(""); }} rows={Math.min(18, body.split("\n").length + 1)} aria-label="Email text"
        style={{ width: "100%", padding: "8px 10px", borderRadius: 6, border: "1px solid var(--border-mid)", background: "var(--bg-input)", color: "var(--text-primary)", fontSize: 14, lineHeight: 1.5, fontFamily: "inherit", resize: "vertical" }} />
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        <button style={btn(true)} onClick={copy}>Copy text</button>
        <a style={btn()} href={mailto} target="_blank" rel="noreferrer">Open in email</a>
        <span style={{ fontSize: 12, color: copied ? "var(--green-light)" : "var(--text-muted)" }}>
          {copied || "Type any notes right in the text (like \"Last of the Bad Channel\") before you send it."}
        </span>
      </div>
    </div>
  );
}
