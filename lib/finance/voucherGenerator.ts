import ExcelJS from "exceljs";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { XLSX_MIME_TYPE } from "../exports/excelCompiler.ts";
import {
  calculateClaimTotals,
  FINANCE_CATEGORIES,
  formatInrAscii,
  paiseToRupeesNumber,
  type FinanceLineItem,
} from "./claimCalculator.ts";

export interface FinanceVoucherSpec {
  claimId: string;
  claimantName: string;
  claimantEmail: string;
  role: string;
  meetingName: string;
  meetingDates: string;
  city: string;
  items: FinanceLineItem[];
  receiptBinaries?: Array<{
    index: number;
    buffer: Buffer;
    mimeType: string;
  }>;
  nowMs?: number;
}

export interface FinanceVoucherPack {
  pdfBuffer: Buffer;
  pdfFilename: string;
  pdfMimeType: string;
  pdfPageCount: number;
  xlsxBuffer: Buffer;
  xlsxFilename: string;
  xlsxMimeType: string;
  totalPaise: number;
  durationMs: number;
}

const NAVY_RGB = rgb(27 / 255, 54 / 255, 93 / 255);
const SLATE_BG = rgb(0.957, 0.969, 0.98);
const BORDER_RGB = rgb(0.796, 0.835, 0.882);
const TEXT_RGB = rgb(0.059, 0.09, 0.165);
const MUTED_RGB = rgb(0.28, 0.33, 0.41);

function formatIstDate(nowMs: number): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  return `${ist.toISOString().slice(0, 10)} ${ist.toISOString().slice(11, 16)} IST`;
}

function pdfSafeAscii(raw: string): string {
  // Standard Helvetica in pdf-lib uses WinAnsi encoding — strip non-Latin chars safely
  return String(raw || "")
    .replace(/₹/g, "INR ")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapText(text: string, maxChars: number): string[] {
  const words = pdfSafeAscii(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = (cur + " " + w).trim();
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Pure-JS A4 Portrait Print-Ready Finance Claim Voucher PDF + Stitched Receipt Annexures.
 * Zero LibreOffice, zero Chrome/Puppeteer, zero temp files on disk.
 */
export async function generateFinanceVoucherPdf(
  spec: FinanceVoucherSpec
): Promise<{ buffer: Buffer; pageCount: number }> {
  const nowMs = spec.nowMs ?? Date.now();
  const totals = calculateClaimTotals(spec.items);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const A4_W = 595.28;
  const A4_H = 841.89;
  const MARGIN = 36;

  // PAGE 1: Cover Voucher
  const p1 = pdf.addPage([A4_W, A4_H]);
  p1.drawRectangle({ x: 0, y: A4_H - 72, width: A4_W, height: 72, color: NAVY_RGB });
  p1.drawText("ALLIANCE INDIA  |  SAMADHAAN HHXR", {
    x: MARGIN,
    y: A4_H - 30,
    size: 9,
    font: fontBold,
    color: rgb(0.75, 0.85, 0.95),
  });
  p1.drawText("MEETING TRAVEL & STATIONERY EXPENSE CLAIM VOUCHER", {
    x: MARGIN,
    y: A4_H - 52,
    size: 13.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  // Metadata grid
  const metaY = A4_H - 92;
  p1.drawRectangle({
    x: MARGIN,
    y: metaY - 68,
    width: A4_W - MARGIN * 2,
    height: 68,
    color: SLATE_BG,
    borderColor: BORDER_RGB,
    borderWidth: 0.75,
  });
  const drawMeta = (label: string, val: string, x: number, y: number) => {
    p1.drawText(label, { x, y, size: 7.5, font: fontBold, color: MUTED_RGB });
    p1.drawText(pdfSafeAscii(val).slice(0, 42), { x, y: y - 11, size: 9, font, color: TEXT_RGB });
  };
  drawMeta("CLAIM ID", spec.claimId, MARGIN + 10, metaY - 14);
  drawMeta("CLAIMANT", `${spec.claimantName} (${spec.role})`, MARGIN + 160, metaY - 14);
  drawMeta("SUBMISSION (IST)", formatIstDate(nowMs), MARGIN + 370, metaY - 14);
  drawMeta("MEETING / EVENT", spec.meetingName, MARGIN + 10, metaY - 42);
  drawMeta("DATES", spec.meetingDates, MARGIN + 225, metaY - 42);
  drawMeta("CITY / LOCATION", spec.city, MARGIN + 370, metaY - 42);

  // Itemized Expense Table
  let y = metaY - 90;
  const cols = [
    { label: "#", x: MARGIN, w: 24 },
    { label: "Date", x: MARGIN + 24, w: 62 },
    { label: "Bill No.", x: MARGIN + 86, w: 62 },
    { label: "Vendor", x: MARGIN + 148, w: 120 },
    { label: "Category", x: MARGIN + 268, w: 78 },
    { label: "Base", x: MARGIN + 346, w: 58 },
    { label: "GST", x: MARGIN + 404, w: 50 },
    { label: "Total (INR)", x: MARGIN + 454, w: 69 },
  ];
  p1.drawRectangle({ x: MARGIN, y: y - 18, width: A4_W - MARGIN * 2, height: 18, color: NAVY_RGB });
  for (const c of cols) {
    p1.drawText(c.label, { x: c.x + 3, y: y - 12, size: 7.5, font: fontBold, color: rgb(1, 1, 1) });
  }
  y -= 18;

  spec.items.slice(0, 15).forEach((item, idx) => {
    const rowH = 18;
    if (idx % 2 === 1) {
      p1.drawRectangle({ x: MARGIN, y: y - rowH, width: A4_W - MARGIN * 2, height: rowH, color: SLATE_BG });
    }
    p1.drawLine({ start: { x: MARGIN, y: y - rowH }, end: { x: A4_W - MARGIN, y: y - rowH }, thickness: 0.4, color: BORDER_RGB });
    const vals = [
      String(item.index),
      item.billDate || "-",
      pdfSafeAscii(item.billNo || "-").slice(0, 11),
      pdfSafeAscii(item.vendor).slice(0, 22),
      item.category.slice(0, 14),
      (item.baseAmountPaise / 100).toFixed(2),
      (item.gstAmountPaise / 100).toFixed(2),
      (item.totalAmountPaise / 100).toFixed(2),
    ];
    cols.forEach((c, ci) => {
      p1.drawText(vals[ci] || "", {
        x: c.x + 3,
        y: y - 12,
        size: 7.5,
        font: ci === 7 ? fontBold : font,
        color: TEXT_RGB,
      });
    });
    y -= rowH;
  });

  // Totals strip + Category Subtotals
  y -= 16;
  const catText = FINANCE_CATEGORIES.filter((c) => totals.byCategoryPaise[c] > 0)
    .map((c) => `${c}: ${formatInrAscii(totals.byCategoryPaise[c])}`)
    .join("   |   ");
  if (catText) {
    for (const ln of wrapText(`Subtotals — ${catText}`, 95)) {
      p1.drawText(ln, { x: MARGIN, y, size: 7.5, font, color: MUTED_RGB });
      y -= 11;
    }
  }

  y -= 6;
  p1.drawRectangle({
    x: MARGIN,
    y: y - 40,
    width: A4_W - MARGIN * 2,
    height: 40,
    color: rgb(0.902, 0.929, 0.961),
    borderColor: NAVY_RGB,
    borderWidth: 1,
  });
  p1.drawText(`GRAND TOTAL: ${formatInrAscii(totals.grandTotalPaise)}`, {
    x: MARGIN + 12,
    y: y - 16,
    size: 12,
    font: fontBold,
    color: NAVY_RGB,
  });
  const wordsLines = wrapText(totals.grandTotalWords, 92);
  p1.drawText(wordsLines[0] || "", {
    x: MARGIN + 12,
    y: y - 31,
    size: 8.5,
    font,
    color: TEXT_RGB,
  });

  // Signature Footer Block
  const sigY = 82;
  const sigCols = [
    { label: "Claimant Signature & Date", x: MARGIN },
    { label: "Program Manager Approval", x: MARGIN + 185 },
    { label: "Finance Verification", x: MARGIN + 370 },
  ];
  for (const s of sigCols) {
    p1.drawLine({ start: { x: s.x, y: sigY + 18 }, end: { x: s.x + 150, y: sigY + 18 }, thickness: 0.75, color: MUTED_RGB });
    p1.drawText(s.label, { x: s.x, y: sigY + 5, size: 8, font: fontBold, color: MUTED_RGB });
  }
  p1.drawText(`Email: ${pdfSafeAscii(spec.claimantEmail)}   |   Receipts attached as Annexures`, {
    x: MARGIN,
    y: 36,
    size: 7.5,
    font,
    color: MUTED_RGB,
  });

  // PAGES 2..N: Stitched Receipt Annexures
  const binMap = new Map<number, { buffer: Buffer; mimeType: string }>();
  for (const b of spec.receiptBinaries || []) {
    binMap.set(b.index, { buffer: b.buffer, mimeType: b.mimeType.toLowerCase() });
  }

  for (const item of spec.items) {
    const bin = binMap.get(item.index);
    if (!bin) continue;
    const stamp = `Annexure #${item.index}  |  ${pdfSafeAscii(item.vendor)}  |  Bill: ${pdfSafeAscii(item.billNo || "-")}  |  ${formatInrAscii(item.totalAmountPaise)}  |  ${item.billDate || "-"}`;

    try {
      if (bin.mimeType.includes("pdf")) {
        const srcPdf = await PDFDocument.load(bin.buffer, { ignoreEncryption: true });
        const copied = await pdf.copyPages(srcPdf, srcPdf.getPageIndices());
        for (const cp of copied) {
          cp.drawRectangle({ x: 0, y: cp.getHeight() - 26, width: cp.getWidth(), height: 26, color: NAVY_RGB });
          cp.drawText(stamp.slice(0, 95), { x: 18, y: cp.getHeight() - 17, size: 8, font: fontBold, color: rgb(1, 1, 1) });
          pdf.addPage(cp);
        }
      } else if (bin.mimeType.includes("png") || bin.mimeType.includes("jpeg") || bin.mimeType.includes("jpg")) {
        const page = pdf.addPage([A4_W, A4_H]);
        page.drawRectangle({ x: 0, y: A4_H - 34, width: A4_W, height: 34, color: NAVY_RGB });
        page.drawText(stamp.slice(0, 95), { x: 24, y: A4_H - 21, size: 8.5, font: fontBold, color: rgb(1, 1, 1) });

        const img = bin.mimeType.includes("png")
          ? await pdf.embedPng(bin.buffer)
          : await pdf.embedJpg(bin.buffer);
        const maxW = A4_W - 64;
        const maxH = A4_H - 90;
        const scale = Math.min(maxW / img.width, maxH / img.height, 1);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        page.drawImage(img, {
          x: (A4_W - drawW) / 2,
          y: A4_H - 54 - drawH,
          width: drawW,
          height: drawH,
        });
      } else {
        throw new Error("Unsupported receipt mimeType");
      }
    } catch {
      const ph = pdf.addPage([A4_W, A4_H]);
      ph.drawRectangle({ x: 0, y: A4_H - 34, width: A4_W, height: 34, color: NAVY_RGB });
      ph.drawText(stamp.slice(0, 95), { x: 24, y: A4_H - 21, size: 8.5, font: fontBold, color: rgb(1, 1, 1) });
      ph.drawText("Receipt preview unavailable for this file format. Original submitted separately.", {
        x: 48,
        y: A4_H / 2,
        size: 11,
        font,
        color: MUTED_RGB,
      });
    }
  }

  const outBytes = await pdf.save();
  return { buffer: Buffer.from(outBytes), pageCount: pdf.getPageCount() };
}

/**
 * Pure-JS 2-tab Excel backup workbook with live `=SUM(...)` formulas.
 */
export async function generateFinanceVoucherExcel(
  spec: FinanceVoucherSpec
): Promise<Buffer> {
  const totals = calculateClaimTotals(spec.items);
  const wb = new ExcelJS.Workbook();
  wb.creator = "SAMADHAAN HHXR Finance";

  const wsSum = wb.addWorksheet("Claim Summary", { views: [{ state: "frozen", ySplit: 2 }] });
  wsSum.addRow(["SAMADHAAN HHXR — Meeting TA & Stationery Claim", spec.claimId]);
  wsSum.addRow(["Category", "Total (INR)"]);
  wsSum.getRow(2).font = { bold: true };
  FINANCE_CATEGORIES.forEach((cat) => {
    const r = wsSum.addRow([cat, paiseToRupeesNumber(totals.byCategoryPaise[cat])]);
    r.getCell(2).numFmt = "#,##0.00";
  });
  const totRow = wsSum.addRow([
    "GRAND TOTAL",
    { formula: "SUM(B3:B8)", result: paiseToRupeesNumber(totals.grandTotalPaise) },
  ]);
  totRow.font = { bold: true };
  totRow.getCell(2).numFmt = "#,##0.00";
  wsSum.getColumn(1).width = 28;
  wsSum.getColumn(2).width = 18;

  const wsItems = wb.addWorksheet("Itemized Bills", { views: [{ state: "frozen", ySplit: 1 }] });
  const hdr = wsItems.addRow(["#", "Date", "Bill No", "Vendor", "Category", "Base (INR)", "GST (INR)", "Total (INR)", "Notes"]);
  hdr.font = { bold: true };
  for (const item of spec.items) {
    const r = wsItems.addRow([
      item.index,
      item.billDate || "",
      item.billNo || "",
      item.vendor,
      item.category,
      paiseToRupeesNumber(item.baseAmountPaise),
      paiseToRupeesNumber(item.gstAmountPaise),
      paiseToRupeesNumber(item.totalAmountPaise),
      item.notes || "",
    ]);
    for (const c of [6, 7, 8]) r.getCell(c).numFmt = "#,##0.00";
  }
  const last = Math.max(2, 1 + spec.items.length);
  const sumRow = wsItems.addRow([
    "",
    "",
    "",
    "TOTAL",
    "",
    spec.items.length > 0 ? { formula: `SUM(F2:F${last})`, result: paiseToRupeesNumber(totals.totalBasePaise) } : 0,
    spec.items.length > 0 ? { formula: `SUM(G2:G${last})`, result: paiseToRupeesNumber(totals.totalGstPaise) } : 0,
    spec.items.length > 0 ? { formula: `SUM(H2:H${last})`, result: paiseToRupeesNumber(totals.grandTotalPaise) } : 0,
    "",
  ]);
  sumRow.font = { bold: true };
  for (const c of [6, 7, 8]) sumRow.getCell(c).numFmt = "#,##0.00";
  wsItems.columns.forEach((col, i) => {
    col.width = i === 3 ? 26 : i === 8 ? 28 : 14;
  });

  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw as ArrayBuffer);
}

export async function buildFinanceVoucherPack(
  spec: FinanceVoucherSpec
): Promise<FinanceVoucherPack> {
  const start = Date.now();
  const nowMs = spec.nowMs ?? Date.now();
  const totals = calculateClaimTotals(spec.items);
  const [pdfRes, xlsxBuffer] = await Promise.all([
    generateFinanceVoucherPdf(spec),
    generateFinanceVoucherExcel(spec),
  ]);
  const slug = spec.claimId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const pdfFilename = `SAMADHAAN_Claim_${slug}.pdf`;
  const xlsxFilename = `SAMADHAAN_Claim_${slug}.xlsx`;
  const durationMs = Math.max(0, Date.now() - start);

  console.log(
    JSON.stringify({
      event: "hhxr_finance_voucher_generated",
      timestamp: new Date(nowMs).toISOString(),
      claimId: spec.claimId,
      itemCount: spec.items.length,
      totalPaise: totals.grandTotalPaise,
      pdfBytes: pdfRes.buffer.byteLength,
      xlsxBytes: xlsxBuffer.byteLength,
      durationMs,
    })
  );

  return {
    pdfBuffer: pdfRes.buffer,
    pdfFilename,
    pdfMimeType: "application/pdf",
    pdfPageCount: pdfRes.pageCount,
    xlsxBuffer,
    xlsxFilename,
    xlsxMimeType: XLSX_MIME_TYPE,
    totalPaise: totals.grandTotalPaise,
    durationMs,
  };
}
