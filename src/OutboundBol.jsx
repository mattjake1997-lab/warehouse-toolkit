import React, { useState, useMemo } from "react";
import { generateBOL, generateBolNumber, carrierForWarehouse } from "./bolGenerator";
import { estimateWeight } from "./weightLookup";

// A BOL for a truck leaving Metronet for an off-site warehouse: type the parts and skids, and it fills out the rest.
// These loads don't change what's still needed on the truck builder; they're listed in Load history as "out".
const card = { background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "1rem 1.25rem", marginBottom: 24 };
const cell = { padding: "6px 8px", borderBottom: "1px solid var(--border)", textAlign: "left", fontSize: 13 };
const blank = () => ({ id: Math.random().toString(36).slice(2), item: "", description: "", skids: 1, weight: "", weightTyped: false });
const fmt = (n) => Number(n).toLocaleString("en-US");

export default function OutboundBol({ codes, availability, onMade }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(codes[0] || "");
  const [carrier, setCarrier] = useState(carrierForWarehouse(codes[0] || ""));
  const [rows, setRows] = useState([blank()]);
  const [bolTyped, setBolTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const items = useMemo(() => (availability ? [...availability.entries()].map(([k, e]) => ({ item: k, description: e.description || "" })).sort((a, b) => a.item.localeCompare(b.item)) : []), [availability]);
  const descOf = (it) => availability?.get(String(it).trim())?.description || "";
  const filled = rows.filter((r) => String(r.item).trim() && Number(r.skids) > 0);
  const bolNumber = bolTyped || generateBolNumber(filled);
  const totalSkids = filled.reduce((s, r) => s + Number(r.skids), 0);
  const weighed = filled.filter((r) => Number(r.weight) > 0);
  const totalWeight = weighed.reduce((s, r) => s + Number(r.weight), 0);

  const edit = (id, ch) => setRows((rs) => rs.map((r) => {
    if (r.id !== id) return r;
    const n = { ...r, ...ch };
    if ("item" in ch && !n.description) n.description = descOf(n.item);
    if ("item" in ch && ch.item !== r.item && r.description === descOf(r.item)) n.description = descOf(n.item);
    if (("item" in ch || "skids" in ch) && !n.weightTyped) n.weight = estimateWeight(String(n.item).trim(), Number(n.skids)) || "";
    return n;
  }));
  const pickTo = (c) => { setTo(c); setCarrier(carrierForWarehouse(c)); };

  const make = async () => {
    if (!filled.length || !to) return;
    setBusy(true); setMsg("");
    try {
      const lineItems = filled.map((r) => ({ item: String(r.item).trim(), description: r.description, skids: Number(r.skids), weight: Number(r.weight) || 0 }));
      await generateBOL({ warehouse: to, from: "MAIN", to, lineItems, carrierName: carrier, scac: "", bolNumber });
      const d = new Date();
      onMade({
        date: `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`, timestamp: d.toISOString(), direction: "out",
        warehouse: to, bolNumber, carrierName: carrier, totalSkids, items: lineItems.map((l) => ({ item: l.item, skids: l.skids, weight: l.weight })),
      });
      window.toolkitLog?.("truck", "Outgoing BOL made", { warehouse: to, skids: totalSkids, weight: totalWeight || null });
      setMsg(`BOL ${bolNumber} downloaded: ${totalSkids} skids from Metronet to ${to}.`);
      setRows([blank()]); setBolTyped("");
    } catch (e) { setMsg(`Couldn't make the BOL: ${e.message}`); }
    setBusy(false);
  };

  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Outgoing BOL (Metronet → off-site)</p>
          <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "2px 0 0" }}>For a truck leaving here. Type the parts and skids and it fills out the BOL.</p>
        </div>
        <button onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "Make an outgoing BOL"}</button>
      </div>
      {open && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>Going to:</span>
            {codes.map((c) => (
              <button key={c} onClick={() => pickTo(c)} style={{ fontWeight: 700, borderColor: to === c ? "var(--accent)" : undefined, background: to === c ? "var(--accent)" : undefined, color: to === c ? "#000" : undefined }}>{c}</button>
            ))}
            <span style={{ fontSize: 13, color: "var(--text-secondary)", marginLeft: 12 }}>Carrier:</span>
            <input value={carrier} onChange={(e) => setCarrier(e.target.value)} style={{ width: 160 }} aria-label="Carrier" />
            <span style={{ fontSize: 13, color: "var(--text-secondary)", marginLeft: 12 }}>BOL #:</span>
            <input value={bolNumber} onChange={(e) => setBolTyped(e.target.value)} style={{ width: 150 }} aria-label="BOL number" />
          </div>
          <datalist id="outbound-items">{items.map((o) => <option key={o.item} value={o.item}>{o.description}</option>)}</datalist>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr style={{ color: "var(--text-muted)" }}>
              <th style={{ ...cell, width: 120 }}>Item</th><th style={cell}>Description</th><th style={{ ...cell, width: 90 }}>Skids</th><th style={{ ...cell, width: 110 }}>Weight (lbs)</th><th style={{ ...cell, width: 40 }}></th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={cell}><input list="outbound-items" value={r.item} onChange={(e) => edit(r.id, { item: e.target.value })} placeholder="Item #" style={{ width: "100%" }} aria-label="Item number" /></td>
                  <td style={cell}><input value={r.description} onChange={(e) => edit(r.id, { description: e.target.value })} placeholder="Description" style={{ width: "100%" }} aria-label="Description" /></td>
                  <td style={cell}><input type="number" min="1" value={r.skids} onChange={(e) => edit(r.id, { skids: e.target.value })} style={{ width: "100%" }} aria-label="Skids" /></td>
                  <td style={cell}><input type="number" min="0" value={r.weight} onChange={(e) => edit(r.id, { weight: e.target.value, weightTyped: true })} placeholder="lbs" style={{ width: "100%" }} aria-label="Weight" /></td>
                  <td style={{ ...cell, textAlign: "right" }}>{rows.length > 1 && <button onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} aria-label="Remove">✕</button>}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700 }}>
                <td style={cell}><button onClick={() => setRows((rs) => [...rs, blank()])}>+ Add a part</button></td>
                <td style={{ ...cell, textAlign: "right" }}>Total</td>
                <td style={cell}>{totalSkids} skids</td>
                <td style={cell}>{weighed.length ? `${fmt(totalWeight)} lbs` : "—"}</td>
                <td style={cell}></td>
              </tr>
            </tbody>
          </table>
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
            <button onClick={make} disabled={busy || !filled.length || !to} style={{ background: "var(--accent)", color: "#000", fontWeight: 700, borderColor: "var(--accent)" }}>
              {busy ? "Making…" : `Download outgoing BOL (.docx)`}
            </button>
            <span style={{ fontSize: 12, color: msg.startsWith("Couldn't") ? "var(--red-light, #f06060)" : "var(--green-light)" }}>{msg}</span>
            {!msg && filled.length > weighed.length && <span style={{ fontSize: 12, color: "var(--amber-light)" }}>{filled.length - weighed.length} part{filled.length - weighed.length === 1 ? " has" : "s have"} no weight. Type one in, or it's left blank on the BOL.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
