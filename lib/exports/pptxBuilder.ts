import PptxGenJS from "pptxgenjs";
import type { StateExportBundle } from "./excelCompiler.ts";
import { PPTX_MIME_TYPE } from "./googleSlidesHydrator.ts";

export type DeckType = "hhxr_executive" | "national_review";

export interface ExecutiveDeckSpec {
  deckType: DeckType;
  scopeStates: string[];
  states: StateExportBundle[];
  periodLabel?: string;
  keyTakeaways?: string[];
  nowMs?: number;
}

export interface PptxBuildResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  slideCount: number;
  byteLength: number;
  tokens: Record<string, string>;
}

const C_DARK_NAVY = "0F2537";
const C_NAVY = "1B365D";
const C_WHITE = "FFFFFF";
const C_SLATE_BG = "F4F7FA";
const C_BORDER = "CBD5E1";
const C_TEXT = "0F172A";
const C_MUTED = "475569";
const C_TEAL = "0D9488";
const C_AMBER = "D97706";
const C_CRIMSON = "DC2626";

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b\d{12}\b/;
const INDIAN_MOBILE_RE = /(?:\+91[\s-]?\d{5}[\s-]?\d{5}|\+91[\s-]?\d{10}|\b[6-9]\d{9}\b)/;
const FORBIDDEN_HEADER_RE = /\b(inmate\s*name|patient\s*name|father\s*name|aadhaar|mobile|phone\s*no|contact\s*no)\b/i;

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-IN");
}

function pct(num: number, den: number): string {
  if (!den || den <= 0) return "0.0%";
  return `${((num / den) * 100).toFixed(1)}%`;
}

function formatIstStamp(nowMs: number): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  const iso = ist.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} IST`;
}

function safeFileSlug(raw: string): string {
  return String(raw || "deck").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 52) || "deck";
}

/**
 * Deterministic Zero-PII Deck Gate.
 * Scans every collected slide text, table cell, chart label, and narrative bullet before export.
 */
export function assertZeroPiiDeck(texts: readonly string[]): void {
  for (let i = 0; i < texts.length; i++) {
    const t = String(texts[i] || "");
    if (!t) continue;
    if (FORBIDDEN_HEADER_RE.test(t)) {
      throw new Error(`DECK_PII_BLOCKED: Forbidden field/header detected (item ${i})`);
    }
    if (AADHAAR_RE.test(t)) {
      throw new Error(`DECK_PII_BLOCKED: Aadhaar-like identifier detected (item ${i})`);
    }
    if (INDIAN_MOBILE_RE.test(t)) {
      throw new Error(`DECK_PII_BLOCKED: Mobile number detected (item ${i})`);
    }
  }
}

export function aggregateDeckMetrics(spec: ExecutiveDeckSpec) {
  let screened = 0;
  let suspected = 0;
  let referred = 0;
  let missingColS = 0;
  let diagnosedTb = 0;
  let diagnosedHiv = 0;
  let coinfected = 0;
  let attInitiated = 0;
  let pendingFollowUp = 0;
  let missingInSpm = 0;
  let staleInSpm = 0;
  let reconciled = 0;
  let overdueReferral = 0;

  for (const s of spec.states) {
    const m = s.metrics;
    screened += m.screened;
    suspected += m.suspected;
    referred += m.referred;
    missingColS += m.missingReferralDateOnDiagnosedCount ?? 0;
    diagnosedTb += m.diagnosedTb;
    diagnosedHiv += m.diagnosedHiv;
    coinfected += m.tbHivCoinfected;
    attInitiated += m.tbTreatmentInitiated;
    pendingFollowUp += m.pendingFollowUp;
    missingInSpm += s.reconciliation.suspectedMissingInSpmCount;
    staleInSpm += s.reconciliation.suspectedStaleInSpmCount;
    reconciled += s.reconciliation.reconciledCount;
    for (const f of s.facilities) overdueReferral += f.overdue3d;
  }

  const allFacilities = spec.states
    .flatMap((s) => s.facilities)
    .sort((a, b) => b.pendingReferral - a.pendingReferral);

  const scopeLabel =
    spec.scopeStates.length === 8
      ? "National (8 States)"
      : spec.scopeStates.join(", ");
  const nowMs = spec.nowMs ?? Date.now();
  const stamp = formatIstStamp(nowMs);
  const periodLabel = spec.periodLabel || "Program Review (Live Snapshot)";

  const defaultTakeaways = [
    `${fmt(screened)} inmates screened with ${fmt(suspected)} (${pct(suspected, screened)}) TB suspects identified.`,
    `${fmt(attInitiated)} of ${fmt(diagnosedTb)} diagnosed TB+ cases (${pct(attInitiated, diagnosedTb)}) initiated on ATT.`,
    `${fmt(missingInSpm)} suspected cases missing from SPM tracker; ${fmt(missingColS)} diagnosed rows missing Col S referral dates.`,
  ];
  const takeaways =
    spec.keyTakeaways && spec.keyTakeaways.length >= 3
      ? spec.keyTakeaways.slice(0, 3)
      : defaultTakeaways;

  const topFac = (idx: number) => {
    const f = allFacilities[idx];
    return f ? `${f.facility} (${f.stateCode}): ${fmt(f.pendingReferral)} pending` : "N/A";
  };

  const tokens: Record<string, string> = {
    REPORT_PERIOD: periodLabel,
    GENERATED_IST: stamp,
    SCOPE_LABEL: scopeLabel,
    TOTAL_SCREENED: fmt(screened),
    TOTAL_SUSPECTED: fmt(suspected),
    SUSPECT_RATE_PCT: pct(suspected, screened),
    TOTAL_REFERRED: fmt(referred),
    DIAGNOSED_TB: fmt(diagnosedTb),
    ATT_INITIATED: fmt(attInitiated),
    ATT_RATE_PCT: pct(attInitiated, diagnosedTb),
    TOTAL_PENDING: fmt(pendingFollowUp),
    OVERDUE_REFERRAL: fmt(overdueReferral),
    MISSING_IN_SPM: fmt(missingInSpm),
    TOP_FACILITY_1: topFac(0),
    TOP_FACILITY_2: topFac(1),
    TOP_FACILITY_3: topFac(2),
    TOP_FACILITY_4: topFac(3),
    KEY_TAKEAWAY_1: takeaways[0] || "",
    KEY_TAKEAWAY_2: takeaways[1] || "",
    KEY_TAKEAWAY_3: takeaways[2] || "",
  };

  return {
    screened,
    suspected,
    referred,
    missingColS,
    diagnosedTb,
    diagnosedHiv,
    coinfected,
    attInitiated,
    pendingFollowUp,
    missingInSpm,
    staleInSpm,
    reconciled,
    overdueReferral,
    allFacilities,
    scopeLabel,
    stamp,
    periodLabel,
    takeaways,
    tokens,
  };
}

/**
 * Instant pure-JS widescreen (16:9) executive `.pptx` builder using `pptxgenjs`.
 * Produces 6 crisp Alliance India branded slides with native bar chart & live KPI tables.
 */
export async function buildExecutivePptx(spec: ExecutiveDeckSpec): Promise<PptxBuildResult> {
  const agg = aggregateDeckMetrics(spec);
  const nowMs = spec.nowMs ?? Date.now();
  const footerText = `SAMADHAAN HHXR | ${agg.stamp} | Template v1.0 | Zero-PII Executive Summary`;

  // Collect every visible string for strict zero-PII screening before export
  const piiTexts: string[] = [
    agg.scopeLabel,
    agg.periodLabel,
    ...agg.takeaways,
    ...Object.values(agg.tokens),
  ];
  for (const s of spec.states) {
    piiTexts.push(s.stateCode, s.stateName);
    for (const f of s.facilities) {
      piiTexts.push(f.stateCode, f.district, f.facility, f.topRemarkCategory);
    }
  }
  assertZeroPiiDeck(piiTexts);

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
  pptx.author = "SAMADHAAN HHXR";
  pptx.company = "Alliance India";
  pptx.title = `SAMADHAAN HHXR — ${agg.scopeLabel}`;

  const addChrome = (slide: PptxGenJS.Slide, title: string, slideNum: number) => {
    slide.background = { color: C_WHITE };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.72, fill: { color: C_DARK_NAVY } });
    slide.addText(title, {
      x: 0.5,
      y: 0.14,
      w: 11.2,
      h: 0.44,
      fontSize: 18,
      bold: true,
      color: C_WHITE,
      fontFace: "Calibri",
    });
    slide.addText(agg.scopeLabel, {
      x: 10.5,
      y: 0.2,
      w: 2.35,
      h: 0.3,
      fontSize: 10,
      color: "CBD5E1",
      align: "right",
      fontFace: "Calibri",
    });
    slide.addShape(pptx.ShapeType.line, { x: 0.5, y: 7.05, w: 12.33, h: 0, line: { color: C_BORDER, width: 0.75 } });
    slide.addText(footerText, {
      x: 0.5,
      y: 7.1,
      w: 10.8,
      h: 0.28,
      fontSize: 8.5,
      color: C_MUTED,
      fontFace: "Calibri",
    });
    slide.addText(`${slideNum} / 6`, {
      x: 11.5,
      y: 7.1,
      w: 1.33,
      h: 0.28,
      fontSize: 8.5,
      color: C_MUTED,
      align: "right",
      fontFace: "Calibri",
    });
  };

  // SLIDE 1: Dark Navy Title Cover
  const s1 = pptx.addSlide();
  s1.background = { color: C_DARK_NAVY };
  s1.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.22, h: 7.5, fill: { color: C_TEAL } });
  s1.addText("ALLIANCE INDIA  ·  SAMADHAAN HHXR", {
    x: 0.85,
    y: 1.85,
    w: 10,
    h: 0.35,
    fontSize: 12,
    bold: true,
    color: "5EEAD4",
    fontFace: "Calibri",
  });
  s1.addText("TB/HIV Screening &\nFollow-Up Review", {
    x: 0.85,
    y: 2.35,
    w: 11,
    h: 1.65,
    fontSize: 40,
    bold: true,
    color: C_WHITE,
    fontFace: "Calibri",
  });
  s1.addShape(pptx.ShapeType.line, { x: 0.85, y: 4.2, w: 3.0, h: 0, line: { color: C_TEAL, width: 2.5 } });
  s1.addText(`Scope: ${agg.scopeLabel}   |   ${agg.periodLabel}`, {
    x: 0.85,
    y: 4.45,
    w: 10.5,
    h: 0.45,
    fontSize: 16,
    color: "E2E8F0",
    fontFace: "Calibri",
  });
  s1.addText(`Generated: ${agg.stamp}   |   Zero-PII Executive Deck (Template v1.0)`, {
    x: 0.85,
    y: 6.6,
    w: 10.5,
    h: 0.35,
    fontSize: 10,
    color: "94A3B8",
    fontFace: "Calibri",
  });

  // SLIDE 2: Executive KPI Snapshot
  const s2 = pptx.addSlide();
  addChrome(s2, "Executive KPI Snapshot", 2);
  const kpiCards = [
    { label: "TOTAL SCREENED", val: fmt(agg.screened), sub: "Across scoped facilities", accent: C_NAVY },
    { label: "TB SUSPECTED", val: fmt(agg.suspected), sub: `${pct(agg.suspected, agg.screened)} suspect rate`, accent: C_TEAL },
    { label: "TB+ & ATT LINKAGE", val: `${fmt(agg.diagnosedTb)}`, sub: `${fmt(agg.attInitiated)} ATT (${pct(agg.attInitiated, agg.diagnosedTb)})`, accent: C_AMBER },
    { label: "PENDING FOLLOW-UP", val: fmt(agg.pendingFollowUp), sub: `${fmt(agg.overdueReferral)} overdue >=3d`, accent: C_CRIMSON },
  ];
  kpiCards.forEach((k, idx) => {
    const x = 0.55 + idx * 3.12;
    s2.addShape(pptx.ShapeType.rect, { x, y: 1.2, w: 2.86, h: 1.9, fill: { color: C_SLATE_BG }, line: { color: C_BORDER, width: 1 } });
    s2.addShape(pptx.ShapeType.rect, { x, y: 1.2, w: 2.86, h: 0.1, fill: { color: k.accent } });
    s2.addText(k.label, { x: x + 0.18, y: 1.48, w: 2.5, h: 0.3, fontSize: 10, bold: true, color: C_MUTED, fontFace: "Calibri" });
    s2.addText(k.val, { x: x + 0.18, y: 1.85, w: 2.5, h: 0.65, fontSize: 28, bold: true, color: C_TEXT, fontFace: "Calibri" });
    s2.addText(k.sub, { x: x + 0.18, y: 2.55, w: 2.5, h: 0.32, fontSize: 10.5, color: k.accent, bold: true, fontFace: "Calibri" });
  });

  s2.addShape(pptx.ShapeType.rect, { x: 0.55, y: 3.55, w: 12.23, h: 2.85, fill: { color: C_SLATE_BG }, line: { color: C_BORDER, width: 1 } });
  s2.addText("Key Operational Takeaways", { x: 0.85, y: 3.78, w: 8, h: 0.38, fontSize: 14, bold: true, color: C_NAVY, fontFace: "Calibri" });
  s2.addText(
    agg.takeaways.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })),
    { x: 0.85, y: 4.25, w: 11.6, h: 1.85, fontSize: 13.5, color: C_TEXT, paraSpaceAfter: 12, fontFace: "Calibri" }
  );

  // SLIDE 3: State-Wise Screening & Cascade Performance (native PowerPoint bar chart)
  const s3 = pptx.addSlide();
  addChrome(s3, "State-Wise Screening & Cascade Performance", 3);
  const labels = spec.states.map((s) => s.stateCode);
  const screenedVals = spec.states.map((s) => s.metrics.screened);
  const suspectedVals = spec.states.map((s) => s.metrics.suspected);
  const pendingVals = spec.states.map((s) => s.metrics.pendingFollowUp);

  if (labels.length > 0) {
    s3.addChart(
      pptx.ChartType.bar,
      [
        { name: "Screened", labels, values: screenedVals },
        { name: "Suspected", labels, values: suspectedVals },
        { name: "Pending", labels, values: pendingVals },
      ],
      {
        x: 0.5,
        y: 1.05,
        w: 6.45,
        h: 5.55,
        barDir: "bar",
        barGrouping: "clustered",
        showLegend: true,
        legendPos: "b",
        chartColors: [C_NAVY, C_TEAL, C_CRIMSON],
        valGridLine: { color: "E2E8F0", size: 0.5 },
      }
    );
  }

  const stRows: PptxGenJS.TableRow[] = [
    [
      { text: "State", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
      { text: "Screened", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Suspected", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "TB+ / ATT", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Pending", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
    ],
    ...spec.states.slice(0, 8).map((s, i) => {
      const fill = { color: i % 2 === 1 ? C_SLATE_BG : C_WHITE };
      return [
        { text: s.stateCode, options: { bold: true, fill } },
        { text: fmt(s.metrics.screened), options: { align: "right" as const, fill } },
        { text: fmt(s.metrics.suspected), options: { align: "right" as const, fill } },
        { text: `${fmt(s.metrics.diagnosedTb)} / ${fmt(s.metrics.tbTreatmentInitiated)}`, options: { align: "right" as const, fill } },
        { text: fmt(s.metrics.pendingFollowUp), options: { align: "right" as const, color: s.metrics.pendingFollowUp > 0 ? C_CRIMSON : C_TEAL, fill } },
      ];
    }),
  ];
  s3.addTable(stRows, {
    x: 7.2,
    y: 1.2,
    w: 5.65,
    fontSize: 10.5,
    fontFace: "Calibri",
    border: { type: "solid", pt: 0.5, color: C_BORDER },
    colW: [0.95, 1.15, 1.15, 1.3, 1.1],
    rowH: 0.44,
  });

  // SLIDE 4: Top Pending Facilities & Bottleneck Concentration
  const s4 = pptx.addSlide();
  addChrome(s4, "Top Pending Facilities & Bottleneck Concentration", 4);
  const topFacs = agg.allFacilities.slice(0, 8);
  const facRows: PptxGenJS.TableRow[] = [
    [
      { text: "State", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
      { text: "District", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
      { text: "Facility", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
      { text: "Pending", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Overdue >=3d", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Missing Dt", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Primary Remark", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
    ],
    ...(topFacs.length > 0
      ? topFacs.map((f, i) => {
          const fill = { color: i % 2 === 1 ? C_SLATE_BG : C_WHITE };
          return [
            { text: f.stateCode, options: { bold: true, fill } },
            { text: f.district, options: { fill } },
            { text: f.facility, options: { fill } },
            { text: fmt(f.pendingReferral), options: { align: "right" as const, bold: true, color: C_CRIMSON, fill } },
            { text: fmt(f.overdue3d), options: { align: "right" as const, fill } },
            { text: fmt(f.missingDate), options: { align: "right" as const, fill } },
            { text: f.topRemarkCategory || "No remarks", options: { fill } },
          ];
        })
      : [[{ text: "No pending referral backlog recorded in this scope.", options: { colspan: 7, align: "center" as const } }]]),
  ];
  s4.addTable(facRows, {
    x: 0.5,
    y: 1.15,
    w: 12.33,
    fontSize: 10,
    fontFace: "Calibri",
    border: { type: "solid", pt: 0.5, color: C_BORDER },
    colW: [0.85, 1.8, 3.1, 1.1, 1.25, 1.1, 3.13],
    rowH: 0.48,
  });

  const top3Sum = topFacs.slice(0, 3).reduce((acc, f) => acc + f.pendingReferral, 0);
  const allFacSum = agg.allFacilities.reduce((acc, f) => acc + f.pendingReferral, 0);
  s4.addShape(pptx.ShapeType.rect, { x: 0.5, y: 5.8, w: 12.33, h: 0.85, fill: { color: "FEF3C7" }, line: { color: C_AMBER, width: 1 } });
  s4.addText(
    allFacSum > 0
      ? `Concentration insight: Top 3 facilities account for ${fmt(top3Sum)} of ${fmt(allFacSum)} pending referrals (${pct(top3Sum, allFacSum)}). Focusing follow-up here yields the fastest backlog drop.`
      : "All facilities in scope currently have zero pending referral backlog.",
    { x: 0.75, y: 5.95, w: 11.8, h: 0.55, fontSize: 12, color: "78350F", bold: true, fontFace: "Calibri" }
  );

  // SLIDE 5: PC Linelist vs. SPM Tracker Reconciliation
  const s5 = pptx.addSlide();
  addChrome(s5, "PC Linelist vs. SPM Tracker Reconciliation", 5);
  const recRows: PptxGenJS.TableRow[] = [
    [
      { text: "State", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
      { text: "PC Weekly Status", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY } } },
      { text: "Missing in SPM", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Stale in SPM", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Reconciled", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
      { text: "Missing Col-S Ref Dt", options: { bold: true, color: C_WHITE, fill: { color: C_NAVY }, align: "right" } },
    ],
    ...spec.states.slice(0, 8).map((s, i) => {
      const r = s.reconciliation;
      const fill = { color: i % 2 === 1 ? C_SLATE_BG : C_WHITE };
      return [
        { text: s.stateCode, options: { bold: true, fill } },
        { text: r.pcStatus.replace(/_/g, " "), options: { fill } },
        { text: fmt(r.suspectedMissingInSpmCount), options: { align: "right" as const, color: r.suspectedMissingInSpmCount > 0 ? C_CRIMSON : C_TEAL, fill } },
        { text: fmt(r.suspectedStaleInSpmCount), options: { align: "right" as const, color: r.suspectedStaleInSpmCount > 0 ? C_AMBER : C_TEXT, fill } },
        { text: fmt(r.reconciledCount), options: { align: "right" as const, color: C_TEAL, fill } },
        { text: fmt(s.metrics.missingReferralDateOnDiagnosedCount ?? 0), options: { align: "right" as const, fill } },
      ];
    }),
  ];
  s5.addTable(recRows, {
    x: 0.5,
    y: 1.2,
    w: 12.33,
    fontSize: 10.5,
    fontFace: "Calibri",
    border: { type: "solid", pt: 0.5, color: C_BORDER },
    colW: [1.0, 3.6, 1.9, 1.8, 1.7, 2.33],
    rowH: 0.5,
  });

  // SLIDE 6: Priority Action Plan & Follow-Up Focus
  const s6 = pptx.addSlide();
  addChrome(s6, "Priority Action Plan & Follow-Up Focus", 6);
  const actions = [
    {
      num: "01",
      title: "Close Top Backlog Facilities",
      body: topFacs[0]
        ? `Prioritize ${topFacs[0].facility} (${topFacs[0].stateCode}) with ${fmt(topFacs[0].pendingReferral)} pending referrals. Clear confirmed overdue (>=3d) cases first via sputum collection and referral tracking.`
        : "Maintain daily follow-up monitoring across active facilities.",
      accent: C_CRIMSON,
    },
    {
      num: "02",
      title: "Reconcile PC ↔ SPM Tracker Gaps",
      body: `${fmt(agg.missingInSpm)} suspected cases from PC sheets are not yet reflected in SPM trackers, and ${fmt(agg.staleInSpm)} tracked rows are stale past SLA. Complete Monday gap review before Friday recap.`,
      accent: C_AMBER,
    },
    {
      num: "03",
      title: "Backfill Missing Col-S Referral Dates",
      body: `${fmt(agg.missingColS)} diagnosed or treated TB cases have blank Col S referral dates (currently counted as implicitly referred). Enter historical referral dates to strengthen audit completeness.`,
      accent: C_TEAL,
    },
  ];
  actions.forEach((a, idx) => {
    const y = 1.25 + idx * 1.82;
    s6.addShape(pptx.ShapeType.rect, { x: 0.55, y, w: 12.23, h: 1.5, fill: { color: C_SLATE_BG }, line: { color: C_BORDER, width: 1 } });
    s6.addShape(pptx.ShapeType.rect, { x: 0.55, y, w: 0.9, h: 1.5, fill: { color: a.accent } });
    s6.addText(a.num, { x: 0.55, y: y + 0.45, w: 0.9, h: 0.55, fontSize: 22, bold: true, color: C_WHITE, align: "center", fontFace: "Calibri" });
    s6.addText(a.title, { x: 1.72, y: y + 0.22, w: 10.6, h: 0.4, fontSize: 15, bold: true, color: C_NAVY, fontFace: "Calibri" });
    s6.addText(a.body, { x: 1.72, y: y + 0.68, w: 10.6, h: 0.65, fontSize: 12.5, color: C_TEXT, fontFace: "Calibri" });
  });

  const raw = await pptx.write({ outputType: "nodebuffer" });
  const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as Uint8Array);
  const scopeSlug = spec.scopeStates.length === 8 ? "National" : spec.scopeStates.join("_");
  const datePart = new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const filename = safeFileSlug(`SAMADHAAN_${spec.deckType}_${scopeSlug}_${datePart}`) + ".pptx";

  return {
    buffer,
    filename,
    mimeType: PPTX_MIME_TYPE,
    slideCount: 6,
    byteLength: buffer.byteLength,
    tokens: agg.tokens,
  };
}
