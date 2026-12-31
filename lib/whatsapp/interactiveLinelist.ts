import {
  clampText,
  META_LIMITS,
  type OutboundWhatsAppMessage,
  type WhatsAppListRow,
  type WhatsAppListSection,
} from "./client.ts";
import type { WaLinelistCaseRef } from "./store.ts";

const LINELIST_TRIGGER_RE =
  /\b(update\s+cases|show\s+linelist(?:\s+dropdown)?|open\s+follow[- ]?up\s+menu|update\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+cases|clear\s+pending\s+cases|linelist\s+menu|interactive\s+linelist)\b/i;

export function isInteractiveLinelistTrigger(text: string): boolean {
  return LINELIST_TRIGGER_RE.test(String(text || ""));
}

/**
 * Extracts unambiguous last 5–6 character short code (e.g. `AI-JK-DM-CJ-90006` -> `90006`).
 */
export function extractShortCaseId(caseId: string): string {
  const s = String(caseId || "").trim().toUpperCase();
  const tail = s.match(/([A-Z0-9]{5,6})$/);
  if (tail && tail[1]) return tail[1];
  const parts = s.split("-").filter(Boolean);
  const last = parts[parts.length - 1] || s;
  return last.slice(-6);
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortDate(iso?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "").trim());
  if (!m) return "No date";
  const mm = Number(m[2]);
  return `${m[3]} ${MONTH_SHORT[mm - 1] || m[2]}`;
}

export function normalizeSexShort(raw?: string): "" | "M" | "F" | "O" {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s === "m" || s.startsWith("male")) return "M";
  if (s === "f" || s.startsWith("female")) return "F";
  if (s === "o" || s === "tg" || s.includes("trans") || s.includes("other")) return "O";
  return "";
}

export function formatCompactAgeSex(age?: string, sex?: string): string {
  const a = String(age || "").replace(/[^\d]/g, "").slice(0, 3);
  const s = normalizeSexShort(sex);
  if (a && s) return `${a}${s}`;
  if (a) return a;
  if (s) return s;
  return "";
}

export function formatStageShort(stage: string, inSpm: boolean): string {
  if (!inSpm) return "Missing SPM";
  switch (stage) {
    case "NOT_REFERRED":
      return "Ref pend";
    case "REFERRED_AWAITING_DIAGNOSIS":
      return "Await dx";
    case "TB_POSITIVE_AWAITING_ATT":
      return "Await ATT";
    case "ATT_INITIATED_ONGOING":
      return "ATT on";
    case "TREATMENT_COMPLETED":
      return "Outcome pend";
    case "TB_NEGATIVE_CLOSED":
      return "TB- closed";
    case "OUTCOME_RECORDED":
      return "Closed";
    default:
      return stage.replace(/_/g, " ").toLowerCase().slice(0, 14);
  }
}

export function detectIdPrefixMismatch(caseId: string, assignedStateCode?: string): boolean {
  const expected = String(assignedStateCode || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(expected)) return false;
  const m = /^(?:AI-)?([A-Z]{2})-/.exec(String(caseId || "").trim().toUpperCase());
  if (!m || !m[1]) return false;
  return m[1] !== expected;
}

export function buildSheetRowDeepLink(
  spreadsheetId?: string,
  tabGid?: number | null,
  rowNumber?: number | null
): string | null {
  const sid = String(spreadsheetId || "").trim();
  if (!/^[A-Za-z0-9_-]{10,128}$/.test(sid)) return null;
  if (typeof rowNumber !== "number" || !Number.isFinite(rowNumber) || rowNumber < 1) {
    return null;
  }
  const gid =
    typeof tabGid === "number" && Number.isFinite(tabGid) && tabGid >= 0
      ? Math.floor(tabGid)
      : 0;
  return `https://docs.google.com/spreadsheets/d/${sid}/edit#gid=${gid}&range=A${Math.floor(rowNumber)}`;
}

/**
 * Formats a Pass 64B `Select Case` row title within Meta's hard 24-char cap:
 * `<shortId> · <age><sex> · <DD MMM>` (omitting missing age/sex cleanly without trailing dots).
 */
export function formatCaseRowTitle(c: WaLinelistCaseRef): string {
  const ageSex = formatCompactAgeSex(c.age, c.sex);
  const dateStr = formatShortDate(c.screeningDate);
  const parts = [c.shortId, ...(ageSex ? [ageSex] : []), dateStr].filter(Boolean);
  return clampText(parts.join(" · "), META_LIMITS.listRowTitleMax);
}

/**
 * Formats a Pass 64B `Select Case` row description within Meta's hard 72-char cap:
 * `<fullUniqueId> · <district> · <facility> · <stageShort> · <days>d`
 * Truncates ONLY the middle district/facility segment if > 72 chars so the full
 * Unique ID prefix and `<stageShort> · <days>d` suffix remain intact.
 */
export function formatCaseRowDescription(c: WaLinelistCaseRef): string {
  const maxLen = META_LIMITS.listRowDescMax;
  const fullId = String(c.caseId || "").trim();
  const stageShort = formatStageShort(c.currentStage, c.inSpmTracker);
  const daysPart = c.daysElapsed !== null ? `${c.daysElapsed}d` : "";
  const suffixParts = [stageShort, ...(daysPart ? [daysPart] : [])];
  const suffix = suffixParts.join(" · ");

  const dist = String(c.district || "").trim();
  const fac = String(c.facility || "").trim();
  const showDist = Boolean(dist && dist.toLowerCase() !== "unspecified");
  const showFac = Boolean(fac && (!showDist || fac.toLowerCase() !== dist.toLowerCase()));
  const locParts = [
    ...(showDist ? [dist] : []),
    ...(showFac ? [fac] : []),
  ];
  const middle = locParts.join(" · ");

  const full = [fullId, ...(middle ? [middle] : []), suffix].join(" · ");
  if (full.length <= maxLen) return full;

  if (!middle) return clampText(full, maxLen);

  const prefix = `${fullId} · `;
  const tail = ` · ${suffix}`;
  const budget = maxLen - prefix.length - tail.length;
  if (budget <= 1) {
    return clampText(`${fullId} · ${suffix}`, maxLen);
  }
  const truncatedMiddle = middle.slice(0, Math.max(1, budget - 1)).trimEnd() + "…";
  return `${prefix}${truncatedMiddle}${tail}`;
}

function shortStageLabel(stage: string, inSpm: boolean): string {
  if (!inSpm) return "PC suspect, promote";
  switch (stage) {
    case "NOT_REFERRED":
      return "Needs referral";
    case "REFERRED_AWAITING_DIAGNOSIS":
      return "Awaiting dx result";
    case "TB_POSITIVE_AWAITING_ATT":
      return "TB+, awaiting ATT";
    case "ATT_INITIATED_ONGOING":
      return "On ATT";
    case "TREATMENT_COMPLETED":
      return "Needs final outcome";
    case "TB_NEGATIVE_CLOSED":
      return "TB- closed";
    case "OUTCOME_RECORDED":
      return "Closed";
    default:
      return stage.replace(/_/g, " ").toLowerCase();
  }
}

/**
 * Resolves user input matching full Case ID, suffix short-code (`90006`), or
 * positional alias (`#2` or `2`) strictly against currently loaded zero-PII case refs.
 */
export function resolveCaseIdFromShortOrPosition(
  rawInput: string,
  displayedCases: readonly WaLinelistCaseRef[]
): WaLinelistCaseRef | null {
  const clean = String(rawInput || "").trim().toUpperCase();
  if (!clean || displayedCases.length === 0) return null;

  // Positional alias: "#2" or "2"
  const posMatch = /^#?(\d{1,2})$/.exec(clean);
  if (posMatch) {
    const idx = Number(posMatch[1]) - 1;
    if (idx >= 0 && idx < displayedCases.length) {
      return displayedCases[idx]!;
    }
  }

  // Exact full Case ID
  const exact = displayedCases.find((c) => c.caseId.toUpperCase() === clean);
  if (exact) return exact;

  // Suffix short code match (e.g. "90006")
  if (/^[A-Z0-9]{4,8}$/.test(clean)) {
    const matches = displayedCases.filter(
      (c) =>
        c.shortId.toUpperCase() === clean ||
        c.caseId.toUpperCase().endsWith(clean)
    );
    if (matches.length === 1) return matches[0]!;
  }

  return null;
}

/**
 * Step 1: Scope Picker native WhatsApp List drawer (`Choose Jail / Month`).
 */
export function buildScopePickerList(
  stateCode: string,
  cases: readonly WaLinelistCaseRef[],
  monthLabel?: string
): OutboundWhatsAppMessage {
  const byFac = new Map<string, number>();
  for (const c of cases) {
    const fac = c.facility.trim() || "Unspecified Jail";
    byFac.set(fac, (byFac.get(fac) || 0) + 1);
  }
  const topFacs = Array.from(byFac.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const rows: WhatsAppListRow[] = topFacs.map(([fac, count]) => ({
    id: `linelist:scope:fac:${clampText(fac, 48)}`,
    title: clampText(fac, META_LIMITS.listRowTitleMax),
    description: clampText(`${count} pending case${count === 1 ? "" : "s"} in ${stateCode}`, META_LIMITS.listRowDescMax),
  }));

  rows.push({
    id: "linelist:scope:all",
    title: clampText(monthLabel ? `All ${monthLabel}` : `All ${stateCode} Cases`, META_LIMITS.listRowTitleMax),
    description: clampText(`${cases.length} total cases — tap to browse`, META_LIMITS.listRowDescMax),
  });

  return {
    kind: "list",
    header: clampText(`${stateCode} Case Updater`, META_LIMITS.interactiveHeaderMax),
    body: clampText(
      `Pick a facility or view all ${cases.length} de-identified case${cases.length === 1 ? "" : "s"} in ${stateCode}. Zero names are shown.`,
      META_LIMITS.interactiveBodyMax
    ),
    footer: "Zero-PII Linelist Drawer",
    buttonText: clampText("Choose Jail / Month", META_LIMITS.listButtonTextMax),
    sections: [
      {
        title: clampText("Select Scope", META_LIMITS.listSectionTitleMax),
        rows: rows.slice(0, META_LIMITS.maxListRowsTotal),
      },
    ],
  };
}

/**
 * Step 2: Paginated De-Identified Case Linelist Drawer (2 sections, max 9 cases + row 10 pagination).
 */
export function buildCaseLinelistList(
  stateCode: string,
  cases: readonly WaLinelistCaseRef[],
  page = 0,
  pageSize = 9
): OutboundWhatsAppMessage {
  const safePageSize = Math.max(1, Math.min(9, pageSize));
  const totalPages = Math.max(1, Math.ceil(cases.length / safePageSize));
  const safePage = Math.max(0, Math.min(totalPages - 1, page));
  const start = safePage * safePageSize;
  const slice = cases.slice(start, start + safePageSize);

  const missingRows: WhatsAppListRow[] = [];
  const inSpmRows: WhatsAppListRow[] = [];

  for (const c of slice) {
    const title = formatCaseRowTitle(c);
    const desc = formatCaseRowDescription(c);
    const row: WhatsAppListRow = {
      id: `linelist:case:${c.caseId}`,
      title,
      description: desc,
    };
    if (!c.inSpmTracker) missingRows.push(row);
    else inSpmRows.push(row);
  }

  const sections: WhatsAppListSection[] = [];
  if (missingRows.length > 0) {
    sections.push({
      title: clampText("Missing in SPM (PC)", META_LIMITS.listSectionTitleMax),
      rows: missingRows,
    });
  }
  if (inSpmRows.length > 0) {
    sections.push({
      title: clampText("In SPM Tracker", META_LIMITS.listSectionTitleMax),
      rows: inSpmRows,
    });
  }

  // Row 10 navigation slot when >1 page exists
  if (totalPages > 1) {
    const nextPage = safePage + 1 < totalPages ? safePage + 1 : 0;
    const label = safePage + 1 < totalPages ? "Next Page ->" : "Prev Page <-";
    const targetPage = safePage + 1 < totalPages ? nextPage : safePage - 1;
    sections.push({
      title: clampText("More Cases", META_LIMITS.listSectionTitleMax),
      rows: [
        {
          id: `linelist:page:${targetPage}`,
          title: clampText(label, META_LIMITS.listRowTitleMax),
          description: clampText(`Page ${safePage + 1} of ${totalPages} (${cases.length} total)`, META_LIMITS.listRowDescMax),
        },
      ],
    });
  }

  if (sections.length === 0) {
    return {
      kind: "text",
      body: `No pending cases found for ${stateCode} in that filter.`,
    };
  }

  return {
    kind: "list",
    header: clampText(`${stateCode} · Select Case`, META_LIMITS.interactiveHeaderMax),
    body: clampText(
      `Showing ${start + 1}–${start + slice.length} of ${cases.length} de-identified cases (page ${safePage + 1}/${totalPages}). Tap a case — or reply its short ID (e.g. ${slice[0]?.shortId}) or #1.`,
      META_LIMITS.interactiveBodyMax
    ),
    footer: "Short ID · Date · Zero PII",
    buttonText: clampText("Select Case", META_LIMITS.listButtonTextMax),
    sections,
  };
}

/**
 * Step 3: Stage-Aware Smart Reply Buttons (max 3 buttons, title <= 20 chars)
 * with enhanced zero-PII Case Detail Card & authenticated Sheet row deep-link.
 */
export function buildStageActionButtons(
  c: WaLinelistCaseRef,
  assignedStateCode?: string
): OutboundWhatsAppMessage {
  const header = clampText(`Case ${c.shortId} (${c.facility})`, META_LIMITS.interactiveHeaderMax);
  const trackerTag = c.inSpmTracker ? "In SPM Tracker" : "PC only (will promote)";
  const prefixNote = detectIdPrefixMismatch(c.caseId, assignedStateCode)
    ? " (note: ID prefix mismatch)"
    : "";

  const sexLong = normalizeSexShort(c.sex);
  const ageNum = String(c.age || "").replace(/[^\d]/g, "").slice(0, 3);
  const ageSexDisplay = [
    ...(ageNum ? [`${ageNum}y`] : []),
    ...(sexLong ? [sexLong] : []),
  ].join(" / ");
  const profileParts = [
    ...(ageSexDisplay ? [ageSexDisplay] : []),
    ...(c.inmateType ? [c.inmateType.trim()] : []),
  ];
  const locationDisplay =
    c.district && c.district.toLowerCase() !== "unspecified"
      ? `${c.district} — ${c.facility}`
      : c.facility;
  const deepLink = buildSheetRowDeepLink(c.spreadsheetId, c.tabGid, c.rowNumber);

  const lines = [
    `Case ID: ${c.caseId}${prefixNote}`,
    ...(profileParts.length > 0 ? [`Profile: ${profileParts.join(" · ")}`] : []),
    `Location: ${locationDisplay}`,
    `Screening Date: ${formatShortDate(c.screeningDate)}`,
    `Current Stage: ${shortStageLabel(c.currentStage, c.inSpmTracker)} (${trackerTag})`,
    ...(c.daysElapsed !== null ? [`Days Overdue: ${c.daysElapsed}d`] : []),
    ...(deepLink ? [`Verify Name (Authorized Sheet): ${deepLink}`] : []),
    "",
    "Choose the next update:",
  ];
  const body = clampText(lines.join("\n"), META_LIMITS.interactiveBodyMax);

  if (c.currentStage === "REFERRED_AWAITING_DIAGNOSIS") {
    return {
      kind: "buttons",
      header,
      body,
      buttons: [
        { id: `linelist:act:tb_pos_p:${c.caseId}`, title: "TB Positive (P)" },
        { id: `linelist:act:tb_pos_ep:${c.caseId}`, title: "TB Positive (EP)" },
        { id: `linelist:act:tb_neg:${c.caseId}`, title: "TB Negative" },
      ],
    };
  }
  if (c.currentStage === "TB_POSITIVE_AWAITING_ATT") {
    return {
      kind: "buttons",
      header,
      body,
      buttons: [
        { id: `linelist:act:att_start:${c.caseId}`, title: "Start ATT" },
        { id: `linelist:act:refer:${c.caseId}`, title: "Record Ref Date" },
        { id: `linelist:next`, title: "Skip / Next" },
      ],
    };
  }
  if (c.currentStage === "ATT_INITIATED_ONGOING") {
    return {
      kind: "buttons",
      header,
      body,
      buttons: [
        { id: `linelist:act:complete_tx:${c.caseId}`, title: "Complete Tx" },
        { id: `linelist:next`, title: "Skip / Next" },
      ],
    };
  }
  return {
    kind: "buttons",
    header,
    body,
    buttons: [
      { id: `linelist:act:refer:${c.caseId}`, title: "Mark Referred" },
      { id: `linelist:act:tb_pos_p:${c.caseId}`, title: "Mark TB+ (P)" },
      { id: `linelist:next`, title: "Skip / Next" },
    ],
  };
}

/**
 * Step 4: Quick Date Picker native WhatsApp List drawer (exact IST YYYY-MM-DD IDs).
 */
export function buildQuickDatePickerList(
  action: "refer" | "tb_pos_p" | "tb_pos_ep" | "tb_neg" | "att_start" | "complete_tx",
  caseId: string,
  nowMs = Date.now()
): OutboundWhatsAppMessage {
  const shortId = extractShortCaseId(caseId);
  const istBase = nowMs + 5.5 * 60 * 60 * 1000;
  const isoDaysAgo = (d: number) =>
    new Date(istBase - d * 86_400_000).toISOString().slice(0, 10);

  const labels: Array<{ days: number; title: string }> = [
    { days: 0, title: "Today" },
    { days: 1, title: "Yesterday" },
    { days: 2, title: "2 Days Ago" },
    { days: 3, title: "3 Days Ago" },
    { days: 5, title: "5 Days Ago" },
    { days: 7, title: "7 Days Ago" },
  ];

  const rows: WhatsAppListRow[] = labels.map(({ days, title }) => {
    const iso = isoDaysAgo(days);
    return {
      id: `linelist:date:${action}:${iso}:${caseId}`,
      title: clampText(`${title} (${formatShortDate(iso)})`, META_LIMITS.listRowTitleMax),
      description: clampText(`Set date to ${iso}`, META_LIMITS.listRowDescMax),
    };
  });
  rows.push({
    id: `linelist:date:${action}:custom:${caseId}`,
    title: "Type Custom Date",
    description: "Reply YYYY-MM-DD or DD/MM/YYYY",
  });

  const actionTitle =
    action === "refer"
      ? "Referral Date"
      : action === "tb_pos_p"
      ? "TB+ (P) Dx Date"
      : action === "tb_pos_ep"
      ? "TB+ (EP) Dx Date"
      : action === "att_start"
      ? "ATT Start Date"
      : action === "complete_tx"
      ? "Completion Date"
      : "Result Date";

  return {
    kind: "list",
    header: clampText(`${shortId} · ${actionTitle}`, META_LIMITS.interactiveHeaderMax),
    body: clampText(`Pick the ${actionTitle.toLowerCase()} for case ${shortId}:`, META_LIMITS.interactiveBodyMax),
    buttonText: "Pick Date",
    sections: [
      {
        title: clampText(actionTitle, META_LIMITS.listSectionTitleMax),
        rows,
      },
    ],
  };
}

/**
 * Valid Meta WhatsApp Flow v6.0 JSON template with true calendar `DatePicker` and
 * multi-select `CheckboxGroup` for zero-typing batch case updates when
 * `WHATSAPP_FOLLOWUP_FLOW_ID` is published in Meta Business Manager.
 */
export function buildFollowupFlowJsonTemplate(): Record<string, unknown> {
  return {
    version: "6.0",
    screens: [
      {
        id: "CASE_UPDATE_SCREEN",
        title: "HHXR TB Follow-Up",
        terminal: true,
        data: {
          case_options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
              },
            },
            __example__: [
              { id: "AI-JK-DM-CJ-90006", title: "90006 · 07 Jan · CJ" },
              { id: "AI-JK-DM-CJ-90008", title: "90008 · 09 Jan · PC" },
            ],
          },
          state_code: { type: "string", __example__: "JK" },
        },
        layout: {
          type: "SingleColumnLayout",
          children: [
            {
              type: "CheckboxGroup",
              name: "case_ids",
              label: "Select Case(s) (Zero PII)",
              "data-source": "${data.case_options}",
              required: true,
            },
            {
              type: "RadioButtonsGroup",
              name: "update_action",
              label: "Follow-Up Milestone",
              required: true,
              "data-source": [
                { id: "refer", title: "Mark Referred" },
                { id: "tb_pos_p", title: "TB Positive (P)" },
                { id: "tb_pos_ep", title: "TB Positive (EP)" },
                { id: "tb_neg", title: "TB Negative" },
                { id: "att_start", title: "Start ATT" },
              ],
            },
            {
              type: "DatePicker",
              name: "milestone_date",
              label: "Event Date",
              required: true,
            },
            {
              type: "Footer",
              label: "Review & Stage",
              "on-click-action": {
                name: "complete",
                payload: {
                  state_code: "${data.state_code}",
                  case_ids: "${form.case_ids}",
                  update_action: "${form.update_action}",
                  milestone_date: "${form.milestone_date}",
                },
              },
            },
          ],
        },
      },
    ],
  };
}
