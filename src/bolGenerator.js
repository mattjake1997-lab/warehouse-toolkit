import {
  Document,
  Packer,
  Table,
  TableRow,
  TableCell,
  Paragraph,
  TextRun,
  WidthType,
  VerticalAlign,
  AlignmentType,
  BorderStyle,
  ImageRun,
  ShadingType,
  HeightRule,
  TableLayoutType,
} from "docx";
import { signatureForBol } from "./signature.jsx";
import { saveAs } from "file-saver";
import { sites } from "./settings.js";

// ---------------------------------------------------------------------------
// Known warehouse addresses — used to fill Ship From / Ship To automatically.
// ---------------------------------------------------------------------------
// From the settings file: each site's name and address. The main warehouse is stored under MAIN.
const WAREHOUSE_ADDRESSES = Object.fromEntries(
  sites.map((s) => [s.main ? "MAIN" : s.code, [s.bolName || s.code, s.address || ""].filter(Boolean).join("\n")])
);

const THIN_BORDER = { style: BorderStyle.SINGLE, size: 2, color: "000000" };
const CELL_BORDERS = {
  top: THIN_BORDER,
  bottom: THIN_BORDER,
  left: THIN_BORDER,
  right: THIN_BORDER,
};

function labelCell(label, opts = {}) {
  return new TableCell({
    borders: CELL_BORDERS,
    width: opts.width,
    columnSpan: opts.columnSpan,
    rowSpan: opts.rowSpan,
    verticalAlign: VerticalAlign.TOP,
    children: [
      new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 18 })] }),
    ],
  });
}

function valueCell(text, opts = {}) {
  const lines = String(text ?? "").split("\n");
  return new TableCell({
    borders: CELL_BORDERS,
    width: opts.width,
    columnSpan: opts.columnSpan,
    rowSpan: opts.rowSpan,
    verticalAlign: VerticalAlign.TOP,
    children: lines.map(
      (line) => new Paragraph({ children: [new TextRun({ text: line, size: 20 })] })
    ),
  });
}

const fmtNum = (n) => Number(n).toLocaleString("en-US");

// Same as labeledValueCell, but the value sits on its own line in large bold
// type — used for the BOL number and carrier name so they can be read at a
// glance on the printed page.
function labeledBigValueCell(label, value, opts = {}) {
  return new TableCell({
    borders: CELL_BORDERS,
    width: opts.width,
    columnSpan: opts.columnSpan,
    rowSpan: opts.rowSpan,
    verticalAlign: VerticalAlign.TOP,
    children: [
      new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 18 })] }),
      new Paragraph({ children: [new TextRun({ text: String(value ?? ""), bold: true, size: 40 })] }),
    ],
  });
}

function labeledValueCell(label, value, opts = {}) {
  return new TableCell({
    borders: CELL_BORDERS,
    width: opts.width,
    columnSpan: opts.columnSpan,
    rowSpan: opts.rowSpan,
    verticalAlign: VerticalAlign.TOP,
    children: [
      new Paragraph({
        children: [
          new TextRun({ text: `${label} `, bold: true, size: 18 }),
          new TextRun({ text: String(value ?? ""), size: 20 }),
        ],
      }),
    ],
  });
}

// Carrier is set by which warehouse the load comes from (settings file: each site's "carrier").
const CARRIER_BY_WAREHOUSE = Object.fromEntries(sites.filter((s) => s.carrier).map((s) => [s.code, s.carrier]));

export function carrierForWarehouse(warehouse) {
  return CARRIER_BY_WAREHOUSE[warehouse] || "";
}

/**
 * Generates a BOL number from today's date plus the last 3 digits of the
 * first 1-2 line items on the load — e.g. Aug 12, 2026 with items 100153
 * and 100092 on the load produces "81226153092"
 * (month "8" + day "12" + year "26" + "153" + "092").
 */
export function generateBolNumber(lineItems, date = new Date()) {
  const month = date.getMonth() + 1; // no leading zero, matches the example
  const day = String(date.getDate()).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);
  const datePart = `${month}${day}${year}`;
  const itemDigits = (lineItems || [])
    .slice(0, 2)
    .map((li) => String(li.item).slice(-3))
    .join("");
  return `${datePart}${itemDigits}`;
}

/**
 * Builds a shippable Bill of Lading document (see generateBOL to download it), laid out like the
 * standard short-form BOL: Ship From / Ship To / Third Party on the left, BOL number / carrier / SCAC on the right,
 * Customer Order Information, Carrier Information, then the signature blocks. Every table has fixed column
 * widths on a US Letter page, so it prints on one page the same way every time without fixing it in Word.
 *
 * @param {Object} params
 * @param {string} params.warehouse - "EAB" | "WSI" | "WS2"
 * @param {Array}  params.lineItems - [{ item, description, skids, weight }]
 * @param {string} params.carrierName
 * @param {string} params.scac
 * @param {string} params.bolNumber
 * @param {string} [params.date] - defaults to today
 * @param {string} [params.specialInstructions] - defaults to standard text
 */
export function buildBolDocument({
  warehouse,
  lineItems,
  carrierName,
  scac,
  bolNumber,
  date,
  specialInstructions,
  signatureName,
  signatureImage,
}) {
  const shipFrom = WAREHOUSE_ADDRESSES[warehouse] || warehouse;
  const shipTo = WAREHOUSE_ADDRESSES.MAIN || "";
  const now = new Date();
  const displayDate = date || `${now.getMonth() + 1}/${now.getDate()}/${String(now.getFullYear()).slice(-2)}`;
  const grandTotal = lineItems.reduce((sum, li) => sum + Number(li.skids || 0), 0);
  const weighed = lineItems.filter((li) => Number(li.weight) > 0);
  const grandWeight = weighed.length ? weighed.reduce((sum, li) => sum + Number(li.weight), 0) : null;
  const instructions = (specialInstructions || "(deliver between 8-3)").replace(/^Special Instructions:\s*/i, "");

  // ---- building blocks -------------------------------------------------------
  const FONT = "Arial";
  const W = 10800; // printable width in twips (8.5" page, 0.5" margins)
  const GREY = "E6E6E6";
  const B = { style: BorderStyle.SINGLE, size: 4, color: "808080" };
  const ALL = { top: B, bottom: B, left: B, right: B };
  const NONE_B = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const NONE = { top: NONE_B, bottom: NONE_B, left: NONE_B, right: NONE_B };
  const run = (text, o = {}) => new TextRun({ text: String(text ?? ""), font: FONT, size: o.size || 16, bold: o.bold, italics: o.italics, color: o.color });
  const para = (runs, o = {}) => new Paragraph({ alignment: o.align, spacing: { before: 0, after: o.after || 0, line: o.line }, children: Array.isArray(runs) ? runs : [runs] });
  const lines = (text, o = {}) => String(text ?? "").split("\n").map((l) => para(run(l, o), o));
  const cell = (children, o = {}) => new TableCell({
    borders: o.borders || ALL,
    width: { size: o.w, type: WidthType.DXA },
    columnSpan: o.span, rowSpan: o.rows,
    verticalAlign: o.v || VerticalAlign.TOP,
    shading: o.fill ? { type: ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined,
    margins: { top: 30, bottom: 30, left: 80, right: 80 },
    children: Array.isArray(children) ? children : [children],
  });
  const head = (text, w, o = {}) => cell(para(run(text, { bold: true, size: o.size || 15 }), { align: AlignmentType.CENTER }), { w, fill: GREY, span: o.span, v: VerticalAlign.CENTER });
  const row = (cells, h) => new TableRow({ cantSplit: true, height: h ? { value: h, rule: HeightRule.ATLEAST } : undefined, children: cells });
  const table = (widths, rows, o = {}) => new Table({ layout: TableLayoutType.FIXED, width: { size: W, type: WidthType.DXA }, columnWidths: widths, borders: o.borders, rows });
  const box = "☐ ";
  const gap = (n = 80) => new Paragraph({ spacing: { before: 0, after: 0 }, children: [run("", { size: n / 10 })] });

  // ---- title line ------------------------------------------------------------
  const title = table([2400, 6000, 2400], [row([
    cell(para(run(`Date ${displayDate}`, { size: 18 })), { w: 2400, borders: NONE }),
    cell(para(run("BILL OF LADING – SHORT FORM – NOT NEGOTIABLE", { bold: true, size: 20 }), { align: AlignmentType.CENTER }), { w: 6000, borders: NONE }),
    cell(para(run("Page 1 of 1", { size: 18 }), { align: AlignmentType.RIGHT }), { w: 2400, borders: NONE }),
  ])], { borders: NONE });

  // ---- ship from / to, BOL number, carrier, SCAC -----------------------------
  const L = 5800, R = 5000;
  const [fromName, ...fromAddr] = shipFrom.split("\n");
  const [toName, ...toAddr] = shipTo.split("\n");
  const addr = (name, rest) => [para(run(name, { bold: true, size: 22 })), ...rest.join("\n").split(/\n|, (?=Building)/).map((l) => para(run(l, { size: 22 })))];
  const big = (label, value) => [para(run(label, { bold: true, size: 15 })), para(run(" ", { size: 8 })), para(run(value, { bold: true, size: 40 }), { align: AlignmentType.CENTER })];
  const top = table([L, R], [
    row([head("SHIP FROM", L), cell(big("Bill of Lading Number:", bolNumber), { w: R, rows: 2 })]),
    row([cell(addr(fromName, fromAddr), { w: L })], 1150),
    row([head("SHIP TO", L), cell(big("Carrier Name:", carrierName || ""), { w: R, rows: 2 })]),
    row([cell(addr(toName, toAddr), { w: L })], 950),
    row([head("THIRD PARTY FREIGHT CHARGES BILL TO", L), cell([para(run("SCAC: ", { bold: true, size: 15 })), para(run(scac || "", { size: 20 })), para(run("BAR CODE SPACE", { bold: true, size: 20, color: "BFBFBF" }), { align: AlignmentType.CENTER })], { w: R, rows: 2 })]),
    row([cell(para(run("")), { w: L })], 420),
    row([cell(para([run("Special Instructions: ", { size: 15 }), run(instructions, { size: 18 })]), { w: L, rows: 2 }), cell(para(run("")), { w: R })], 200),
    row([cell(para(run(box + "Master bill of lading with attached underlying bills of lading.", { size: 15 })), { w: R, v: VerticalAlign.CENTER })], 360),
  ]);

  // ---- customer order information --------------------------------------------
  const C = [4300, 1100, 1100, 550, 550, 3200];
  const many = lineItems.length > 9;
  const isz = many ? 15 : 17;
  const orderRows = lineItems.map((li) => row([
    cell(para([run(li.item, { bold: true, size: isz + 1 }), run(li.description ? `  ${li.description}` : "", { size: isz - 2, color: "404040" })]), { w: C[0] }),
    cell(para(run(li.skids, { size: isz + 1 }), { align: AlignmentType.CENTER }), { w: C[1] }),
    cell(para(run(Number(li.weight) > 0 ? fmtNum(li.weight) : "", { size: isz + 1 }), { align: AlignmentType.CENTER }), { w: C[2] }),
    cell(para(run("Y", { size: isz }), { align: AlignmentType.CENTER }), { w: C[3] }),
    cell(para(run("N", { size: isz }), { align: AlignmentType.CENTER }), { w: C[4] }),
    cell(para(run("")), { w: C[5] }),
  ], many ? 260 : 330));
  for (let i = lineItems.length; i < 4; i++) orderRows.push(row([C[0], C[1], C[2], C[3], C[4], C[5]].map((w) => cell(para(run("")), { w })), 330));
  const order = table(C, [
    row([head("CUSTOMER ORDER INFORMATION", W, { span: 6, size: 16 })]),
    row([
      cell(para(run("Customer Order Number", { bold: true, size: 15 })), { w: C[0], v: VerticalAlign.CENTER }),
      cell(para(run("# of Pallets", { bold: true, size: 15 }), { align: AlignmentType.CENTER }), { w: C[1], v: VerticalAlign.CENTER }),
      cell(para(run("Weight", { bold: true, size: 15 }), { align: AlignmentType.CENTER }), { w: C[2], v: VerticalAlign.CENTER }),
      cell(para(run("Pallet/Slip (circle one)", { bold: true, size: 14 }), { align: AlignmentType.CENTER }), { w: C[3] + C[4], span: 2, v: VerticalAlign.CENTER }),
      cell(para(run("Additional Shipper Information", { bold: true, size: 15 })), { w: C[5], v: VerticalAlign.CENTER }),
    ]),
    ...orderRows,
    row([
      cell(para(run("Grand Total", { bold: true, size: 18 })), { w: C[0], v: VerticalAlign.CENTER }),
      cell(para(run(grandTotal, { bold: true, size: 18 }), { align: AlignmentType.CENTER }), { w: C[1], v: VerticalAlign.CENTER }),
      cell(para(run(grandWeight != null ? fmtNum(grandWeight) : "", { bold: true, size: 18 }), { align: AlignmentType.CENTER }), { w: C[2], v: VerticalAlign.CENTER }),
      cell(para(run("")), { w: C[3] + C[4] + C[5], span: 3, fill: GREY }),
    ], 360),
  ]);

  // ---- carrier information ---------------------------------------------------
  const K = [850, 850, 700, 800, 1000, 550, 4450, 800, 800];
  const ctr = (t, o = {}) => para(run(t, { size: o.size || 15, bold: o.bold }), { align: AlignmentType.CENTER });
  const carrier = table(K, [
    row([head("CARRIER INFORMATION", W, { span: 9, size: 16 })]),
    row([
      cell(ctr("Handling Unit", { bold: true, size: 16 }), { w: K[0] + K[1], span: 2 }),
      cell(ctr("Package", { bold: true, size: 16 }), { w: K[2] + K[3], span: 2 }),
      cell(para(run("")), { w: K[4] + K[5] + K[6], span: 3 }),
      cell(ctr("LTL Only", { bold: true, size: 16 }), { w: K[7] + K[8], span: 2 }),
    ]),
    row([
      cell(ctr("Qty"), { w: K[0] }), cell(ctr("Type"), { w: K[1] }), cell(ctr("Qty"), { w: K[2] }), cell(ctr("Type"), { w: K[3] }),
      cell(ctr("Weight"), { w: K[4] }), cell(ctr("HM (X)"), { w: K[5] }),
      cell([para(run("Commodity Description", { bold: true, size: 16 })), para(run("Commodities requiring special or additional care or attention in handling or stowing must be so marked and packaged as to ensure safe transportation with ordinary care. See Section 2(e) of NMFC item 360", { size: 11 }))], { w: K[6] }),
      cell(ctr("NMFC No."), { w: K[7] }), cell(ctr("Class"), { w: K[8] }),
    ]),
    row([
      cell(ctr(grandTotal, { size: 18 }), { w: K[0], v: VerticalAlign.CENTER }), cell(ctr("Skids", { size: 18 }), { w: K[1], v: VerticalAlign.CENTER }),
      cell(ctr(grandTotal, { size: 18 }), { w: K[2], v: VerticalAlign.CENTER }), cell(ctr("Skids", { size: 18 }), { w: K[3], v: VerticalAlign.CENTER }),
      cell(ctr(grandWeight != null ? fmtNum(grandWeight) : "", { size: 18 }), { w: K[4], v: VerticalAlign.CENTER }), cell(para(run("")), { w: K[5] }),
      cell(para(run("Electrical Equipment", { size: 18 })), { w: K[6], v: VerticalAlign.CENTER }), cell(para(run("")), { w: K[7] }), cell(para(run("")), { w: K[8] }),
    ], 380),
    row(K.map((w) => cell(para(run("")), { w })), 300),
  ]);

  // ---- value / COD -----------------------------------------------------------
  const cod = table([6000, 4800], [row([
    cell(para(run("Where the rate is dependent on value, shippers are required to state specifically in writing the agreed or declared value of the property as follows: “The agreed or declared value of the property is specifically stated by the shipper to be not exceeding ______________ per ______________.”", { size: 13 })), { w: 6000, borders: NONE }),
    cell([para([run("COD Amount: $ ", { bold: true, size: 18 }), run("______________________", { size: 18 })]), para(run(`Fee terms:   Collect ${box}   Prepaid ${box}`, { size: 16 })), para(run(`Customer check acceptable ${box}`, { size: 16 }))], { w: 4800, borders: NONE }),
  ])], { borders: NONE });

  // ---- signatures ------------------------------------------------------------
  const S = [3700, 1300, 2300, 3500];
  const sig = signatureImage
    ? para([new ImageRun({ type: "png", data: signatureImage.data, transformation: { width: Math.round(signatureImage.width * 0.8), height: Math.round(signatureImage.height * 0.8) } })])
    : para(run(" ", { size: 30 }));
  const sign = table(S, [
    row([cell(para(run("Note: Liability limitation for loss or damage in this shipment may be applicable. See 49 USC § 14706(c)(1)(A) and (B).", { bold: true, size: 16 }), { align: AlignmentType.CENTER }), { w: W, span: 4, v: VerticalAlign.CENTER })]),
    row([
      cell(para(run("Received, subject to individually determined rates or contracts that have been agreed upon in writing between the carrier and shipper, if applicable, otherwise to the rates, classifications, and rules that have been established by the carrier and are available to the shipper, on request, and to all applicable state and federal regulations.", { size: 12 })), { w: S[0] + S[1], span: 2 }),
      cell([para(run("The carrier shall not make delivery of this shipment without payment of charges and all other lawful fees.", { size: 16 })), para([run("Shipper Signature ", { bold: true, size: 16 }), run("________________________________", { size: 16 })])], { w: S[2] + S[3], span: 2 }),
    ]),
    row([
      cell([para(run("Shipper Signature/Date", { bold: true, size: 17 })), sig,
        para(run(signatureName ? `${signatureName}   ${displayDate}` : "________________________________", { size: 16 })),
        para(run("This is to certify that the above-named materials are properly classified, packaged, marked, and labeled, and are in proper condition for transportation according to the applicable regulations of the DOT.", { size: 12 }))], { w: S[0] }),
      cell([para(run("Trailer Loaded:", { bold: true, size: 17 })), para(run(box + "By shipper", { size: 16 })), para(run(box + "By driver", { size: 16 }))], { w: S[1] }),
      cell([para(run("Freight Counted:", { bold: true, size: 17 })), para(run(box + "By shipper", { size: 16 })), para(run(box + "By driver/pallets said to contain", { size: 16 })), para(run(box + "By driver/pieces", { size: 16 }))], { w: S[2] }),
      cell([para(run("Carrier Signature/Pickup Date", { bold: true, size: 17 })), para(run(" ", { size: 30 })), para(run("________________________________", { size: 16 })),
        para(run("Carrier acknowledges receipt of packages and required placards. Carrier certifies emergency response information was made available and/or carrier has the DOT emergency response guidebook or equivalent documentation in the vehicle. Property described above is received in good order, except as noted.", { size: 12 }))], { w: S[3] }),
    ], 1500),
  ]);

  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 16 } } } },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 600, bottom: 600, left: 720, right: 720 } } },
      children: [title, gap(60), top, order, carrier, gap(60), cod, gap(60), sign],
    }],
  });
  return doc;
}

/** Builds the Bill of Lading and downloads it as a .docx. Same params as buildBolDocument. */
export async function generateBOL(params) {
  let signatureImage = null;
  try { signatureImage = params.signatureName ? await signatureForBol(params.signatureName) : null; } catch { signatureImage = null; }
  const doc = buildBolDocument({ ...params, signatureImage });
  const blob = await Packer.toBlob(doc);
  const filename = `BOL_${params.warehouse}_${params.bolNumber || "draft"}.docx`;
  saveAs(blob, filename);
}
