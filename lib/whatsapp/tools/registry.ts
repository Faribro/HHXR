import crypto from "node:crypto";
import type { CanonicalCascadeMetrics } from "../../metrics/cascadeMetrics.ts";
import type { OutboundWhatsAppMessage } from "../client.ts";
import type { AgentToolDescriptor } from "../agentAdapter.ts";
import type { WaBindingRecord, WaPendingWriteRecord, WaRole, WhatsAppStore } from "../store.ts";

export const SUSPECTED_REFERRAL_DAYS = 3;
export const REFERRED_RESULT_DAYS = 7;
export const DIAGNOSED_ATT_DAYS = 3;
export const PENDING_WRITE_TTL_MS = 5 * 60 * 1000; // 5 min lazy expiry

/**
 * Explicit writable follow-up allowlist for WhatsApp two-step write-back.
 * Registration IDs, demographics, intake screening dates, and formulas are NEVER permitted.
 */
export const WHATSAPP_WRITABLE_FIELDS = [
  "referralStatus",
  "referralDate",
  "referralFacility",
  "testResult",
  "tbDiagnosed",
  "diagnosisDate",
  "tbTreatmentStatus",
  "tbTreatmentDate",
  "artStatus",
  "artDate",
  "remarks",
] as const;

export type WritableFieldKey = (typeof WHATSAPP_WRITABLE_FIELDS)[number];
const WRITABLE_FIELD_SET = new Set<string>(WHATSAPP_WRITABLE_FIELDS);

const ALLOWED_ENUMS: Partial<Record<WritableFieldKey, readonly string[]>> = {
  referralStatus: ["Pending", "Referred", "Not Referred", "Completed"],
  tbDiagnosed: ["Yes", "No", "Pending", "Presumptive"],
  tbTreatmentStatus: ["Pending", "Initiated", "On Treatment", "Completed", "Refused"],
  artStatus: ["Pending", "Initiated", "On ART", "NA", "Refused"],
};

export interface CaseSnapshot {
  stateCode: string;
  sheetId: string;
  tabName: string;
  rowNumber: number;
  caseId: string;
  facility: string;
  screeningDate: string;
  fields: Record<WritableFieldKey, string>;
  daysSinceLastEvent: number;
  dueCategory: "referral" | "test_result" | "att_init" | "none";
}

export interface StateDetailSummary {
  stateCode: string;
  stateName: string;
  metrics: CanonicalCascadeMetrics;
  topFacilities: Array<{ facility: string; pending: number }>;
}

import { generateExecutiveDeck } from "../../exports/deckGenerator.ts";
import type { DeckExportFormat } from "../../exports/googleSlidesHydrator.ts";
import type { DeckType } from "../../exports/pptxBuilder.ts";
import {
  compileExcelReport,
  fetchPocsCompilationDataFromSheet,
  hasRealPocsData,
  type ExcelExportView,
  type ExcelReportType,
  type PocsBySettingMap,
  type StateExportBundle,
} from "../../exports/excelCompiler.ts";
import {
  buildEmailIdempotencyKey,
  getStagedEmailStore,
  STAGED_EMAIL_TTL_MS,
  type StagedEmailStore,
} from "../emailStager.ts";
import { lookupProgramKnowledge } from "../okfKnowledge.ts";
import type { PendingReasonsSummary } from "../metricsHelpers.ts";
import {
  formatReconciliationSummaryText,
  type FollowUpProbeItem,
  type StateReconciliationSummary,
} from "../reconciliationEngine.ts";
import {
  buildWriteIdempotencyKey,
  getWriteLedgerStore,
  LEDGER_TTL_MS,
  type WriteLedgerStore,
} from "../writeLedger.ts";

export interface BacklogSummary {
  pendingReferralOverdue: number;
  pendingResultOverdue: number;
  pendingAttOverdue: number;
  totalActionablePending: number;
  totalPendingReferral?: number;
  totalPendingResult?: number;
  totalPendingAtt?: number;
  missingDateReferral?: number;
  missingDateResult?: number;
  missingDateAtt?: number;
  totalMissingDates?: number;
  withinSlaReferral?: number;
  withinSlaResult?: number;
  withinSlaAtt?: number;
  missingReferralDateOnDiagnosedCount?: number;
}

export interface VisionMissingSummary {
  totalConducted: number;
  totalReady: number;
  totalMissingEncounters: number;
  totalMissingDcm: number;
  totalMissingPdf: number;
  partners: Array<{
    name: string;
    missingEncounters: number;
    missingDcm: number;
    missingPdf: number;
  }>;
}

export interface WhatsAppDataProvider {
  getNationalCascade(): Promise<CanonicalCascadeMetrics>;
  getAllStatesSummary(): Promise<StateDetailSummary[]>;
  getStateDetail(stateCode: string): Promise<StateDetailSummary | null>;
  getPendingBacklog(stateCode?: string): Promise<BacklogSummary>;
  getPendingReasons?(stateCode?: string): Promise<PendingReasonsSummary>;
  getWeeklyReconciliation?(
    stateCode?: string,
    mode?: "friday-recap" | "monday-gaps"
  ): Promise<StateReconciliationSummary[]>;
  getFollowUpProbeQueue?(
    stateCode: string,
    limit?: number
  ): Promise<FollowUpProbeItem[]>;
  getStateExportBundle?(
    stateCode: string,
    dateFrom?: string,
    dateTo?: string
  ): Promise<StateExportBundle | null>;
  getMissingVisionFiles(): Promise<VisionMissingSummary>;
  listDueCases(
    stateCode: string,
    category: "referral" | "test_result" | "att_init",
    limit: number
  ): Promise<Array<{ caseId: string; facility: string; daysOverdue: number }>>;
  lookupCaseById(stateCode: string, caseId: string): Promise<CaseSnapshot | null>;
  applySheetWrite(params: {
    stateCode: string;
    sheetId: string;
    tabName: string;
    rowNumber: number;
    caseId: string;
    patch: Record<string, string>;
    actorEmail: string;
  }): Promise<void>;
  invalidateStateCache?(stateCode: string): Promise<void> | void;
  getPocsCompilationData?(
    scopeStates: readonly string[]
  ): Promise<
    | { ok: true; bySetting: PocsBySettingMap; totalRows: number }
    | { ok: false; code: "POCS_SHEET_UNCONFIGURED_OR_EMPTY" | "POCS_SHEET_ACCESS_ERROR"; status?: number }
  >;
}

export interface ToolContext {
  user: WaBindingRecord;
  store: WhatsAppStore;
  data: WhatsAppDataProvider;
  writeMode: "dry-run" | "live";
  writeLedger?: WriteLedgerStore;
  stagedEmailStore?: StagedEmailStore;
  sendDocumentToUser?: (doc: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    caption: string;
  }) => Promise<{ ok: boolean; errorCode?: string }>;
  nowMs?: () => number;
}

export interface ToolResult {
  ok: boolean;
  status: 200 | 400 | 403 | 404 | 409;
  message: OutboundWhatsAppMessage;
  errorCode?: string;
  skipLlmFollowup?: boolean;
}

export interface RegisteredWhatsAppTool extends AgentToolDescriptor {
  execute: (ctx: ToolContext, args: Record<string, unknown>) => Promise<ToolResult>;
}

/**
 * Neutralizes spreadsheet formula injection on free-text fields (`=`, `+`, `-`, `@`).
 */
export function neutralizeFormulaInjection(value: string): string {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s.replace(/^[=+\-@\t\r]+/, "").trim()}`;
  }
  return s;
}

/**
 * Parses and validates `YYYY-MM-DD` or `DD/MM/YYYY` dates, rejecting future or malformed values.
 */
export function normalizeClinicalInputDate(
  raw: string,
  nowMs = Date.now()
): { ok: true; iso: string } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  let iso = "";
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);

  if (isoMatch) {
    iso = s;
  } else if (dmyMatch) {
    iso = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  } else {
    return { ok: false, error: `Invalid date "${s}". Use YYYY-MM-DD or DD/MM/YYYY.` };
  }

  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m! - 1 || dt.getUTCDate() !== d) {
    return { ok: false, error: `Invalid calendar date "${s}".` };
  }
  const maxMs = nowMs + 24 * 60 * 60 * 1000;
  if (dt.getTime() > maxMs) {
    return { ok: false, error: `Future date "${s}" is not permitted.` };
  }
  return { ok: true, iso };
}

export function computeRowHash(fields: Record<string, string>): string {
  const canonical = WHATSAPP_WRITABLE_FIELDS.map((k) => `${k}=${fields[k] ?? ""}`).join("|");
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function fmt(n: number): string {
  return n.toLocaleString("en-IN");
}

function assertStateScope(user: WaBindingRecord, stateCode: string): string | null {
  const upper = String(stateCode || "").trim().toUpperCase();
  if (!upper) return null;
  if (user.role === "PM") return upper;
  return user.states.map((s) => s.toUpperCase()).includes(upper) ? upper : null;
}

function formatMetricsCard(title: string, m: CanonicalCascadeMetrics): string {
  return [
    `*${title}*`,
    `Screened: ${fmt(m.screened)}`,
    `Suspected: ${fmt(m.suspected)} (${m.suspectedPct}%)`,
    `Referred: ${fmt(m.referred)} (${m.referredPct}% of suspected)`,
    `Diagnosed: ${fmt(m.diagnosedTotal)} (${fmt(m.diagnosedTb)} TB+ | ${fmt(m.diagnosedHiv)} HIV+ | ${fmt(m.tbHivCoinfected)} Co-inf.)`,
    `TB Tx: ${fmt(m.tbTreatmentInitiated)}/${fmt(m.diagnosedTb)} (${m.tbLinkagePct}%)`,
    `ART: ${fmt(m.artInitiated)}/${fmt(m.diagnosedHiv)} (${m.artLinkagePct}%)`,
    `Pending: ${fmt(m.pendingFollowUp)} (${m.pendingPct}% of suspected)`,
  ].join("\n");
}

function denyResult(status: 403 | 400 | 404 | 409, code: string, text: string): ToolResult {
  return {
    ok: false,
    status,
    errorCode: code,
    message: { kind: "text", body: text },
  };
}

export const WHATSAPP_TOOL_REGISTRY: readonly RegisteredWhatsAppTool[] = [
  {
    name: "lookup_program_knowledge",
    description: "Read-only lookup of curated SAMADHAAN HHXR operational definitions, P&OCS_HHXR_P2 vs AKROSS/DAVO scope, overdue SLAs, missing-date rules, Remarks taxonomy, RBAC write safety policy, and WhatsApp SOPs.",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
    async execute(_ctx, args) {
      const q = String(args.query || "").trim();
      const hit = lookupProgramKnowledge(q);
      return {
        ok: true,
        status: 200,
        message: {
          kind: "text",
          body: hit.content,
        },
      };
    },
  },
  {
    name: "get_national_cascade",
    description: "Read-only reconciled national TB/HIV screening cascade totals across all 8 states.",
    allowedRoles: ["PM"],
    parametersSchema: { type: "object", properties: {} },
    async execute(ctx) {
      if (ctx.user.role !== "PM") {
        return denyResult(403, "FORBIDDEN_ROLE", "National summary is restricted to Program Manager (PM).");
      }
      const m = await ctx.data.getNationalCascade();
      return {
        ok: true,
        status: 200,
        message: {
          kind: "buttons",
          header: "National Cascade (8 States)",
          body: formatMetricsCard("SAMADHAAN HHXR National", m),
          buttons: [
            { id: "menu:states", title: "8-State Rank" },
            { id: "menu:pending", title: "Pending Backlog" },
            { id: "menu:missing", title: "Missing Files" },
          ],
        },
      };
    },
  },
  {
    name: "get_state_breakdown",
    description: "Read-only compact 8-state summary ranked by pending backlog.",
    allowedRoles: ["PM"],
    parametersSchema: { type: "object", properties: {} },
    async execute(ctx) {
      if (ctx.user.role !== "PM") {
        return denyResult(403, "FORBIDDEN_ROLE", "State breakdown is restricted to Program Manager (PM).");
      }
      const states = await ctx.data.getAllStatesSummary();
      const sorted = [...states].sort(
        (a, b) => b.metrics.pendingFollowUp - a.metrics.pendingFollowUp
      );
      const lines = sorted.map(
        (s, i) =>
          `${i + 1}. ${s.stateCode}: Scr ${fmt(s.metrics.screened)} | Susp ${fmt(s.metrics.suspected)} | Pend ${fmt(s.metrics.pendingFollowUp)}`
      );
      return {
        ok: true,
        status: 200,
        message: {
          kind: "list",
          header: "8-State Breakdown",
          body: lines.join("\n") || "No state data available.",
          buttonText: "Inspect State",
          sections: [
            {
              title: "Select State",
              rows: sorted.slice(0, 10).map((s) => ({
                id: `state:${s.stateCode}`,
                title: `${s.stateName} (${s.stateCode})`,
                description: `Pending ${fmt(s.metrics.pendingFollowUp)} | TB Tx ${s.metrics.tbLinkagePct}%`,
              })),
            },
          ],
        },
      };
    },
  },
  {
    name: "get_state_detail",
    description: "Read-only single-state KPI breakdown and top pending facilities.",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: { stateCode: { type: "string" } },
      required: ["stateCode"],
    },
    async execute(ctx, args) {
      const requested = String(args.stateCode || ctx.user.states[0] || "").trim().toUpperCase();
      const allowed = assertStateScope(ctx.user, requested);
      if (!allowed) {
        return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${requested}. You are scoped to: ${ctx.user.states.join(", ")}.`);
      }
      const detail = await ctx.data.getStateDetail(allowed);
      if (!detail) {
        return denyResult(404, "STATE_NOT_FOUND", `No data found for state ${allowed}.`);
      }
      const facLines = detail.topFacilities
        .slice(0, 4)
        .map((f) => `• ${f.facility}: ${fmt(f.pending)} pending`);
      const body = [
        formatMetricsCard(`${detail.stateName} (${detail.stateCode})`, detail.metrics),
        facLines.length > 0 ? `\n*Top Pending Facilities*\n${facLines.join("\n")}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      return {
        ok: true,
        status: 200,
        message:
          ctx.user.role === "PM"
            ? {
                kind: "buttons",
                header: `${detail.stateCode} Overview`,
                body,
                buttons: [
                  { id: "menu:national", title: "National KPI" },
                  { id: "menu:states", title: "8-State Rank" },
                  { id: "menu:pending", title: "Pending Backlog" },
                ],
              }
            : {
                kind: "buttons",
                header: `${detail.stateCode} Overview`,
                body,
                buttons: [
                  { id: "menu:due_list", title: "Due Cases" },
                  { id: "menu:pending", title: "Backlog" },
                  { id: "menu:home", title: "Main Menu" },
                ],
              },
      };
    },
  },
  {
    name: "get_pending_backlog",
    description: "Counts overdue pending follow-up buckets (referral >=3d, test >=7d, ATT >=3d).",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: { stateCode: { type: "string" } },
    },
    async execute(ctx, args) {
      let scopeCode: string | undefined;
      if (ctx.user.role === "PM") {
        scopeCode = args.stateCode ? String(args.stateCode).trim().toUpperCase() : undefined;
      } else {
        const requested = String(args.stateCode || ctx.user.states[0] || "").trim().toUpperCase();
        const allowed = assertStateScope(ctx.user, requested);
        if (!allowed) {
          return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${requested}.`);
        }
        scopeCode = allowed;
      }
      const b = await ctx.data.getPendingBacklog(scopeCode);
      const label = scopeCode ? `${scopeCode} Pending & Overdue Backlog` : "National Pending & Overdue Backlog";
      const hasSplit =
        typeof b.totalPendingReferral === "number" ||
        typeof b.totalPendingResult === "number" ||
        typeof b.totalPendingAtt === "number";
      const refLine = hasSplit
        ? `• Referral pending: ${fmt(b.totalPendingReferral ?? 0)} (${fmt(b.pendingReferralOverdue)} overdue >=${SUSPECTED_REFERRAL_DAYS}d${b.missingDateReferral ? `, ${fmt(b.missingDateReferral)} missing date` : ""})`
        : `• Referral overdue (>=${SUSPECTED_REFERRAL_DAYS}d): ${fmt(b.pendingReferralOverdue)}`;
      const resLine = hasSplit
        ? `• Test result pending: ${fmt(b.totalPendingResult ?? 0)} (${fmt(b.pendingResultOverdue)} overdue >=${REFERRED_RESULT_DAYS}d${b.missingDateResult ? `, ${fmt(b.missingDateResult)} missing date` : ""})`
        : `• Test result overdue (>=${REFERRED_RESULT_DAYS}d): ${fmt(b.pendingResultOverdue)}`;
      const attLine = hasSplit
        ? `• TB/ART Tx pending: ${fmt(b.totalPendingAtt ?? 0)} (${fmt(b.pendingAttOverdue)} overdue >=${DIAGNOSED_ATT_DAYS}d${b.missingDateAtt ? `, ${fmt(b.missingDateAtt)} missing date` : ""})`
        : `• ATT init overdue (>=${DIAGNOSED_ATT_DAYS}d): ${fmt(b.pendingAttOverdue)}`;

      const body = [
        label,
        `Total Pending: ${fmt(b.totalActionablePending)}`,
        refLine,
        resLine,
        attLine,
        b.totalMissingDates && b.totalMissingDates > 0
          ? `Note: ${fmt(b.totalMissingDates)} pending rows have missing/unparsed dates.`
          : "",
        b.missingReferralDateOnDiagnosedCount && b.missingReferralDateOnDiagnosedCount > 0
          ? `Data quality: ${fmt(b.missingReferralDateOnDiagnosedCount)} diagnosed/treated cases are missing Col S referral dates (counted as implicitly referred).`
          : "",
      ]
        .filter(Boolean)
        .join("\n");

      return {
        ok: true,
        status: 200,
        message:
          ctx.user.role === "PM"
            ? {
                kind: "buttons",
                header: "Pending Backlog",
                body,
                buttons: [
                  { id: scopeCode ? `reasons:${scopeCode}` : "reasons:ALL", title: "Pending Reasons" },
                  { id: "menu:states", title: "8-State Rank" },
                ],
              }
            : {
                kind: "buttons",
                header: "Pending Backlog",
                body,
                buttons: [
                  { id: `reasons:${scopeCode}`, title: "Pending Reasons" },
                  { id: "due:referral", title: "Referral Due" },
                  { id: "due:att_init", title: "ATT Due" },
                ],
              },
      };
    },
  },
  {
    name: "get_pending_reasons",
    description: "Read-only non-PII summary of Remarks/status reasons on pending follow-up rows (e.g. released, transferred, sputum pending, no remarks).",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: { stateCode: { type: "string" } },
    },
    async execute(ctx, args) {
      let scopeCode: string | undefined;
      if (ctx.user.role === "PM") {
        const raw = String(args.stateCode || "").trim().toUpperCase();
        scopeCode = raw && raw !== "ALL" ? raw : undefined;
      } else {
        const requested = String(args.stateCode || ctx.user.states[0] || "").trim().toUpperCase();
        const allowed = assertStateScope(ctx.user, requested);
        if (!allowed) {
          return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${requested}. You are scoped to: ${ctx.user.states.join(", ")}.`);
        }
        scopeCode = allowed;
      }

      if (!ctx.data.getPendingReasons) {
        return denyResult(404, "REASONS_UNAVAILABLE", "Pending remarks summary is unavailable right now.");
      }

      const summary = await ctx.data.getPendingReasons(scopeCode);
      const label = scopeCode ? `${scopeCode} Pending Reasons` : "National Pending Reasons";
      const lines = summary.reasons.map((x) => `• ${x.reason}: ${fmt(x.count)}`);
      const body = [
        label,
        `Total pending: ${fmt(summary.totalPending)} (${fmt(summary.withRemarks)} with remarks, ${fmt(summary.withoutRemarks)} blank)`,
        lines.length > 0 ? lines.join("\n") : "• No pending rows found.",
      ].join("\n");

      return {
        ok: true,
        status: 200,
        message:
          ctx.user.role === "PM"
            ? {
                kind: "buttons",
                header: "Pending Reasons",
                body,
                buttons: [
                  { id: scopeCode ? `backlog:${scopeCode}` : "menu:pending", title: "Pending Backlog" },
                  { id: "menu:states", title: "8-State Rank" },
                ],
              }
            : {
                kind: "buttons",
                header: "Pending Reasons",
                body,
                buttons: [
                  { id: "due:referral", title: "Referral Due" },
                  { id: "due:att_init", title: "ATT Due" },
                  { id: `state:${scopeCode}`, title: "State Summary" },
                ],
              },
      };
    },
  },
  {
    name: "get_missing_vision_files",
    description: "Reconciled AKROSS + DAVO encounter-level and per-modality missing file counts.",
    allowedRoles: ["PM"],
    parametersSchema: { type: "object", properties: {} },
    async execute(ctx) {
      if (ctx.user.role !== "PM") {
        return denyResult(403, "FORBIDDEN_ROLE", "Medical Files summary is restricted to Program Manager (PM).");
      }
      const v = await ctx.data.getMissingVisionFiles();
      const lines = [
        "*Medical Files Missing Summary*",
        `Conducted: ${fmt(v.totalConducted)} | Ready: ${fmt(v.totalReady)}`,
        `Pending Encounters (>=1 file): ${fmt(v.totalMissingEncounters)}`,
        `Per-Modality Gap: ${fmt(v.totalMissingDcm)} DCM | ${fmt(v.totalMissingPdf)} PDF`,
        "",
        ...v.partners.map(
          (p) =>
            `• ${p.name}: ${fmt(p.missingEncounters)} enc. (${fmt(p.missingDcm)} DCM / ${fmt(p.missingPdf)} PDF)`
        ),
      ];
      return {
        ok: true,
        status: 200,
        message: {
          kind: "buttons",
          header: "Missing Files",
          body: lines.join("\n"),
          buttons: [
            { id: "menu:national", title: "National KPI" },
            { id: "menu:states", title: "8-State Rank" },
          ],
        },
      };
    },
  },
  {
    name: "list_due_cases",
    description: "Lists coded overdue case IDs (zero inmate names or HIV labels) for authorized state.",
    allowedRoles: ["SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: {
        stateCode: { type: "string" },
        category: { type: "string", enum: ["referral", "test_result", "att_init"] },
        limit: { type: "number" },
      },
      required: ["stateCode", "category"],
    },
    async execute(ctx, args) {
      if (ctx.user.role === "PM") {
        return denyResult(403, "FORBIDDEN_ROLE", "PM sessions are strictly read-only aggregate views.");
      }
      const requested = String(args.stateCode || ctx.user.states[0] || "").trim().toUpperCase();
      const allowed = assertStateScope(ctx.user, requested);
      if (!allowed) {
        return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${requested}.`);
      }
      const catRaw = String(args.category || "referral");
      const category: "referral" | "test_result" | "att_init" =
        catRaw === "test_result" || catRaw === "att_init" ? catRaw : "referral";
      const limit = Math.max(1, Math.min(8, Number(args.limit || 8)));

      const items = await ctx.data.listDueCases(allowed, category, limit);
      if (items.length === 0) {
        return {
          ok: true,
          status: 200,
          message: {
            kind: "text",
            body: `No overdue ${category.replace("_", " ")} cases found in ${allowed}.`,
          },
        };
      }
      const lines = items.map(
        (c, idx) => `${idx + 1}. ${c.caseId} · ${c.facility} · ${c.daysOverdue}d`
      );
      return {
        ok: true,
        status: 200,
        message: {
          kind: "list",
          header: `${allowed} Due (${category})`,
          body: `${lines.join("\n")}\n\nTap a case ID to view status.`,
          buttonText: "Select Case",
          sections: [
            {
              title: "Overdue Cases",
              rows: items.slice(0, 10).map((c) => ({
                id: `case:${allowed}:${c.caseId}`,
                title: c.caseId,
                description: `${c.facility} · ${c.daysOverdue}d overdue`,
              })),
            },
          ],
        },
      };
    },
  },
  {
    name: "lookup_case_by_id",
    description: "Looks up a single coded case row in authorized state Sheet A with quick-update buttons.",
    allowedRoles: ["SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: {
        stateCode: { type: "string" },
        caseId: { type: "string" },
      },
      required: ["caseId"],
    },
    async execute(ctx, args) {
      if (ctx.user.role === "PM") {
        return denyResult(403, "FORBIDDEN_ROLE", "Case-level lookup is restricted to SPM / M&E.");
      }
      const requested = String(args.stateCode || ctx.user.states[0] || "").trim().toUpperCase();
      const allowed = assertStateScope(ctx.user, requested);
      if (!allowed) {
        return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${requested}.`);
      }
      const caseId = String(args.caseId || "").trim().toUpperCase();
      const snap = await ctx.data.lookupCaseById(allowed, caseId);
      if (!snap) {
        return denyResult(404, "CASE_NOT_FOUND", `Case ${caseId} was not found in ${allowed}.`);
      }
      const body = [
        `*Case ${snap.caseId}* (${snap.stateCode})`,
        `Facility: ${snap.facility}`,
        `Screening: ${snap.screeningDate || "—"}`,
        `Referral: ${snap.fields.referralStatus || "Pending"} ${snap.fields.referralDate ? `(${snap.fields.referralDate})` : ""}`.trim(),
        `Test/Dx: ${snap.fields.testResult || "Pending"} ${snap.fields.tbDiagnosed ? `| TB: ${snap.fields.tbDiagnosed}` : ""}`.trim(),
        `TB Tx: ${snap.fields.tbTreatmentStatus || "Pending"} ${snap.fields.tbTreatmentDate ? `(${snap.fields.tbTreatmentDate})` : ""}`.trim(),
      ].join("\n");

      if (!ctx.user.canWriteSheets) {
        return {
          ok: true,
          status: 200,
          message: { kind: "text", body: `${body}\n\n(Read-only Viewer access)` },
        };
      }

      return {
        ok: true,
        status: 200,
        message: {
          kind: "buttons",
          header: `Case ${snap.caseId}`,
          body,
          buttons: [
            { id: `upd:ref:${snap.stateCode}:${snap.caseId}`, title: "Update Referral" },
            { id: `upd:res:${snap.stateCode}:${snap.caseId}`, title: "Update Result" },
            { id: `upd:tx:${snap.stateCode}:${snap.caseId}`, title: "Update Treatment" },
          ],
        },
      };
    },
  },
  {
    name: "get_weekly_reconciliation",
    description: "Read-only screening-date audit and PC Sheet vs SPM Tracker suspected-case reconciliation for current week (friday-recap) or completed week (monday-gaps).",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: {
        stateCode: { type: "string" },
        mode: { type: "string", enum: ["friday-recap", "monday-gaps"] },
      },
    },
    async execute(ctx, args) {
      let scopeCode: string | undefined;
      if (ctx.user.role === "PM") {
        const raw = String(args.stateCode || "").trim().toUpperCase();
        scopeCode = raw && raw !== "ALL" ? raw : undefined;
      } else {
        const requested = String(args.stateCode || ctx.user.states[0] || "").trim().toUpperCase();
        const allowed = assertStateScope(ctx.user, requested);
        if (!allowed) {
          return denyResult(
            403,
            "CROSS_STATE_FORBIDDEN",
            `Access denied for state ${requested}. You are scoped to: ${ctx.user.states.join(", ")}.`
          );
        }
        scopeCode = allowed;
      }

      if (!ctx.data.getWeeklyReconciliation) {
        return denyResult(
          404,
          "RECONCILIATION_UNAVAILABLE",
          "Weekly PC vs SPM reconciliation is unavailable right now."
        );
      }

      const rawMode = String(args.mode || "friday-recap").trim().toLowerCase();
      const mode: "friday-recap" | "monday-gaps" =
        rawMode === "monday-gaps" ? "monday-gaps" : "friday-recap";
      const rows = await ctx.data.getWeeklyReconciliation(scopeCode, mode);
      if (!rows || rows.length === 0) {
        return denyResult(404, "STATE_NOT_FOUND", "No reconciliation data found for requested scope.");
      }

      if (rows.length === 1) {
        return {
          ok: true,
          status: 200,
          message: { kind: "text", body: formatReconciliationSummaryText(rows[0]!) },
        };
      }

      const lines = [
        `8-State PC vs SPM Reconciliation (${rows[0]!.weekWindow.startIso} to ${rows[0]!.weekWindow.endIso})`,
        ...rows.map(
          (r) =>
            `• ${r.stateCode}: ${r.pcStatus === "UPDATED_THIS_WEEK" ? `${r.screeningDatesThisWeek.length}d PC` : r.pcStatus === "MISSING_IN_PC_SHEET" ? `missing ${r.missingPcDates.length}d PC` : "0d wk"} | ${r.suspectedMissingInSpmCount} missing SPM | ${r.suspectedStaleInSpmCount} stale`
        ),
      ];
      return {
        ok: true,
        status: 200,
        message: { kind: "text", body: lines.join("\n") },
      };
    },
  },
  {
    name: "generate_excel_report",
    description: "Compiles a zero-PII, formula-driven .xlsx workbook (hhxr_cascade 4-tab or optional facility_distribution 5th tab, or pocs_compilation 5-tab) and either sends it straight into WhatsApp chat or stages a 2-button Confirm & Send email card.",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: {
        reportType: { type: "string", enum: ["hhxr_cascade", "pocs_compilation"] },
        view: { type: "string", enum: ["standard", "facility_distribution"] },
        stateCodes: { type: "array", items: { type: "string" } },
        stateCode: { type: "string" },
        dateFrom: { type: "string" },
        dateTo: { type: "string" },
        delivery: { type: "string", enum: ["chat", "email"] },
        toEmail: { type: "string" },
        ccEmails: { type: "array", items: { type: "string" } },
      },
    },
    async execute(ctx, args) {
      const ALL_8 = ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"];
      const rawList = Array.isArray(args.stateCodes)
        ? args.stateCodes.map((s) => String(s || "").trim().toUpperCase()).filter(Boolean)
        : args.stateCode
        ? [String(args.stateCode).trim().toUpperCase()]
        : [];
      const wantsNational =
        rawList.length === 0 ||
        rawList.includes("ALL") ||
        rawList.includes("NATIONAL");

      let scopeStates: string[];
      if (ctx.user.role === "PM") {
        scopeStates = wantsNational
          ? [...ALL_8]
          : rawList.filter((c) => ALL_8.includes(c));
        if (scopeStates.length === 0) {
          return denyResult(400, "INVALID_STATE", "No valid active HHXR state code provided.");
        }
      } else {
        // SPM / ME strictly locked to assigned states (deny national or out-of-scope)
        if (wantsNational && rawList.some((c) => c === "ALL" || c === "NATIONAL")) {
          return denyResult(
            403,
            "CROSS_STATE_FORBIDDEN",
            `National exports are restricted to PM. You are scoped to: ${ctx.user.states.join(", ")}.`
          );
        }
        const requested = rawList.length > 0 ? rawList : [ctx.user.states[0] || ""];
        const allowedSet = new Set(ctx.user.states.map((s) => s.toUpperCase()));
        const unauthorized = requested.filter((c) => !allowedSet.has(c));
        if (unauthorized.length > 0) {
          return denyResult(
            403,
            "CROSS_STATE_FORBIDDEN",
            `Access denied for ${unauthorized.join(", ")}. You are scoped to: ${ctx.user.states.join(", ")}.`
          );
        }
        scopeStates = requested;
      }

      const rawType = String(args.reportType || "hhxr_cascade").trim().toLowerCase();
      const reportType: ExcelReportType =
        rawType === "pocs_compilation" ? "pocs_compilation" : "hhxr_cascade";
      const view: ExcelExportView =
        String(args.view || "standard").trim().toLowerCase() === "facility_distribution"
          ? "facility_distribution"
          : "standard";
      const delivery =
        String(args.delivery || "chat").trim().toLowerCase() === "email"
          ? "email"
          : "chat";
      const dateFrom = args.dateFrom ? String(args.dateFrom).trim().slice(0, 10) : undefined;
      const dateTo = args.dateTo ? String(args.dateTo).trim().slice(0, 10) : undefined;
      const now = (ctx.nowMs ?? Date.now)();

      const scopeLabel = scopeStates.length === 8 ? "National" : scopeStates.join("_");
      const datePart = new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const filename = `SAMADHAAN_${reportType}_${scopeLabel}_${datePart}.xlsx`.replace(/[^a-zA-Z0-9_.-]/g, "_");

      if (delivery === "email") {
        const toEmail = String(args.toEmail || ctx.user.email || "").trim().toLowerCase();
        if (!toEmail || !toEmail.includes("@")) {
          return denyResult(400, "INVALID_EMAIL", "A valid recipient email address is required.");
        }
        const ccEmails = Array.isArray(args.ccEmails)
          ? args.ccEmails
              .map((e) => String(e || "").trim().toLowerCase())
              .filter((e) => e.includes("@") && e !== toEmail)
          : [];
        const token = crypto.randomBytes(8).toString("hex");
        const subject = `SAMADHAAN HHXR — ${scopeStates.length === 8 ? "National" : scopeStates.join(", ")} ${reportType === "pocs_compilation" ? "P&OCS 5-Tab" : "Cascade"} Report (${datePart})`;

        const stagedStore = ctx.stagedEmailStore ?? getStagedEmailStore();
        await stagedStore.save({
          token,
          waIdHash: ctx.user.waIdHash,
          actorEmail: ctx.user.email,
          role: ctx.user.role,
          reportType,
          scopeStates,
          dateFrom,
          dateTo,
          toEmail,
          ccEmails,
          subject,
          filename,
          createdAt: now,
          expiresAt: now + STAGED_EMAIL_TTL_MS,
          consumed: false,
        });

        const body = [
          `To: ${toEmail}`,
          ccEmails.length > 0 ? `CC: ${ccEmails.join(", ")}` : "CC: None",
          `Subject: ${subject}`,
          `Attachment: ${filename}`,
          "",
          "Fresh zero-PII workbook will be compiled on confirmation. Expires in 15 min.",
        ].join("\n");

        return {
          ok: true,
          status: 200,
          message: {
            kind: "buttons",
            header: "Confirm Email Attachment",
            body,
            buttons: [
              { id: `email_confirm:${token}`, title: "Confirm & Send" },
              { id: `email_cancel:${token}`, title: "Cancel" },
            ],
          },
        };
      }

      // Direct WhatsApp chat document delivery
      let pocsBySetting: PocsBySettingMap | undefined;
      if (reportType === "pocs_compilation") {
        const fetched = ctx.data.getPocsCompilationData
          ? await ctx.data.getPocsCompilationData(scopeStates)
          : await fetchPocsCompilationDataFromSheet(
              process.env.POCS_COMPILATION_SHEET_ID || "",
              scopeStates
            );
        if (!fetched.ok || !hasRealPocsData(fetched.bySetting)) {
          return {
            ok: false,
            status: 409,
            errorCode: "POCS_SHEET_UNCONFIGURED_OR_EMPTY",
            skipLlmFollowup: true,
            message: {
              kind: "text",
              body: "The P&OCS 5-tab compilation sheet isn't connected yet (or returned no rows for this scope). I didn't send a blank file — say 'send HH X-Ray facility Excel' and I'll send the live facility-wise workbook right away.",
            },
          };
        }
        pocsBySetting = fetched.bySetting;
      }

      const bundles: StateExportBundle[] = [];
      let totalScreened = 0;
      let totalPending = 0;
      let allTimeScreened = 0;
      if (reportType === "hhxr_cascade" && ctx.data.getStateExportBundle) {
        for (const sc of scopeStates) {
          const b = await ctx.data.getStateExportBundle(sc, dateFrom, dateTo);
          if (b) {
            bundles.push(b);
            totalScreened += b.metrics.screened;
            totalPending += b.metrics.pendingFollowUp;
          }
          if (dateFrom || dateTo) {
            const fullB = await ctx.data.getStateExportBundle(sc, undefined, undefined);
            if (fullB) allTimeScreened += fullB.metrics.screened;
          }
        }
      }

      const compiled =
        reportType === "pocs_compilation"
          ? await compileExcelReport({
              reportType: "pocs_compilation",
              scopeStates,
              dateFrom,
              dateTo,
              delivery: "chat",
              bySetting: pocsBySetting,
              sourceNotice: "Live P&OCS_COMPILATION_SHEET_ID data",
              nowMs: now,
            })
          : await compileExcelReport({
              reportType: "hhxr_cascade",
              scopeStates,
              dateFrom,
              dateTo,
              delivery: "chat",
              view,
              states: bundles,
              nowMs: now,
            });

      const scopeText = scopeStates.length === 8 ? "National (8 states)" : scopeStates.join(", ");
      const excludedRows = dateFrom || dateTo ? Math.max(0, allTimeScreened - totalScreened) : 0;
      const dateCaveat =
        excludedRows > 0
          ? ` Filtered to ${dateFrom || "start"}–${dateTo || "latest"} — excludes ${fmt(excludedRows)} older/undated rows included in the all-time total.`
          : "";
      const summary =
        reportType === "pocs_compilation"
          ? `Sent ${compiled.filename} (${scopeText}, live 5-tab P&OCS compilation).`
          : `Sent ${compiled.filename} (${scopeText}) — ${fmt(totalScreened)} screened, ${fmt(totalPending)} pending follow-up.${dateCaveat}`;

      if (ctx.sendDocumentToUser) {
        const sent = await ctx.sendDocumentToUser({
          buffer: compiled.buffer,
          filename: compiled.filename,
          mimeType: compiled.mimeType,
          caption: summary,
        });
        if (!sent.ok) {
          return {
            ok: false,
            status: 409,
            errorCode: sent.errorCode || "MEDIA_SEND_FAILED",
            skipLlmFollowup: true,
            message: {
              kind: "text",
              body: "I compiled the workbook cleanly, but WhatsApp document upload hit a temporary hiccup. Please try again in a moment.",
            },
          };
        }
      }

      return {
        ok: true,
        status: 200,
        skipLlmFollowup: true,
        message: { kind: "text", body: summary },
      };
    },
  },
  {
    name: "generate_presentation_deck",
    description: "Generates a zero-PII, data-verified 6-slide PowerPoint (.pptx) or PDF executive review deck (via Google Slides template if configured or native pptxgenjs) and either sends it into WhatsApp chat or stages a 2-button Confirm & Send email card.",
    allowedRoles: ["PM", "SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: {
        deckType: { type: "string", enum: ["hhxr_executive", "national_review"] },
        states: { type: "array", items: { type: "string" } },
        stateCode: { type: "string" },
        format: { type: "string", enum: ["pptx", "pdf"] },
        delivery: { type: "string", enum: ["chat", "email"] },
        toEmail: { type: "string" },
        ccEmails: { type: "array", items: { type: "string" } },
        periodLabel: { type: "string" },
      },
    },
    async execute(ctx, args) {
      const ALL_8 = ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"];
      const rawList = Array.isArray(args.states)
        ? args.states.map((s) => String(s || "").trim().toUpperCase()).filter(Boolean)
        : args.stateCode
        ? [String(args.stateCode).trim().toUpperCase()]
        : [];
      const wantsNational =
        rawList.length === 0 ||
        rawList.includes("ALL") ||
        rawList.includes("NATIONAL");

      let scopeStates: string[];
      if (ctx.user.role === "PM") {
        scopeStates = wantsNational
          ? [...ALL_8]
          : rawList.filter((c) => ALL_8.includes(c));
        if (scopeStates.length === 0) {
          return denyResult(400, "INVALID_STATE", "No valid active HHXR state code provided.");
        }
      } else {
        if (wantsNational && rawList.some((c) => c === "ALL" || c === "NATIONAL")) {
          return denyResult(
            403,
            "CROSS_STATE_FORBIDDEN",
            `National decks are restricted to PM. You are scoped to: ${ctx.user.states.join(", ")}.`
          );
        }
        const requested = rawList.length > 0 ? rawList : [ctx.user.states[0] || ""];
        const allowedSet = new Set(ctx.user.states.map((s) => s.toUpperCase()));
        const unauthorized = requested.filter((c) => !allowedSet.has(c));
        if (unauthorized.length > 0) {
          return denyResult(
            403,
            "CROSS_STATE_FORBIDDEN",
            `Access denied for ${unauthorized.join(", ")}. You are scoped to: ${ctx.user.states.join(", ")}.`
          );
        }
        scopeStates = requested;
      }

      const deckType: DeckType =
        String(args.deckType || "hhxr_executive").trim().toLowerCase() === "national_review"
          ? "national_review"
          : "hhxr_executive";
      const format: DeckExportFormat =
        String(args.format || "pptx").trim().toLowerCase() === "pdf" ? "pdf" : "pptx";
      const delivery =
        String(args.delivery || "chat").trim().toLowerCase() === "email"
          ? "email"
          : "chat";
      const periodLabel = args.periodLabel ? String(args.periodLabel).trim().slice(0, 64) : undefined;
      const now = (ctx.nowMs ?? Date.now)();
      const scopeSlug = scopeStates.length === 8 ? "National" : scopeStates.join("_");
      const datePart = new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const filename = `SAMADHAAN_${deckType}_${scopeSlug}_${datePart}.${format}`.replace(/[^a-zA-Z0-9_.-]/g, "_");

      if (delivery === "email") {
        const toEmail = String(args.toEmail || ctx.user.email || "").trim().toLowerCase();
        if (!toEmail || !toEmail.includes("@")) {
          return denyResult(400, "INVALID_EMAIL", "A valid recipient email address is required.");
        }
        const ccEmails = Array.isArray(args.ccEmails)
          ? args.ccEmails
              .map((e) => String(e || "").trim().toLowerCase())
              .filter((e) => e.includes("@") && e !== toEmail)
          : [];
        const token = crypto.randomBytes(8).toString("hex");
        const subject = `SAMADHAAN HHXR — ${scopeStates.length === 8 ? "National" : scopeStates.join(", ")} Executive Presentation (${datePart})`;

        const stagedStore = ctx.stagedEmailStore ?? getStagedEmailStore();
        await stagedStore.save({
          token,
          waIdHash: ctx.user.waIdHash,
          actorEmail: ctx.user.email,
          role: ctx.user.role,
          artifactKind: "deck",
          reportType: "hhxr_cascade",
          deckType,
          format,
          periodLabel,
          scopeStates,
          toEmail,
          ccEmails,
          subject,
          filename,
          createdAt: now,
          expiresAt: now + STAGED_EMAIL_TTL_MS,
          consumed: false,
        });

        const body = [
          `To: ${toEmail}`,
          ccEmails.length > 0 ? `CC: ${ccEmails.join(", ")}` : "CC: None",
          `Subject: ${subject}`,
          `Attachment: ${filename}`,
          "",
          "Fresh zero-PII deck will be generated on confirmation. Expires in 15 min.",
        ].join("\n");

        return {
          ok: true,
          status: 200,
          message: {
            kind: "buttons",
            header: "Confirm Email Attachment",
            body,
            buttons: [
              { id: `email_confirm:${token}`, title: "Confirm & Send" },
              { id: `email_cancel:${token}`, title: "Cancel" },
            ],
          },
        };
      }

      const bundles: StateExportBundle[] = [];
      let totalScreened = 0;
      let totalPending = 0;
      if (ctx.data.getStateExportBundle) {
        for (const sc of scopeStates) {
          const b = await ctx.data.getStateExportBundle(sc);
          if (b) {
            bundles.push(b);
            totalScreened += b.metrics.screened;
            totalPending += b.metrics.pendingFollowUp;
          }
        }
      }

      const generated = await generateExecutiveDeck({
        deckType,
        scopeStates,
        states: bundles,
        format,
        delivery: "chat",
        periodLabel,
        nowMs: now,
      });

      const scopeText = scopeStates.length === 8 ? "National (8 states)" : scopeStates.join(", ");
      const summary = `Sent ${generated.filename} (${scopeText}, ${generated.slideCount} slides) — ${fmt(totalScreened)} screened, ${fmt(totalPending)} pending follow-up.`;

      if (ctx.sendDocumentToUser) {
        const sent = await ctx.sendDocumentToUser({
          buffer: generated.buffer,
          filename: generated.filename,
          mimeType: generated.mimeType,
          caption: summary,
        });
        if (!sent.ok) {
          return {
            ok: false,
            status: 409,
            errorCode: sent.errorCode || "MEDIA_SEND_FAILED",
            message: {
              kind: "text",
              body: `Built ${generated.filename} cleanly, but WhatsApp document upload failed (${sent.errorCode || "transport"}). Please try again shortly.`,
            },
          };
        }
      }

      return {
        ok: true,
        status: 200,
        skipLlmFollowup: true,
        message: { kind: "text", body: summary },
      };
    },
  },
  {
    name: "stage_followup_update",
    description: "Validates and stages a two-step Sheet A follow-up update with Before->After confirmation.",
    allowedRoles: ["SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: {
        stateCode: { type: "string" },
        caseId: { type: "string" },
        patch: { type: "object" },
      },
      required: ["stateCode", "caseId", "patch"],
    },
    async execute(ctx, args) {
      if (ctx.user.role === "PM") {
        return denyResult(403, "FORBIDDEN_WRITE_PM", "Program Manager (PM) sessions are strictly read-only.");
      }
      if (!ctx.user.canWriteSheets) {
        return denyResult(403, "READ_ONLY_TIER", "Your account has Viewer-only access on this state sheet.");
      }
      const requested = String(args.stateCode || "").trim().toUpperCase();
      const allowed = assertStateScope(ctx.user, requested);
      if (!allowed) {
        return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${requested}.`);
      }

      const caseId = String(args.caseId || "").trim().toUpperCase();
      const rawPatch = args.patch && typeof args.patch === "object" ? (args.patch as Record<string, unknown>) : {};
      const now = (ctx.nowMs ?? Date.now)();

      const sanitizedPatch: Record<string, string> = {};
      for (const [k, rawVal] of Object.entries(rawPatch)) {
        if (!WRITABLE_FIELD_SET.has(k)) {
          return denyResult(400, "FIELD_NOT_WRITABLE", `Field "${k}" is not writable via WhatsApp.`);
        }
        const fk = k as WritableFieldKey;
        const val = String(rawVal ?? "").trim();

        if (fk === "referralDate" || fk === "diagnosisDate" || fk === "tbTreatmentDate" || fk === "artDate") {
          const parsed = normalizeClinicalInputDate(val, now);
          if (!parsed.ok) return denyResult(400, "INVALID_DATE", parsed.error);
          sanitizedPatch[fk] = parsed.iso;
        } else if (fk === "remarks") {
          sanitizedPatch[fk] = neutralizeFormulaInjection(val).slice(0, 240);
        } else {
          const allowedEnum = ALLOWED_ENUMS[fk];
          if (allowedEnum) {
            const match = allowedEnum.find((e) => e.toLowerCase() === val.toLowerCase());
            if (!match) {
              return denyResult(
                400,
                "INVALID_ENUM",
                `Invalid value "${val}" for ${fk}. Allowed: ${allowedEnum.join(", ")}.`
              );
            }
            sanitizedPatch[fk] = match;
          } else {
            sanitizedPatch[fk] = neutralizeFormulaInjection(val).slice(0, 120);
          }
        }
      }

      if (Object.keys(sanitizedPatch).length === 0) {
        return denyResult(400, "EMPTY_PATCH", "No valid writable fields provided.");
      }

      const snap = await ctx.data.lookupCaseById(allowed, caseId);
      if (!snap) {
        return denyResult(404, "CASE_NOT_FOUND", `Case ${caseId} not found in ${allowed}.`);
      }

      const expectedRowHash = computeRowHash(snap.fields);
      const token = crypto.randomBytes(8).toString("hex");
      const beforeSnapshot: Record<string, string> = {};
      const afterSnapshot: Record<string, string> = {};
      const diffLines: string[] = [];

      for (const [k, nextVal] of Object.entries(sanitizedPatch)) {
        const prevVal = snap.fields[k as WritableFieldKey] || "—";
        beforeSnapshot[k] = prevVal;
        afterSnapshot[k] = nextVal;
        diffLines.push(`• ${k}: ${prevVal} → *${nextVal}*`);
      }

      const pending: WaPendingWriteRecord = {
        token,
        waIdHash: ctx.user.waIdHash,
        email: ctx.user.email,
        role: ctx.user.role,
        stateCode: allowed,
        sheetId: snap.sheetId,
        tabName: snap.tabName,
        rowNumber: snap.rowNumber,
        rowKey: snap.caseId,
        expectedRowHash,
        patch: sanitizedPatch,
        beforeSnapshot,
        afterSnapshot,
        expiresAt: now + PENDING_WRITE_TTL_MS,
        consumed: false,
      };
      await ctx.store.savePendingWrite(pending);

      const modeTag = ctx.writeMode === "live" ? "LIVE WRITE" : "DRY RUN";
      return {
        ok: true,
        status: 200,
        message: {
          kind: "buttons",
          header: `[${modeTag}] Confirm Update`,
          body: [
            `Case: *${snap.caseId}* (${allowed})`,
            ...diffLines,
            "",
            "Expires in 5 min. Tap below to confirm or cancel.",
          ].join("\n"),
          buttons: [
            { id: `confirm:${token}`, title: "Confirm & Save" },
            { id: `cancel:${token}`, title: "Cancel" },
          ],
        },
      };
    },
  },
  {
    name: "commit_staged_update",
    description: "Commits a previously staged two-step Sheet A update after verifying ownership and row hash.",
    allowedRoles: ["SPM", "ME"],
    parametersSchema: {
      type: "object",
      properties: { token: { type: "string" } },
      required: ["token"],
    },
    async execute(ctx, args) {
      if (ctx.user.role === "PM") {
        return denyResult(403, "FORBIDDEN_WRITE_PM", "Program Manager (PM) sessions are strictly read-only.");
      }
      if (!ctx.user.canWriteSheets) {
        return denyResult(403, "READ_ONLY_TIER", "Your account has Viewer-only access on this state sheet.");
      }
      const token = String(args.token || "").trim();
      const now = (ctx.nowMs ?? Date.now)();
      const pending = await ctx.store.getPendingWrite(token, now);

      if (!pending || pending.consumed) {
        return denyResult(404, "TOKEN_EXPIRED_OR_USED", "This update confirmation has expired or was already used.");
      }
      if (pending.waIdHash !== ctx.user.waIdHash) {
        return denyResult(403, "TOKEN_OWNER_MISMATCH", "You cannot confirm another user's staged update.");
      }
      if (!assertStateScope(ctx.user, pending.stateCode)) {
        return denyResult(403, "CROSS_STATE_FORBIDDEN", `Access denied for state ${pending.stateCode}.`);
      }

      // Optimistic concurrency re-check against live Sheet A row
      const live = await ctx.data.lookupCaseById(pending.stateCode, pending.rowKey);
      if (!live) {
        return denyResult(404, "CASE_NOT_FOUND", `Case ${pending.rowKey} no longer exists.`);
      }
      const currentHash = computeRowHash(live.fields);
      if (currentHash !== pending.expectedRowHash) {
        await ctx.store.markPendingWriteConsumed(token);
        await ctx.store.appendAuditLog({
          id: `aud_${crypto.randomBytes(6).toString("hex")}`,
          waIdHash: ctx.user.waIdHash,
          email: ctx.user.email,
          role: ctx.user.role,
          action: "SHEET_WRITE_CONFLICT",
          stateCode: pending.stateCode,
          rowKey: pending.rowKey,
          changedFields: Object.keys(pending.patch),
          dryRun: ctx.writeMode !== "live",
          ok: false,
          errorCode: "ROW_HASH_MISMATCH",
          timestamp: now,
        });
        return denyResult(
          409,
          "ROW_HASH_MISMATCH",
          "Row changed on web sheet — please review and re-stage."
        );
      }

      const isLive = ctx.writeMode === "live";
      const ledger = ctx.writeLedger ?? getWriteLedgerStore();
      const idempotencyKey = buildWriteIdempotencyKey(token, ctx.user.waIdHash);
      const lock = await ledger.acquireOrGet({
        idempotencyKey,
        mode: isLive ? "live" : "dry-run",
        stateCode: pending.stateCode,
        changedFields: Object.keys(pending.patch),
        waIdHashPrefix: ctx.user.waIdHash.slice(0, 8),
        createdAt: now,
        expiresAt: now + LEDGER_TTL_MS,
      });

      if (!lock.acquired) {
        if (lock.existing.status === "COMMITTED") {
          return {
            ok: true,
            status: 200,
            message: {
              kind: "text",
              body: `This update for ${pending.rowKey} (${pending.stateCode}) was already processed — no duplicate sheet write was made.`,
            },
          };
        }
        return {
          ok: true,
          status: 200,
          message: {
            kind: "text",
            body: `This update for ${pending.rowKey} (${pending.stateCode}) is currently being processed. Please wait a moment.`,
          },
        };
      }

      try {
        if (isLive) {
          await ctx.data.applySheetWrite({
            stateCode: pending.stateCode,
            sheetId: pending.sheetId,
            tabName: pending.tabName,
            rowNumber: pending.rowNumber,
            caseId: pending.rowKey,
            patch: pending.patch,
            actorEmail: ctx.user.email,
          });
          if (ctx.data.invalidateStateCache) {
            await ctx.data.invalidateStateCache(pending.stateCode);
          }
        }
        await ledger.markCommitted(idempotencyKey, now);
      } catch (err) {
        const errCode = err instanceof Error ? err.name : "WRITE_ERROR";
        await ledger.markFailed(idempotencyKey, errCode, now);
        throw err;
      }

      await ctx.store.markPendingWriteConsumed(token);
      await ctx.store.appendAuditLog({
        id: `aud_${crypto.randomBytes(6).toString("hex")}`,
        waIdHash: ctx.user.waIdHash,
        email: ctx.user.email,
        role: ctx.user.role,
        action: isLive ? "SHEET_WRITE_COMMITTED" : "SHEET_WRITE_DRY_RUN",
        stateCode: pending.stateCode,
        rowKey: pending.rowKey,
        changedFields: Object.keys(pending.patch),
        dryRun: !isLive,
        ok: true,
        timestamp: now,
      });

      const prefix = isLive ? "Saved to sheet" : "[DRY RUN] Validated & simulated update";
      return {
        ok: true,
        status: 200,
        message: {
          kind: "text",
          body: `${prefix} for ${pending.rowKey} (${pending.stateCode}).\nFields: ${Object.keys(pending.patch).join(", ")}.`,
        },
      };
    },
  },
];

export function getAllowedToolsForRole(role: WaRole): AgentToolDescriptor[] {
  return WHATSAPP_TOOL_REGISTRY.filter((t) => t.allowedRoles.includes(role)).map(
    ({ name, description, allowedRoles, parametersSchema }) => ({
      name,
      description,
      allowedRoles,
      parametersSchema,
    })
  );
}

/**
 * Returns the strictly filtered tool descriptors safe to expose to the Phase-2 LLM.
 * - NEVER exposes `commit_staged_update` (commits happen ONLY via button tap by same waIdHash).
 * - NEVER exposes `stage_followup_update` for PM or Viewer (`canWriteSheets === false`).
 */
export function getLlmToolsForUser(user: WaBindingRecord): AgentToolDescriptor[] {
  return WHATSAPP_TOOL_REGISTRY.filter((t) => {
    if (t.name === "commit_staged_update") return false;
    if (!t.allowedRoles.includes(user.role)) return false;
    if (t.name === "stage_followup_update") {
      return user.role !== "PM" && user.canWriteSheets === true;
    }
    return true;
  }).map(({ name, description, allowedRoles, parametersSchema }) => ({
    name,
    description,
    allowedRoles,
    parametersSchema,
  }));
}

export async function executeRegisteredTool(
  toolName: string,
  ctx: ToolContext,
  args: Record<string, unknown>
): Promise<ToolResult> {
  const tool = WHATSAPP_TOOL_REGISTRY.find((t) => t.name === toolName);
  if (!tool) {
    return denyResult(404, "UNKNOWN_TOOL", "Requested action is not recognized.");
  }
  if (!tool.allowedRoles.includes(ctx.user.role)) {
    return denyResult(
      403,
      "FORBIDDEN_ROLE",
      `Action "${toolName}" is not permitted for role ${ctx.user.role}.`
    );
  }
  return tool.execute(ctx, args);
}
