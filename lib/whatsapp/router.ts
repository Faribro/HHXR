import crypto from "node:crypto";
import {
  calculateClaimTotals,
  formatInr,
  type FinanceLineItem,
} from "../finance/claimCalculator.ts";
import {
  applyClaimTextEdit,
  buildClaimReviewMessage,
  createDraftClaim,
  FINANCE_CLAIM_TTL_MS,
  getFinanceClaimStore,
  MAX_CLAIM_RECEIPTS,
  parseMeetingMetaText,
  type FinanceClaimStore,
} from "../finance/financeWorkflow.ts";
import {
  extractReceiptWithVision,
  type ExtractedReceiptResult,
} from "../finance/receiptExtractor.ts";
import { buildFinanceVoucherPack } from "../finance/voucherGenerator.ts";
import {
  sendTransactionalEmail,
  type TransactionalMailerDeps,
} from "../email/transactionalMailer.ts";
import { generateExecutiveDeck } from "../exports/deckGenerator.ts";
import {
  compileExcelReport,
  type StateExportBundle,
} from "../exports/excelCompiler.ts";
import {
  DeterministicFallbackAdapter,
  type NaturalLanguageAgentAdapter,
} from "./agentAdapter.ts";
import {
  downloadWhatsAppMedia,
  sendWhatsAppDocument,
  uploadWhatsAppMedia,
  type OutboundWhatsAppMessage,
  type WhatsAppClientConfig,
} from "./client.ts";
import {
  buildEmailIdempotencyKey,
  getStagedEmailStore,
  STAGED_EMAIL_TTL_MS,
  type StagedEmailStore,
} from "./emailStager.ts";
import {
  buildCaseLinelistList,
  buildQuickDatePickerList,
  buildScopePickerList,
  buildStageActionButtons,
  extractShortCaseId,
  isInteractiveLinelistTrigger,
  resolveCaseIdFromShortOrPosition,
} from "./interactiveLinelist.ts";
import {
  buildInactiveStateReply,
  buildSmallTalkOrSupportText,
  classifyAuthCommand,
  classifyIdentityMessage,
  classifyTurnIntent,
  isFinanceClaimIntent,
  isFollowUpProbeIntent,
  LLM_DAILY_MAX_TURNS,
  LLM_DAILY_WINDOW_MS,
} from "./intentGateway.ts";
import { deriveFriendlyUserName } from "./vertexGeminiAdapter.ts";
import type { ConversationalTurnResult } from "./llmAgentAdapter.ts";
import { buildStarterGreetingMessage } from "./smartChips.ts";
import type { MultimodalMediaInput } from "./vertexGeminiAdapter.ts";
import {
  buildWelcomeMenuForRole,
  handleLogout,
  handleUnboundOnboarding,
  refreshBindingIfStale,
  type ResolvedAclIdentity,
} from "./onboarding.ts";
import {
  CONVERSATION_MAX_TURNS,
  CONVERSATION_TTL_MS,
  type WaActiveWorkflow,
  type WaBindingRecord,
  type WaConversationTurn,
  type WaRole,
  type WhatsAppStore,
} from "./store.ts";
import type { QueueableInboundEvent } from "./taskDispatcher.ts";
import {
  executeRegisteredTool,
  getAllowedToolsForRole,
  getLlmToolsForUser,
  parseMonthToIsoPrefix,
  type ToolContext,
  type WhatsAppDataProvider,
} from "./tools/registry.ts";
import {
  buildBeamReplyText,
  hashWaId,
  type InboundWhatsAppEvent,
} from "./webhook.ts";

export interface ConversationalAgentRunner {
  runTurn(params: {
    user: WaBindingRecord;
    userText: string;
    history: readonly WaConversationTurn[];
    allowedTools: readonly import("./agentAdapter.ts").AgentToolDescriptor[];
    toolCtx: ToolContext;
    media?: MultimodalMediaInput;
    nowMs?: number;
  }): Promise<ConversationalTurnResult>;
}

export const MSG_RATE_MAX = 20;
export const MSG_RATE_WINDOW_MS = 60 * 1000; // 20 msgs / min

export interface RouterDeps {
  store: WhatsAppStore;
  data: WhatsAppDataProvider;
  pepper: string;
  writeMode: "dry-run" | "live";
  resolveIdentityByEmail: (
    email: string,
    preferredRole?: WaRole,
    preferredState?: string
  ) => Promise<ResolvedAclIdentity | null>;
  sendOtpEmail: (params: {
    email: string;
    otp: string;
    role: WaRole;
    stateLabel: string;
  }) => Promise<boolean>;
  agentAdapter?: NaturalLanguageAgentAdapter;
  conversationalAdapter?: ConversationalAgentRunner;
  tasksMode?: "inline" | "cloud-tasks";
  enqueueConversationalTurn?: (
    event: QueueableInboundEvent
  ) => Promise<{ ok: boolean; error?: string }>;
  onTypingNeeded?: (messageId: string) => void;
  stagedEmailStore?: StagedEmailStore;
  financeClaimStore?: FinanceClaimStore;
  receiptExtractorFn?: (input: { buffer: Buffer; mimeType: string }) => Promise<ExtractedReceiptResult>;
  mediaDownloaderFn?: (mediaId: string) => Promise<{ ok: true; buffer: Buffer; mimeType: string } | { ok: false; reason: string }>;
  mailerDeps?: TransactionalMailerDeps;
  waClientConfig?: WhatsAppClientConfig;
  nowMs?: () => number;
  generateOtp?: () => string;
}

export interface RouterOutcome {
  skipped?: boolean;
  queued?: boolean;
  reason?: "duplicate" | "rate_limited";
  reply?: OutboundWhatsAppMessage;
  status: 200 | 400 | 403 | 404 | 409 | 429;
}

function mapActionAndDateToUpdateItem(
  action: string,
  caseId: string,
  dateIso: string
): Record<string, string> {
  if (action === "refer") {
    return { caseId, referralDate: dateIso };
  }
  if (action === "tb_pos_p") {
    return { caseId, tbDiagnosed: "Yes", diagnosisDate: dateIso, tbType: "P" };
  }
  if (action === "tb_pos_ep") {
    return { caseId, tbDiagnosed: "Yes", diagnosisDate: dateIso, tbType: "EP" };
  }
  if (action === "tb_neg") {
    return { caseId, tbDiagnosed: "No", diagnosisDate: dateIso };
  }
  if (action === "att_start") {
    return { caseId, attStartDate: dateIso };
  }
  if (action === "complete_tx") {
    return { caseId, treatmentCompletionDate: dateIso, outcome: "Treatment Completed" };
  }
  return { caseId };
}

function normalizeCustomDateToIso(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (dmy) {
    const dd = dmy[1]!.padStart(2, "0");
    const mm = dmy[2]!.padStart(2, "0");
    const yy = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3]!;
    return `${yy}-${mm}-${dd}`;
  }
  return null;
}

async function loadZeroPiiLinelistCases(
  data: WhatsAppDataProvider,
  stateCode: string,
  monthIso: string
): Promise<import("./store.ts").WaLinelistCaseRef[]> {
  if (data.listSuspectedCasesByMonth) {
    const res = await data.listSuspectedCasesByMonth(stateCode, monthIso);
    if (res && res.cases.length > 0) {
      return res.cases.map((c) => ({
        caseId: c.caseId,
        shortId: extractShortCaseId(c.caseId),
        facility: c.facility,
        district: c.district,
        screeningDate: c.screeningDate,
        inSpmTracker: c.inSpmTracker,
        currentStage: c.currentStage,
        daysElapsed: c.daysElapsed,
        ...(c.age ? { age: c.age } : {}),
        ...(c.sex ? { sex: c.sex } : {}),
        ...(c.inmateType ? { inmateType: c.inmateType } : {}),
        ...(c.spreadsheetId ? { spreadsheetId: c.spreadsheetId } : {}),
        ...(c.tabName ? { tabName: c.tabName } : {}),
        ...(typeof c.tabGid === "number" ? { tabGid: c.tabGid } : {}),
        ...(typeof c.rowNumber === "number" ? { rowNumber: c.rowNumber } : {}),
      }));
    }
  }
  const due = await data.listDueCases(stateCode, "referral", 18);
  return due.map((d) => ({
    caseId: d.caseId,
    shortId: extractShortCaseId(d.caseId),
    facility: d.facility,
    district: "",
    screeningDate: "",
    inSpmTracker: true,
    currentStage: "NOT_REFERRED",
    daysElapsed: d.daysOverdue,
  }));
}

function formatProbePrompt(
  workflow: WaActiveWorkflow
): string {
  const item = workflow.queue[workflow.index];
  if (!item) return "All queued cases reviewed!";
  const num = `${workflow.index + 1}/${workflow.queue.length}`;
  const gapLabel =
    item.gapType === "MISSING_FROM_SPM_TRACKER"
      ? "suspected in PC sheet, not yet in SPM tracker"
      : item.gapType === "REFERRAL_OVERDUE"
      ? `referral pending (${item.daysPending}d)`
      : item.gapType === "RESULT_OVERDUE"
      ? `sputum/test result pending (${item.daysPending}d)`
      : `ATT/ART initiation pending (${item.daysPending}d)`;
  return [
    `Case ${num}: ${item.caseId} (${workflow.stateCode} · ${item.facility})`,
    `Gap: ${gapLabel}.`,
    "Reply with the status/date (e.g. 'referred 2026-12-28' or 'att initiated'), or say 'skip' for the next one ('stop' to exit).",
  ].join("\n");
}

function parseQuickProbePatch(text: string): Record<string, string> | null {
  const lower = text.trim().toLowerCase();
  const dateMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const patch: Record<string, string> = {};
  if (/\b(not\s+referred)\b/.test(lower)) {
    patch.referralStatus = "Not Referred";
  } else if (/\breferred\b/.test(lower)) {
    patch.referralStatus = "Referred";
    if (dateMatch) patch.referralDate = dateMatch[1]!;
  } else if (/\b(att|tb\s+tx|treatment)\s+(initiated|started)\b|\binitiated\b/.test(lower)) {
    patch.tbTreatmentStatus = "Initiated";
    if (dateMatch) patch.tbTreatmentDate = dateMatch[1]!;
  } else if (/\b(tb\s+positive|diagnosed\s+yes|positive)\b/.test(lower)) {
    patch.tbDiagnosed = "Yes";
    if (dateMatch) patch.diagnosisDate = dateMatch[1]!;
  } else if (/\b(sputum\s+pending|pending\s+result|released|transferred|bail|refused)\b/.test(lower)) {
    patch.remarks = text.trim().slice(0, 120);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

function parseInlineUpdateArgs(rest: string): Record<string, string> | null {
  // Format: key=value key2=value2  (e.g., referralStatus=Referred referralDate=2026-12-28)
  const patch: Record<string, string> = {};
  const re = /([a-zA-Z]+)=("([^"]+)"|'([^']+)'|(\S+))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(rest)) !== null) {
    patch[match[1]!] = (match[3] ?? match[4] ?? match[5] ?? "").trim();
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export async function handleInboundWhatsAppEvent(
  event: InboundWhatsAppEvent,
  deps: RouterDeps
): Promise<RouterOutcome> {
  const now = (deps.nowMs ?? Date.now)();

  // 1. Phase 0 "ping" beam works identically even for unbound users (zero DB/ACL dependency)
  if (event.kind === "text" && event.text.trim().toLowerCase() === "ping") {
    const isDup = await deps.store.checkAndAddDedupe(event.messageId, undefined, now);
    if (isDup) return { skipped: true, reason: "duplicate", status: 200 };
    return {
      status: 200,
      reply: { kind: "text", body: buildBeamReplyText("ping") },
    };
  }

  // 2. Deduplication & per-waIdHash sliding-window rate limiting
  const isDup = await deps.store.checkAndAddDedupe(event.messageId, undefined, now);
  if (isDup) {
    return { skipped: true, reason: "duplicate", status: 200 };
  }

  const waIdHash = hashWaId(event.from, deps.pepper);
  const rate = await deps.store.checkRateLimit(
    `msg:${waIdHash}`,
    MSG_RATE_MAX,
    MSG_RATE_WINDOW_MS,
    now
  );
  if (!rate.allowed) {
    return {
      skipped: true,
      reason: "rate_limited",
      status: 429,
      reply: {
        kind: "text",
        body: `Too many messages. Please wait ${rate.retryAfterSec}s before trying again.`,
      },
    };
  }

  // 3. Unsupported media types
  if (event.kind === "unsupported") {
    return {
      status: 200,
      reply: {
        kind: "text",
        body: "Text & menu buttons supported for now. Send 'menu' or type your registered HHXR email to begin.",
      },
    };
  }

  const onboardingDeps = {
    store: deps.store,
    pepper: deps.pepper,
    resolveIdentityByEmail: deps.resolveIdentityByEmail,
    sendOtpEmail: deps.sendOtpEmail,
    nowMs: deps.nowMs,
    generateOtp: deps.generateOtp,
  };

  // 4. Onboarding / OTP verification state machine
  const existing = await deps.store.getBinding(waIdHash);
  if (!existing || !existing.active) {
    const textInput =
      event.kind === "text"
        ? event.text
        : event.kind === "interactive"
        ? event.actionTitle || ""
        : "";
    const reply = await handleUnboundOnboarding(waIdHash, textInput, onboardingDeps);
    return { status: 200, reply };
  }

  // 5. Silent 15-minute live ACL freshness check & instant revocation
  const user = await refreshBindingIfStale(existing, onboardingDeps);
  if (!user || !user.active) {
    return {
      status: 403,
      reply: {
        kind: "text",
        body: "Your SAMADHAAN HHXR access has changed or been revoked. Reply with your registered email address if you believe this is an error.",
      },
    };
  }

  const toolCtx = {
    user,
    store: deps.store,
    data: deps.data,
    writeMode: deps.writeMode,
    pepper: deps.pepper,
    stagedEmailStore: deps.stagedEmailStore,
    sendDocumentToUser: async (doc: {
      buffer: Buffer;
      filename: string;
      mimeType: string;
      caption: string;
    }) => {
      const up = await uploadWhatsAppMedia(
        { buffer: doc.buffer, filename: doc.filename, mimeType: doc.mimeType },
        deps.waClientConfig
      );
      if (!up.ok) return { ok: false, errorCode: up.errorCode };
      const sent = await sendWhatsAppDocument(
        { to: event.from, mediaId: up.mediaId, filename: doc.filename, caption: doc.caption },
        deps.waClientConfig
      );
      return sent.ok ? { ok: true } : { ok: false, errorCode: sent.errorCode };
    },
    nowMs: deps.nowMs,
  };

  // 6. Interactive button / list / Flow nfm_reply dispatcher
  if (event.kind === "interactive") {
    const id = event.actionId.trim();

    if (event.interactiveType === "nfm_reply") {
      if (user.role === "PM" || !user.canWriteSheets) {
        return {
          status: 403,
          reply: { kind: "text", body: "Only authorized SPM / M&E editors can submit case updates." },
        };
      }
      const resp = event.flowResponse || {};
      const stateCode = String(resp.state_code || user.states[0] || "").trim().toUpperCase();
      const rawIds = Array.isArray(resp.case_ids)
        ? resp.case_ids.map((x) => String(x || "").trim().toUpperCase()).filter(Boolean)
        : typeof resp.case_ids === "string" && resp.case_ids.trim()
        ? [resp.case_ids.trim().toUpperCase()]
        : [];
      const action = String(resp.update_action || "refer").trim();
      const dateRaw = String(resp.milestone_date || "").trim();
      const dateIso = normalizeCustomDateToIso(dateRaw);
      if (rawIds.length === 0 || !dateIso) {
        return {
          status: 400,
          reply: { kind: "text", body: "Could not read selected case(s) or date from the form. Please try again." },
        };
      }
      const r = await executeRegisteredTool("stage_batch_case_updates", toolCtx, {
        stateCode,
        updates: rawIds.slice(0, 5).map((cid) => mapActionAndDateToUpdateItem(action, cid, dateIso)),
      });
      return { status: r.status, reply: r.message };
    }

    if (id === "linelist:open" || id.startsWith("linelist:")) {
      if (user.role === "PM" || !user.canWriteSheets) {
        return {
          status: 403,
          reply: { kind: "text", body: "Interactive case update drawers are restricted to SPM / M&E editors." },
        };
      }
      const sc = user.states[0] || "";
      const conv = deps.store.getConversation ? await deps.store.getConversation(user.waIdHash, now) : null;
      const wf = conv?.activeWorkflow?.kind === "INTERACTIVE_LINELIST" ? conv.activeWorkflow : undefined;

      if (id === "linelist:open") {
        const monthIso = new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7);
        const cases = await loadZeroPiiLinelistCases(deps.data, sc, monthIso);
        if (cases.length === 0) {
          return {
            status: 200,
            reply: { kind: "text", body: `No pending suspected cases found in ${sc} for ${monthIso}.` },
          };
        }
        const nextWf: WaActiveWorkflow = {
          kind: "INTERACTIVE_LINELIST",
          stateCode: sc,
          queue: [],
          index: 0,
          updatedAt: now,
          monthFilter: monthIso,
          page: 0,
          linelistCases: cases,
        };
        if (deps.store.saveConversation) {
          await deps.store.saveConversation({
            waIdHash: user.waIdHash,
            memorySchemaVersion: 2,
            turns: conv?.turns ?? [],
            activeWorkflow: nextWf,
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return { status: 200, reply: buildScopePickerList(sc, cases, monthIso) };
      }

      if (id.startsWith("linelist:scope:")) {
        const allCases = wf?.linelistCases ?? [];
        const isAll = id === "linelist:scope:all";
        const facFilter = isAll ? undefined : id.slice("linelist:scope:fac:".length);
        const filtered = facFilter
          ? allCases.filter((c) => c.facility.toLowerCase().includes(facFilter.toLowerCase()))
          : allCases;
        if (wf && deps.store.saveConversation) {
          await deps.store.saveConversation({
            waIdHash: user.waIdHash,
            memorySchemaVersion: 2,
            turns: conv?.turns ?? [],
            activeWorkflow: { ...wf, facilityFilter: facFilter, page: 0, updatedAt: now },
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return { status: 200, reply: buildCaseLinelistList(wf?.stateCode || sc, filtered, 0) };
      }

      if (id.startsWith("linelist:page:")) {
        const page = Number(id.slice("linelist:page:".length)) || 0;
        const allCases = wf?.linelistCases ?? [];
        const filtered = wf?.facilityFilter
          ? allCases.filter((c) => c.facility.toLowerCase().includes(wf.facilityFilter!.toLowerCase()))
          : allCases;
        if (wf && deps.store.saveConversation) {
          await deps.store.saveConversation({
            waIdHash: user.waIdHash,
            memorySchemaVersion: 2,
            turns: conv?.turns ?? [],
            activeWorkflow: { ...wf, page, updatedAt: now },
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return { status: 200, reply: buildCaseLinelistList(wf?.stateCode || sc, filtered, page) };
      }

      if (id.startsWith("linelist:case:")) {
        const caseId = id.slice("linelist:case:".length);
        const allCases = wf?.linelistCases ?? [];
        const foundIdx = allCases.findIndex((c) => c.caseId === caseId);
        const found = foundIdx >= 0 ? allCases[foundIdx]! : undefined;
        if (!found) {
          return { status: 404, reply: { kind: "text", body: "That case expired from your drawer. Tap Update Cases to refresh." } };
        }
        if (wf && deps.store.saveConversation) {
          await deps.store.saveConversation({
            waIdHash: user.waIdHash,
            memorySchemaVersion: 2,
            turns: conv?.turns ?? [],
            activeWorkflow: { ...wf, selectedCaseId: found.caseId, index: foundIdx, pendingAction: undefined, updatedAt: now },
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return { status: 200, reply: buildStageActionButtons(found, wf?.stateCode || sc) };
      }

      if (id.startsWith("linelist:act:")) {
        const rest = id.slice("linelist:act:".length);
        const colon = rest.indexOf(":");
        const action = rest.slice(0, colon) as "refer" | "tb_pos_p" | "tb_pos_ep" | "tb_neg" | "att_start" | "complete_tx";
        const caseId = rest.slice(colon + 1);
        if (wf && deps.store.saveConversation) {
          await deps.store.saveConversation({
            waIdHash: user.waIdHash,
            memorySchemaVersion: 2,
            turns: conv?.turns ?? [],
            activeWorkflow: { ...wf, selectedCaseId: caseId, pendingAction: action, updatedAt: now },
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return { status: 200, reply: buildQuickDatePickerList(action, caseId, now) };
      }

      if (id.startsWith("linelist:date:")) {
        const parts = id.split(":");
        const action = parts[2] || "refer";
        const dateToken = parts[3] || "";
        const caseId = parts.slice(4).join(":");
        if (dateToken === "custom") {
          return {
            status: 200,
            reply: {
              kind: "text",
              body: `Reply with the exact date for ${extractShortCaseId(caseId)} (e.g. 2026-01-18 or 18/01/2026):`,
            },
          };
        }
        const r = await executeRegisteredTool("stage_batch_case_updates", toolCtx, {
          stateCode: wf?.stateCode || sc,
          updates: [mapActionAndDateToUpdateItem(action, caseId, dateToken)],
        });
        return { status: r.status, reply: r.message };
      }

      if (id === "linelist:next") {
        const allCases = wf?.linelistCases ?? [];
        const nextIdx = (wf?.index ?? 0) + 1;
        if (nextIdx >= allCases.length) {
          return {
            status: 200,
            reply: { kind: "text", body: "You've walked through all queued cases! Say 'update cases' anytime to start another pass." },
          };
        }
        const nextCase = allCases[nextIdx]!;
        if (wf && deps.store.saveConversation) {
          await deps.store.saveConversation({
            waIdHash: user.waIdHash,
            memorySchemaVersion: 2,
            turns: conv?.turns ?? [],
            activeWorkflow: { ...wf, selectedCaseId: nextCase.caseId, index: nextIdx, pendingAction: undefined, updatedAt: now },
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return { status: 200, reply: buildStageActionButtons(nextCase, wf?.stateCode || sc) };
      }
    }

    if (id === "auth:logout") {
      if (deps.store.clearConversation) {
        await deps.store.clearConversation(user.waIdHash);
      }
      const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
      await fcStore.clear(user.waIdHash);
      const reply = await handleLogout(user, deps.store, now);
      return { status: 200, reply };
    }
    if (id === "menu:home") {
      return { status: 200, reply: buildWelcomeMenuForRole(user) };
    }
    if (id === "menu:national") {
      const r = await executeRegisteredTool("get_national_cascade", toolCtx, {});
      return { status: r.status, reply: r.message };
    }
    if (id === "menu:states") {
      const r = await executeRegisteredTool("get_state_breakdown", toolCtx, {});
      return { status: r.status, reply: r.message };
    }
    if (id === "menu:missing") {
      const r = await executeRegisteredTool("get_missing_vision_files", toolCtx, {});
      return { status: r.status, reply: r.message };
    }
    if (id === "menu:pending") {
      const r = await executeRegisteredTool("get_pending_backlog", toolCtx, {
        stateCode: user.role === "PM" ? undefined : user.states[0],
      });
      return { status: r.status, reply: r.message };
    }
    if (id === "menu:state_detail") {
      const r = await executeRegisteredTool("get_state_detail", toolCtx, {
        stateCode: user.states[0],
      });
      return { status: r.status, reply: r.message };
    }
    if (id === "menu:due_list") {
      return {
        status: 200,
        reply: {
          kind: "buttons",
          header: `${user.states[0] || "State"} Due Cases`,
          body: "Choose an overdue follow-up category to list coded IDs:",
          buttons: [
            { id: "due:referral", title: "Referral Due" },
            { id: "due:test_result", title: "Result Due" },
            { id: "due:att_init", title: "ATT Due" },
          ],
        },
      };
    }
    if (id.startsWith("state:")) {
      const code = id.slice("state:".length).toUpperCase();
      const r = await executeRegisteredTool("get_state_detail", toolCtx, { stateCode: code });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("backlog:")) {
      const code = id.slice("backlog:".length).toUpperCase();
      const r = await executeRegisteredTool("get_pending_backlog", toolCtx, {
        stateCode: code === "ALL" ? undefined : code,
      });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("reasons:")) {
      const code = id.slice("reasons:".length).toUpperCase();
      const r = await executeRegisteredTool("get_pending_reasons", toolCtx, {
        stateCode: code === "ALL" ? undefined : code,
      });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("due:")) {
      const cat = id.slice("due:".length);
      const r = await executeRegisteredTool("list_due_cases", toolCtx, {
        stateCode: user.states[0],
        category: cat,
      });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("case:")) {
      const parts = id.split(":");
      const stateCode = parts.length >= 3 ? parts[1] : user.states[0];
      const caseId = parts.length >= 3 ? parts.slice(2).join(":") : parts[1];
      const r = await executeRegisteredTool("lookup_case_by_id", toolCtx, {
        stateCode,
        caseId,
      });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("upd:")) {
      const parts = id.split(":");
      const action = parts[1];
      const stateCode = parts[2] || user.states[0] || "";
      const caseId = parts.slice(3).join(":");
      if (user.role === "PM") {
        return {
          status: 403,
          reply: { kind: "text", body: "Program Manager (PM) sessions are strictly read-only." },
        };
      }
      if (action === "ref") {
        const r = await executeRegisteredTool("stage_followup_update", toolCtx, {
          stateCode,
          caseId,
          patch: { referralStatus: "Referred" },
        });
        return { status: r.status, reply: r.message };
      }
      if (action === "tx") {
        const r = await executeRegisteredTool("stage_followup_update", toolCtx, {
          stateCode,
          caseId,
          patch: { tbTreatmentStatus: "Initiated" },
        });
        return { status: r.status, reply: r.message };
      }
      return {
        status: 200,
        reply: {
          kind: "text",
          body: `To update result for *${caseId}*, reply:\nupdate ${caseId} tbDiagnosed=Yes diagnosisDate=YYYY-MM-DD`,
        },
      };
    }
    if (id.startsWith("finance_cancel:")) {
      const claimId = id.slice("finance_cancel:".length);
      const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
      const claim = await fcStore.get(user.waIdHash, now);
      if (!claim || claim.claimId !== claimId) {
        return {
          status: 403,
          reply: { kind: "text", body: "That finance claim does not belong to your session or has expired." },
        };
      }
      await fcStore.clear(user.waIdHash);
      return {
        status: 200,
        reply: { kind: "text", body: `Cancelled finance claim ${claimId}.` },
      };
    }
    if (id.startsWith("finance_done:")) {
      return {
        status: 200,
        reply: { kind: "text", body: "All set! Your print-ready voucher PDF and Excel backup are right above in chat." },
      };
    }
    if (id.startsWith("finance_generate:")) {
      const claimId = id.slice("finance_generate:".length);
      const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
      const claim = await fcStore.get(user.waIdHash, now);
      if (!claim || claim.claimId !== claimId) {
        return {
          status: 403,
          reply: { kind: "text", body: "That finance claim does not belong to your session or has expired." },
        };
      }
      const totals = calculateClaimTotals(claim.items);
      if (claim.items.length === 0) {
        return {
          status: 400,
          reply: { kind: "text", body: "No receipts added yet. Upload a bill photo or type an expense like 'Auto fare 350'." },
        };
      }
      if (totals.unresolvedCount > 0) {
        return {
          status: 400,
          reply: { kind: "text", body: `Please confirm the exact rupee amount for the ${totals.unresolvedCount} flagged bill(s) first (e.g. 'fix bill 1 to 500').` },
        };
      }

      const downloader =
        deps.mediaDownloaderFn ??
        ((mediaId: string) => downloadWhatsAppMedia(mediaId, undefined, 10 * 1024 * 1024, deps.waClientConfig));
      const receiptBinaries: Array<{ index: number; buffer: Buffer; mimeType: string }> = [];
      for (const item of claim.items) {
        if (!item.mediaId) continue;
        const dl = await downloader(item.mediaId);
        if (dl.ok) {
          receiptBinaries.push({
            index: item.index,
            buffer: dl.buffer,
            mimeType: dl.mimeType,
          });
        }
      }

      const pack = await buildFinanceVoucherPack({
        claimId: claim.claimId,
        claimantName: claim.claimantName,
        claimantEmail: claim.claimantEmail,
        role: claim.role,
        meetingName: claim.meetingName,
        meetingDates: claim.meetingDates,
        city: claim.city,
        items: claim.items,
        receiptBinaries,
        nowMs: now,
      });

      const pdfUp = await uploadWhatsAppMedia(
        { buffer: pack.pdfBuffer, filename: pack.pdfFilename, mimeType: pack.pdfMimeType },
        deps.waClientConfig
      );
      if (pdfUp.ok) {
        await sendWhatsAppDocument(
          {
            to: event.from,
            mediaId: pdfUp.mediaId,
            filename: pack.pdfFilename,
            caption: `${claim.claimId} Print-Ready Voucher (${pack.pdfPageCount} pages) — Grand Total: ${totals.grandTotalFormatted}`,
          },
          deps.waClientConfig
        );
      }

      const xlsxUp = await uploadWhatsAppMedia(
        { buffer: pack.xlsxBuffer, filename: pack.xlsxFilename, mimeType: pack.xlsxMimeType },
        deps.waClientConfig
      );
      if (xlsxUp.ok) {
        await sendWhatsAppDocument(
          {
            to: event.from,
            mediaId: xlsxUp.mediaId,
            filename: pack.xlsxFilename,
            caption: `${claim.claimId} Excel Summary Backup — ${claim.items.length} bill(s), ${totals.grandTotalFormatted}`,
          },
          deps.waClientConfig
        );
      }

      await fcStore.save({ ...claim, stage: "GENERATED", updatedAt: now, expiresAt: now + FINANCE_CLAIM_TTL_MS });
      return {
        status: 200,
        reply: {
          kind: "buttons",
          header: "Claim Pack Ready",
          body: `Generated ${pack.pdfFilename} (${pack.pdfPageCount} pages) and ${pack.xlsxFilename} — Grand Total: ${totals.grandTotalFormatted}. Would you like to email this pack to Finance?`,
          buttons: [
            { id: `finance_email:${claim.claimId}`, title: "Email to Finance" },
            { id: `finance_done:${claim.claimId}`, title: "Done" },
          ],
        },
      };
    }
    if (id.startsWith("finance_email:")) {
      const claimId = id.slice("finance_email:".length);
      const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
      const claim = await fcStore.get(user.waIdHash, now);
      if (!claim || claim.claimId !== claimId) {
        return {
          status: 403,
          reply: { kind: "text", body: "That finance claim does not belong to your session or has expired." },
        };
      }
      const toEmail = (process.env.FINANCE_CLAIM_TO_EMAIL || user.email || "").trim().toLowerCase();
      const token = crypto.randomBytes(8).toString("hex");
      const totals = calculateClaimTotals(claim.items);
      const subject = `SAMADHAAN HHXR — Expense Claim ${claim.claimId} (${claim.meetingName}, ${totals.grandTotalFormatted})`;
      const filename = `SAMADHAAN_Claim_${claim.claimId}.pdf + .xlsx`;
      const emailStore = deps.stagedEmailStore ?? getStagedEmailStore();
      await emailStore.save({
        token,
        waIdHash: user.waIdHash,
        actorEmail: user.email,
        role: user.role,
        artifactKind: "finance_claim",
        reportType: "hhxr_cascade",
        financeClaimId: claim.claimId,
        scopeStates: user.states,
        toEmail,
        ccEmails: [],
        subject,
        filename,
        createdAt: now,
        expiresAt: now + STAGED_EMAIL_TTL_MS,
        consumed: false,
      });
      return {
        status: 200,
        reply: {
          kind: "buttons",
          header: "Confirm Finance Email",
          body: `To: ${toEmail}\nCC: None\nSubject: ${subject}\nAttachments: Print-ready PDF + Excel\n\nExpires in 15 min.`,
          buttons: [
            { id: `email_confirm:${token}`, title: "Confirm & Send" },
            { id: `email_cancel:${token}`, title: "Cancel" },
          ],
        },
      };
    }
    if (id.startsWith("email_confirm:")) {
      const token = id.slice("email_confirm:".length);
      const emailStore = deps.stagedEmailStore ?? getStagedEmailStore();
      const staged = await emailStore.get(token, now);
      if (!staged) {
        return {
          status: 404,
          reply: { kind: "text", body: "This email confirmation has expired or was already sent." },
        };
      }
      if (staged.waIdHash !== user.waIdHash) {
        return {
          status: 403,
          reply: { kind: "text", body: "You cannot confirm another user's email attachment." },
        };
      }
      const idemKey = buildEmailIdempotencyKey(token, user.waIdHash);
      const lock = await emailStore.acquireLedger(
        idemKey,
        user.waIdHash.slice(0, 8),
        staged.reportType,
        now
      );
      if (!lock.acquired) {
        return {
          status: 200,
          reply: {
            kind: "text",
            body: `Already processed ${staged.filename} — no duplicate email was sent.`,
          },
        };
      }
      try {
        if (staged.artifactKind === "finance_claim") {
          const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
          const claim = await fcStore.get(user.waIdHash, now);
          if (!claim || claim.claimId !== staged.financeClaimId) {
            await emailStore.markLedgerFailed(idemKey, "CLAIM_NOT_FOUND", now);
            return {
              status: 404,
              reply: { kind: "text", body: "That finance claim draft has expired or is unavailable." },
            };
          }
          const downloader =
            deps.mediaDownloaderFn ??
            ((mediaId: string) => downloadWhatsAppMedia(mediaId, undefined, 10 * 1024 * 1024, deps.waClientConfig));
          const receiptBinaries: Array<{ index: number; buffer: Buffer; mimeType: string }> = [];
          for (const item of claim.items) {
            if (!item.mediaId) continue;
            const dl = await downloader(item.mediaId);
            if (dl.ok) receiptBinaries.push({ index: item.index, buffer: dl.buffer, mimeType: dl.mimeType });
          }
          const pack = await buildFinanceVoucherPack({
            claimId: claim.claimId,
            claimantName: claim.claimantName,
            claimantEmail: claim.claimantEmail,
            role: claim.role,
            meetingName: claim.meetingName,
            meetingDates: claim.meetingDates,
            city: claim.city,
            items: claim.items,
            receiptBinaries,
            nowMs: now,
          });
          const totals = calculateClaimTotals(claim.items);
          const sendRes = await sendTransactionalEmail(
            {
              toEmail: staged.toEmail,
              cc: staged.ccEmails.length > 0 ? staged.ccEmails : undefined,
              subject: staged.subject,
              text: `Attached is Meeting Expense Claim ${claim.claimId} (${claim.meetingName}, ${totals.grandTotalFormatted}) with stitched receipt annexures and Excel backup.`,
              html: `<p>Attached is Meeting Expense Claim <strong>${claim.claimId}</strong> (${claim.meetingName}, ${totals.grandTotalFormatted}) with stitched receipt annexures and Excel backup.</p>`,
              category: "digest",
              attachments: [
                { filename: pack.pdfFilename, contentBase64: pack.pdfBuffer.toString("base64"), mimeType: pack.pdfMimeType },
                { filename: pack.xlsxFilename, contentBase64: pack.xlsxBuffer.toString("base64"), mimeType: pack.xlsxMimeType },
              ],
            },
            deps.mailerDeps
          );
          if (!sendRes.ok) {
            await emailStore.markLedgerFailed(idemKey, sendRes.reasonCode || "SEND_FAILED", now);
            return {
              status: 200,
              reply: {
                kind: "text",
                body: `Email sending isn't connected yet. Both ${pack.pdfFilename} and ${pack.xlsxFilename} are already delivered right above in chat.`,
              },
            };
          }
          await emailStore.markLedgerSent(idemKey, now);
          await emailStore.markConsumed(token);
          return {
            status: 200,
            reply: {
              kind: "text",
              body: `Sent ${pack.pdfFilename} & ${pack.xlsxFilename} to ${staged.toEmail}.`,
            },
          };
        }

        const bundles: StateExportBundle[] = [];
        if (deps.data.getStateExportBundle) {
          for (const sc of staged.scopeStates) {
            const b = await deps.data.getStateExportBundle(sc, staged.dateFrom, staged.dateTo);
            if (b) bundles.push(b);
          }
        }
        const artifact =
          staged.artifactKind === "deck"
            ? await generateExecutiveDeck({
                deckType: staged.deckType || "hhxr_executive",
                scopeStates: staged.scopeStates,
                states: bundles,
                format: staged.format || "pptx",
                periodLabel: staged.periodLabel,
                delivery: "email",
                nowMs: now,
              })
            : await compileExcelReport({
                reportType: staged.reportType,
                scopeStates: staged.scopeStates,
                dateFrom: staged.dateFrom,
                dateTo: staged.dateTo,
                delivery: "email",
                states: bundles,
                nowMs: now,
              });

        const sendRes = await sendTransactionalEmail(
          {
            toEmail: staged.toEmail,
            cc: staged.ccEmails.length > 0 ? staged.ccEmails : undefined,
            subject: staged.subject,
            text: `Attached is the zero-PII ${artifact.filename} report compiled from live SAMADHAAN HHXR data.`,
            html: `<p>Attached is the zero-PII <strong>${artifact.filename}</strong> report compiled from live SAMADHAAN HHXR data.</p>`,
            category: "digest",
            attachments: [
              {
                filename: artifact.filename,
                contentBase64: artifact.buffer.toString("base64"),
                mimeType: artifact.mimeType,
              },
            ],
          },
          deps.mailerDeps
        );
        if (!sendRes.ok) {
          await emailStore.markLedgerFailed(idemKey, sendRes.reasonCode || "SEND_FAILED", now);
          return {
            status: 200,
            reply: {
              kind: "buttons",
              header: "Email Not Connected",
              body: "Email sending isn't connected yet — tap below or say 'send in chat' and I'll drop the file right here instead.",
              buttons: [
                { id: `export_chat:${token}`, title: "Send in Chat" },
                { id: `email_cancel:${token}`, title: "Cancel" },
              ],
            },
          };
        }
        await emailStore.markLedgerSent(idemKey, now);
        await emailStore.markConsumed(token);
        return {
          status: 200,
          reply: {
            kind: "text",
            body: `Sent ${artifact.filename} to ${staged.toEmail}${staged.ccEmails.length > 0 ? ` (CC: ${staged.ccEmails.join(", ")})` : ""}.`,
          },
        };
      } catch (err) {
        const errCode = err instanceof Error ? err.name : "EMAIL_EXPORT_ERROR";
        await emailStore.markLedgerFailed(idemKey, errCode, now);
        throw err;
      }
    }
    if (id.startsWith("export_chat:")) {
      const token = id.slice("export_chat:".length);
      const emailStore = deps.stagedEmailStore ?? getStagedEmailStore();
      const staged = await emailStore.get(token, now);
      if (!staged) {
        return {
          status: 404,
          reply: { kind: "text", body: "That staged export has expired. Just ask me to generate it again!" },
        };
      }
      if (staged.waIdHash !== user.waIdHash) {
        return {
          status: 403,
          reply: { kind: "text", body: "You cannot access another user's staged export." },
        };
      }
      await emailStore.markConsumed(token);
      if (staged.artifactKind === "deck") {
        const r = await executeRegisteredTool("generate_presentation_deck", toolCtx, {
          deckType: staged.deckType || "hhxr_executive",
          states: staged.scopeStates,
          format: staged.format || "pptx",
          periodLabel: staged.periodLabel,
          delivery: "chat",
        });
        return { status: r.status, reply: r.message };
      }
      const r = await executeRegisteredTool("generate_excel_report", toolCtx, {
        reportType: staged.reportType,
        stateCodes: staged.scopeStates,
        dateFrom: staged.dateFrom,
        dateTo: staged.dateTo,
        delivery: "chat",
      });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("email_cancel:")) {
      const token = id.slice("email_cancel:".length);
      const emailStore = deps.stagedEmailStore ?? getStagedEmailStore();
      const staged = await emailStore.get(token, now);
      if (staged && staged.waIdHash === user.waIdHash) {
        await emailStore.markConsumed(token);
      }
      return {
        status: 200,
        reply: { kind: "text", body: "Staged email cancelled. No email was sent." },
      };
    }
    if (id.startsWith("confirm:")) {
      const token = id.slice("confirm:".length);
      const r = await executeRegisteredTool("commit_staged_update", toolCtx, { token });
      return { status: r.status, reply: r.message };
    }
    if (id.startsWith("cancel:")) {
      const token = id.slice("cancel:".length);
      const pending = await deps.store.getPendingWrite(token, now);
      if (pending && pending.waIdHash === user.waIdHash) {
        await deps.store.markPendingWriteConsumed(token);
      }
      return {
        status: 200,
        reply: { kind: "text", body: "Pending update cancelled. No sheet changes were made." },
      };
    }
    return { status: 200, reply: buildWelcomeMenuForRole(user) };
  }

  // 6b. Authenticated voice note / photo -> Finance receipt intake if active claim, else Cloud Tasks
  if (event.kind === "audio" || event.kind === "image") {
    if (event.kind === "image") {
      const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
      const activeClaim = await fcStore.get(user.waIdHash, now);
      if (activeClaim && (activeClaim.stage === "COLLECTING_RECEIPTS" || activeClaim.stage === "AWAITING_REVIEW")) {
        if (activeClaim.items.length >= MAX_CLAIM_RECEIPTS) {
          return {
            status: 200,
            reply: { kind: "text", body: `Maximum of ${MAX_CLAIM_RECEIPTS} receipts reached for ${activeClaim.claimId}. Reply DONE to review and generate your voucher.` },
          };
        }
        const downloader =
          deps.mediaDownloaderFn ??
          ((mediaId: string) => downloadWhatsAppMedia(mediaId, undefined, 10 * 1024 * 1024, deps.waClientConfig));
        const dl = await downloader(event.mediaId);
        if (!dl.ok) {
          return {
            status: 200,
            reply: { kind: "text", body: `Couldn't download that receipt (${dl.reason}). Please resend a clear JPEG/PNG photo.` },
          };
        }
        const extractor = deps.receiptExtractorFn ?? extractReceiptWithVision;
        const ext = await extractor({ buffer: dl.buffer, mimeType: dl.mimeType });
        const nextItem: FinanceLineItem = {
          index: activeClaim.items.length + 1,
          vendor: ext.vendor,
          billDate: ext.billDate,
          billNo: ext.billNo,
          category: ext.category,
          baseAmountPaise: ext.baseAmountPaise,
          gstAmountPaise: ext.gstAmountPaise,
          totalAmountPaise: ext.totalAmountPaise,
          confidence: ext.confidence,
          needsManualAmount: ext.needsManualAmount,
          notes: ext.notes,
          mediaId: event.mediaId,
          mimeType: dl.mimeType,
        };
        const updatedClaim = {
          ...activeClaim,
          stage: "COLLECTING_RECEIPTS" as const,
          items: [...activeClaim.items, nextItem],
          updatedAt: now,
          expiresAt: now + FINANCE_CLAIM_TTL_MS,
        };
        await fcStore.save(updatedClaim);
        if (nextItem.needsManualAmount) {
          return {
            status: 200,
            reply: {
              kind: "text",
              body: `Added Bill #${nextItem.index} (${nextItem.vendor}), but the total looks blurry or unclear. Please reply "fix bill ${nextItem.index} to <amount>" before generating, or send the next bill.`,
            },
          };
        }
        return {
          status: 200,
          reply: {
            kind: "text",
            body: `Added Bill #${nextItem.index}: ${nextItem.vendor} (${nextItem.category}) — ${formatInr(nextItem.totalAmountPaise)}. Send the next bill or reply DONE.`,
          },
        };
      }
    }
    if (!deps.conversationalAdapter) {
      return {
        status: 200,
        reply: {
          kind: "text",
          body: "Voice & photo processing is currently offline. Please send a text message or 'menu'.",
        },
      };
    }
    deps.onTypingNeeded?.(event.messageId);
    if (deps.tasksMode === "cloud-tasks" && deps.enqueueConversationalTurn) {
      const enq = await deps.enqueueConversationalTurn(event);
      if (enq.ok) {
        return { status: 200, queued: true };
      }
      return {
        status: 200,
        reply: {
          kind: "text",
          body: "Couldn't queue your media message right now. Please try sending text or 'menu'.",
        },
      };
    }
    // Inline fallback (caller should use executeConversationalTurnForBoundUser with media buffer)
    return {
      status: 200,
      reply: {
        kind: "text",
        body: "Media received. Please resend or ask via text while inline processing is active.",
      },
    };
  }

  // 7. Deterministic text commands
  if (event.kind !== "text") {
    return { status: 200, reply: buildWelcomeMenuForRole(user) };
  }
  const rawText = event.text.trim();
  const lower = rawText.toLowerCase();

  const authCmd = classifyAuthCommand(rawText);
  if (authCmd === "LOGOUT_NOW") {
    if (deps.store.clearConversation) {
      await deps.store.clearConversation(user.waIdHash);
    }
    const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
    await fcStore.clear(user.waIdHash);
    const reply = await handleLogout(user, deps.store, now);
    return { status: 200, reply };
  }
  if (authCmd === "ROLE_SWITCH_GUIDE") {
    const scopeNow =
      user.role === "PM" ? "Program Manager (all 8 states, read-only)" : `${user.role} (${user.states.join(", ")})`;
    return {
      status: 200,
      reply: {
        kind: "buttons",
        header: "Switch Role / Re-Auth",
        body: `You're currently signed in as ${scopeNow}. Role changes require real Email OTP re-authentication — tap below to sign out (or type LOGOUT), then send START and verify with your email for the role you want.`,
        buttons: [{ id: "auth:logout", title: "Sign Out Now" }],
      },
    };
  }
  const identityMsg = classifyIdentityMessage(rawText);
  if (identityMsg.kind === "ASK_IDENTITY") {
    const friendly = deriveFriendlyUserName(user);
    const roleDesc =
      user.role === "PM"
        ? "Program Manager read-only access across all 8 states"
        : `${user.role} ${user.canWriteSheets ? "editor" : "read-only"} access for ${user.states.join(", ")}`;
    return {
      status: 200,
      reply: {
        kind: "text",
        body: `You're signed in as ${friendly} (${user.email}) with ${roleDesc}.`,
      },
    };
  }
  if (identityMsg.kind === "SELF_INTRO") {
    const roleDesc =
      user.role === "PM"
        ? "Program Manager (read-only across all 8 states)"
        : `${user.role} (${user.states.join(", ")})`;
    return {
      status: 200,
      reply: {
        kind: "text",
        body: `Nice to meet you, ${identityMsg.statedName}! You're signed in as ${roleDesc} — what would you like to check?`,
      },
    };
  }
  if (lower === "reset" || lower === "new chat") {
    if (deps.store.clearConversation) {
      await deps.store.clearConversation(user.waIdHash);
    }
    return {
      status: 200,
      reply: {
        kind: "text",
        body: "Conversation context cleared. How can I help you with SAMADHAAN HHXR?",
      },
    };
  }
  if (lower === "menu" || lower === "help" || lower === "start") {
    return { status: 200, reply: buildWelcomeMenuForRole(user) };
  }
  if (lower === "summary" || lower === "kpi" || lower === "national") {
    const r =
      user.role === "PM"
        ? await executeRegisteredTool("get_national_cascade", toolCtx, {})
        : await executeRegisteredTool("get_state_detail", toolCtx, { stateCode: user.states[0] });
    return { status: r.status, reply: r.message };
  }
  if (lower === "states") {
    const r = await executeRegisteredTool("get_state_breakdown", toolCtx, {});
    return { status: r.status, reply: r.message };
  }
  if (lower === "pending" || lower === "backlog") {
    const r = await executeRegisteredTool("get_pending_backlog", toolCtx, {
      stateCode: user.role === "PM" ? undefined : user.states[0],
    });
    return { status: r.status, reply: r.message };
  }
  if (lower === "missing" || lower === "vision" || lower === "files") {
    const r = await executeRegisteredTool("get_missing_vision_files", toolCtx, {});
    return { status: r.status, reply: r.message };
  }
  if (lower.startsWith("state ")) {
    const code = rawText.slice(6).trim().toUpperCase();
    const r = await executeRegisteredTool("get_state_detail", toolCtx, { stateCode: code });
    return { status: r.status, reply: r.message };
  }
  if (lower.startsWith("case ")) {
    const parts = rawText.slice(5).trim().split(/\s+/);
    const hasStatePrefix = parts.length >= 2 && /^[A-Za-z]{2}$/.test(parts[0]!);
    const stateCode = hasStatePrefix ? parts[0]!.toUpperCase() : user.states[0];
    const caseId = hasStatePrefix ? parts[1]! : parts[0]!;
    const r = await executeRegisteredTool("lookup_case_by_id", toolCtx, {
      stateCode,
      caseId,
    });
    return { status: r.status, reply: r.message };
  }
  if (lower.startsWith("update ") && !isInteractiveLinelistTrigger(rawText)) {
    const rest = rawText.slice(7).trim();
    const firstSpace = rest.indexOf(" ");
    if (firstSpace < 0) {
      return {
        status: 400,
        reply: {
          kind: "text",
          body: "Usage: update <CASE_ID> referralStatus=Referred referralDate=YYYY-MM-DD",
        },
      };
    }
    const targetToken = rest.slice(0, firstSpace).trim();
    const kvStr = rest.slice(firstSpace + 1).trim();
    const patch = parseInlineUpdateArgs(kvStr);
    if (!patch) {
      return {
        status: 400,
        reply: { kind: "text", body: "No field=value updates detected." },
      };
    }
    const stateCode = /^[A-Z]{2}-[A-Z]{2}-/i.test(targetToken)
      ? targetToken.split("-")[1]!.toUpperCase()
      : user.states[0] || "";
    const r = await executeRegisteredTool("stage_followup_update", toolCtx, {
      stateCode,
      caseId: targetToken,
      patch,
    });
    return { status: r.status, reply: r.message };
  }

  // 7a-0. Guided FINANCE_CLAIM State Machine (isolated from clinical P&OCS_HHXR_P2 data)
  const fcStore = deps.financeClaimStore ?? getFinanceClaimStore();
  const activeClaim = await fcStore.get(user.waIdHash, now);
  if (activeClaim && activeClaim.stage !== "GENERATED") {
    if (lower === "cancel" || lower === "cancel claim") {
      await fcStore.clear(user.waIdHash);
      return {
        status: 200,
        reply: { kind: "text", body: `Cancelled finance claim ${activeClaim.claimId}.` },
      };
    }
    if (activeClaim.stage === "AWAITING_META") {
      const meta = parseMeetingMetaText(rawText);
      const next = {
        ...activeClaim,
        ...meta,
        stage: "COLLECTING_RECEIPTS" as const,
        updatedAt: now,
        expiresAt: now + FINANCE_CLAIM_TTL_MS,
      };
      await fcStore.save(next);
      return {
        status: 200,
        reply: {
          kind: "text",
          body: `Got it — ${next.meetingName} (${next.meetingDates}, ${next.city}).\nNow send photos of your travel, hotel, or stationery bills (or type a manual line like "Auto fare 350 today"). Reply DONE when you're ready to review.`,
        },
      };
    }
    if (lower === "done" || lower === "review" || lower === "finish") {
      if (activeClaim.items.length === 0) {
        return {
          status: 200,
          reply: { kind: "text", body: "No bills added yet! Send a receipt photo or type an expense like 'Auto fare 350', or type CANCEL to exit." },
        };
      }
      const next = { ...activeClaim, stage: "AWAITING_REVIEW" as const, updatedAt: now, expiresAt: now + FINANCE_CLAIM_TTL_MS };
      await fcStore.save(next);
      return { status: 200, reply: buildClaimReviewMessage(next) };
    }
    const edited = applyClaimTextEdit(activeClaim.items, rawText);
    if (edited) {
      const next = { ...activeClaim, items: edited.updated, updatedAt: now, expiresAt: now + FINANCE_CLAIM_TTL_MS };
      await fcStore.save(next);
      if (activeClaim.stage === "AWAITING_REVIEW") {
        const rev = buildClaimReviewMessage(next);
        return {
          status: 200,
          reply: rev.kind === "buttons" ? { ...rev, body: `${edited.replyNote}\n\n${rev.body}`.slice(0, 1020) } : rev,
        };
      }
      return {
        status: 200,
        reply: { kind: "text", body: `${edited.replyNote} Send the next bill or reply DONE.` },
      };
    }
  }

  if (isFinanceClaimIntent(rawText)) {
    const draft = createDraftClaim({
      waIdHash: user.waIdHash,
      claimantName: user.displayName,
      claimantEmail: user.email,
      role: user.role,
      nowMs: now,
    });
    await fcStore.save(draft);
    return {
      status: 200,
      reply: {
        kind: "text",
        body: `Happy to help put together your meeting expense claim (${draft.claimId})!\nPlease share the Meeting Name, Dates, and City (for example: "National Review Meeting, Dec 28-29, New Delhi").`,
      },
    };
  }

  // 7a-0b. Interactive Linelist short-code / positional alias / custom date handler
  const ilConv = deps.store.getConversation
    ? await deps.store.getConversation(user.waIdHash, now)
    : null;
  const activeIl = ilConv?.activeWorkflow?.kind === "INTERACTIVE_LINELIST" ? ilConv.activeWorkflow : undefined;
  if (activeIl && user.role !== "PM" && user.canWriteSheets) {
    if (activeIl.pendingAction && activeIl.selectedCaseId) {
      const customIso = normalizeCustomDateToIso(rawText);
      if (customIso) {
        const r = await executeRegisteredTool("stage_batch_case_updates", toolCtx, {
          stateCode: activeIl.stateCode,
          updates: [mapActionAndDateToUpdateItem(activeIl.pendingAction, activeIl.selectedCaseId, customIso)],
        });
        return { status: r.status, reply: r.message };
      }
    }
    const matched = resolveCaseIdFromShortOrPosition(rawText, activeIl.linelistCases ?? []);
    if (matched) {
      const foundIdx = (activeIl.linelistCases ?? []).findIndex((c) => c.caseId === matched.caseId);
      if (deps.store.saveConversation) {
        await deps.store.saveConversation({
          waIdHash: user.waIdHash,
          memorySchemaVersion: 2,
          turns: ilConv?.turns ?? [],
          activeWorkflow: { ...activeIl, selectedCaseId: matched.caseId, index: Math.max(0, foundIdx), pendingAction: undefined, updatedAt: now },
          updatedAt: now,
          expiresAt: now + CONVERSATION_TTL_MS,
        });
      }
      return { status: 200, reply: buildStageActionButtons(matched, activeIl.stateCode) };
    }
  }

  if (isInteractiveLinelistTrigger(rawText)) {
    if (user.role === "PM" || !user.canWriteSheets) {
      return {
        status: 403,
        reply: { kind: "text", body: "Interactive case update drawers are restricted to SPM / M&E editors. PM sessions are read-only." },
      };
    }
    const sc = user.states[0] || "";
    const parsedMonth = parseMonthToIsoPrefix(rawText, now);
    const monthIso = parsedMonth || new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7);
    const cases = await loadZeroPiiLinelistCases(deps.data, sc, monthIso);
    if (cases.length === 0) {
      return {
        status: 200,
        reply: { kind: "text", body: `No pending suspected cases found in ${sc} for ${monthIso}.` },
      };
    }
    const nextWf: WaActiveWorkflow = {
      kind: "INTERACTIVE_LINELIST",
      stateCode: sc,
      queue: [],
      index: 0,
      updatedAt: now,
      monthFilter: monthIso,
      page: 0,
      linelistCases: cases,
    };
    if (deps.store.saveConversation) {
      await deps.store.saveConversation({
        waIdHash: user.waIdHash,
        memorySchemaVersion: 2,
        turns: ilConv?.turns ?? [],
        activeWorkflow: nextWf,
        updatedAt: now,
        expiresAt: now + CONVERSATION_TTL_MS,
      });
    }
    return {
      status: 200,
      reply: parsedMonth
        ? buildCaseLinelistList(sc, cases, 0)
        : buildScopePickerList(sc, cases, monthIso),
    };
  }

  // 7a. Guided FOLLOWUP_PROBE Workflow (SPM/ME step-by-step case triage; PM strictly read-only)
  const existingConv = deps.store.getConversation
    ? await deps.store.getConversation(user.waIdHash, now)
    : null;
  const activeWf = existingConv?.activeWorkflow;
  if (activeWf && activeWf.kind === "FOLLOWUP_PROBE" && user.role !== "PM") {
    if (lower === "stop" || lower === "exit" || lower === "cancel") {
      if (deps.store.saveConversation && existingConv) {
        await deps.store.saveConversation({
          ...existingConv,
          activeWorkflow: undefined,
          updatedAt: now,
          expiresAt: now + CONVERSATION_TTL_MS,
        });
      }
      return {
        status: 200,
        reply: { kind: "text", body: "Guided follow-up probe closed. No unconfirmed changes were made." },
      };
    }

    if (lower === "skip" || lower === "next") {
      const nextIdx = activeWf.index + 1;
      if (nextIdx >= activeWf.queue.length) {
        if (deps.store.saveConversation && existingConv) {
          await deps.store.saveConversation({
            ...existingConv,
            activeWorkflow: undefined,
            updatedAt: now,
            expiresAt: now + CONVERSATION_TTL_MS,
          });
        }
        return {
          status: 200,
          reply: { kind: "text", body: `Done! You walked through all ${activeWf.queue.length} queued case(s) for ${activeWf.stateCode}.` },
        };
      }
      const nextWf: WaActiveWorkflow = { ...activeWf, index: nextIdx, updatedAt: now };
      if (deps.store.saveConversation && existingConv) {
        await deps.store.saveConversation({
          ...existingConv,
          activeWorkflow: nextWf,
          updatedAt: now,
          expiresAt: now + CONVERSATION_TTL_MS,
        });
      }
      return { status: 200, reply: { kind: "text", body: formatProbePrompt(nextWf) } };
    }

    const patch = parseQuickProbePatch(rawText);
    const currentItem = activeWf.queue[activeWf.index];
    if (patch && currentItem) {
      const staged = await executeRegisteredTool("stage_followup_update", toolCtx, {
        stateCode: activeWf.stateCode,
        caseId: currentItem.caseId,
        patch,
      });
      const nextIdx = activeWf.index + 1;
      const updatedWf: WaActiveWorkflow | undefined =
        nextIdx < activeWf.queue.length
          ? { ...activeWf, index: nextIdx, updatedAt: now }
          : undefined;
      if (deps.store.saveConversation && existingConv) {
        await deps.store.saveConversation({
          ...existingConv,
          activeWorkflow: updatedWf,
          updatedAt: now,
          expiresAt: now + CONVERSATION_TTL_MS,
        });
      }
      return { status: staged.status, reply: staged.message };
    }
  }

  if (isFollowUpProbeIntent(rawText)) {
    if (user.role === "PM") {
      const r = await executeRegisteredTool("get_weekly_reconciliation", toolCtx, {
        mode: "monday-gaps",
      });
      return {
        status: r.status,
        reply: {
          kind: "text",
          body: `${r.message.kind === "text" ? r.message.body : ""}\n\nNote: PM sessions are read-only — state SPM/M&E users can run interactive write probes.`.trim(),
        },
      };
    }
    const sc = user.states[0] || "";
    const queue = deps.data.getFollowUpProbeQueue
      ? await deps.data.getFollowUpProbeQueue(sc, 5)
      : [];
    if (queue.length === 0) {
      return {
        status: 200,
        reply: {
          kind: "text",
          body: `No pending or missing-in-SPM suspected cases found in ${sc}. Everything looks up to date!`,
        },
      };
    }
    const wf: WaActiveWorkflow = {
      kind: "FOLLOWUP_PROBE",
      stateCode: sc,
      queue,
      index: 0,
      updatedAt: now,
    };
    if (deps.store.saveConversation) {
      await deps.store.saveConversation({
        waIdHash: user.waIdHash,
        memorySchemaVersion: 2,
        turns: existingConv?.turns ?? [],
        activeWorkflow: wf,
        updatedAt: now,
        expiresAt: now + CONVERSATION_TTL_MS,
      });
    }
    return {
      status: 200,
      reply: { kind: "text", body: formatProbePrompt(wf) },
    };
  }

  // 7b. Deterministic Pre-LLM Gateways (zero LLM, zero hallucination)
  const preCheck = classifyTurnIntent(rawText);
  if (preCheck.intent === "INACTIVE_STATE" && preCheck.inactiveState) {
    return {
      status: 200,
      reply: {
        kind: "text",
        body: buildInactiveStateReply(preCheck.inactiveState),
      },
    };
  }
  if (preCheck.intent === "PURE_GREETING") {
    const historyRec = deps.store.getConversation
      ? await deps.store.getConversation(user.waIdHash, now)
      : null;
    const history = historyRec?.turns ?? [];
    const reply = buildStarterGreetingMessage(user, rawText, history, now);
    const replyBody = reply.kind === "text" || reply.kind === "buttons" ? reply.body : "";
    if (deps.store.saveConversation) {
      const updatedTurns: WaConversationTurn[] = [
        ...history,
        { role: "user" as const, content: rawText.slice(0, 160), timestamp: now },
        { role: "assistant" as const, content: replyBody.slice(0, 480), timestamp: now },
      ].slice(-CONVERSATION_MAX_TURNS);
      await deps.store.saveConversation({
        waIdHash: user.waIdHash,
        memorySchemaVersion: 2,
        turns: updatedTurns,
        updatedAt: now,
        expiresAt: now + CONVERSATION_TTL_MS,
      });
    }
    return { status: 200, reply };
  }
  if (preCheck.intent === "SMALL_TALK_OR_SUPPORT") {
    const historyRec = deps.store.getConversation
      ? await deps.store.getConversation(user.waIdHash, now)
      : null;
    const history = historyRec?.turns ?? [];
    const replyText = buildSmallTalkOrSupportText(rawText, user.role, user.states);
    if (deps.store.saveConversation) {
      const updatedTurns: WaConversationTurn[] = [
        ...history,
        { role: "user" as const, content: rawText.slice(0, 160), timestamp: now },
        { role: "assistant" as const, content: replyText.slice(0, 480), timestamp: now },
      ].slice(-CONVERSATION_MAX_TURNS);
      await deps.store.saveConversation({
        waIdHash: user.waIdHash,
        memorySchemaVersion: 2,
        turns: updatedTurns,
        updatedAt: now,
        expiresAt: now + CONVERSATION_TTL_MS,
      });
    }
    return { status: 200, reply: { kind: "text", body: replyText } };
  }

  // 8. Phase-2 Conversational AI Agent (Cloud Tasks async OR inline)
  if (deps.conversationalAdapter) {
    const dayBudget = await deps.store.checkRateLimit(
      `llm_day:${user.waIdHash}`,
      LLM_DAILY_MAX_TURNS,
      LLM_DAILY_WINDOW_MS,
      now
    );
    if (!dayBudget.allowed) {
      return {
        status: 429,
        reply: {
          kind: "text",
          body: "Daily conversational limit reached. You can still use 'menu', 'summary', 'pending', or 'states' anytime.",
        },
      };
    }

    deps.onTypingNeeded?.(event.messageId);
    if (deps.tasksMode === "cloud-tasks" && deps.enqueueConversationalTurn) {
      const enq = await deps.enqueueConversationalTurn(event);
      if (enq.ok) {
        return { status: 200, queued: true };
      }
      // Safe fallback to inline deterministic menu if Cloud Tasks enqueue fails
      const fb = await new DeterministicFallbackAdapter().interpretNaturalLanguage(
        user,
        rawText,
        getLlmToolsForUser(user)
      );
      return {
        status: 200,
        reply: fb.kind === "tool_call" ? buildWelcomeMenuForRole(user) : fb.message,
      };
    }

    const historyRec = deps.store.getConversation
      ? await deps.store.getConversation(user.waIdHash, now)
      : null;
    const convRes = await deps.conversationalAdapter.runTurn({
      user,
      userText: rawText,
      history: historyRec?.turns ?? [],
      allowedTools: getLlmToolsForUser(user),
      toolCtx,
      nowMs: now,
    });
    return { status: convRes.status === 500 ? 200 : convRes.status, reply: convRes.reply };
  }

  // Fallback deterministic adapter when LLM is disabled
  const adapter = deps.agentAdapter ?? new DeterministicFallbackAdapter();
  const allowedTools = getAllowedToolsForRole(user.role);
  const aiRes = await adapter.interpretNaturalLanguage(user, rawText, allowedTools);
  if (aiRes.kind === "tool_call") {
    const r = await executeRegisteredTool(aiRes.toolName, toolCtx, aiRes.args);
    return { status: r.status, reply: r.message };
  }
  return { status: 200, reply: aiRes.message };
}

/**
 * Executed asynchronously by `POST /api/whatsapp/agent-turn` (Cloud Tasks worker).
 * Skips inbound messageId re-deduplication because `webhook/route.ts` already claimed it,
 * while strictly re-checking binding + 15-min live ACL freshness + RBAC before calling the LLM.
 */
export async function executeConversationalTurnForBoundUser(
  event: QueueableInboundEvent,
  deps: RouterDeps,
  media?: MultimodalMediaInput
): Promise<RouterOutcome> {
  const now = (deps.nowMs ?? Date.now)();
  const waIdHash = hashWaId(event.from, deps.pepper);
  const existing = await deps.store.getBinding(waIdHash);
  if (!existing || !existing.active) {
    return {
      status: 403,
      reply: {
        kind: "text",
        body: "Your SAMADHAAN HHXR session is not active. Send your registered email to sign in.",
      },
    };
  }

  const onboardingDeps = {
    store: deps.store,
    pepper: deps.pepper,
    resolveIdentityByEmail: deps.resolveIdentityByEmail,
    sendOtpEmail: deps.sendOtpEmail,
    nowMs: deps.nowMs,
    generateOtp: deps.generateOtp,
  };
  const user = await refreshBindingIfStale(existing, onboardingDeps);
  if (!user || !user.active) {
    return {
      status: 403,
      reply: {
        kind: "text",
        body: "Your SAMADHAAN HHXR access has changed or been revoked.",
      },
    };
  }

  const toolCtx = {
    user,
    store: deps.store,
    data: deps.data,
    writeMode: deps.writeMode,
    pepper: deps.pepper,
    stagedEmailStore: deps.stagedEmailStore,
    sendDocumentToUser: async (doc: {
      buffer: Buffer;
      filename: string;
      mimeType: string;
      caption: string;
    }) => {
      const up = await uploadWhatsAppMedia(
        { buffer: doc.buffer, filename: doc.filename, mimeType: doc.mimeType },
        deps.waClientConfig
      );
      if (!up.ok) return { ok: false, errorCode: up.errorCode };
      const sent = await sendWhatsAppDocument(
        { to: event.from, mediaId: up.mediaId, filename: doc.filename, caption: doc.caption },
        deps.waClientConfig
      );
      return sent.ok ? { ok: true } : { ok: false, errorCode: sent.errorCode };
    },
    nowMs: deps.nowMs,
  };

  const userText =
    event.kind === "text"
      ? event.text.trim()
      : event.kind === "image"
      ? event.caption || ""
      : "";

  if (!deps.conversationalAdapter) {
    const fb = await new DeterministicFallbackAdapter().interpretNaturalLanguage(
      user,
      userText,
      getLlmToolsForUser(user)
    );
    return {
      status: 200,
      reply: fb.kind === "tool_call" ? buildWelcomeMenuForRole(user) : fb.message,
    };
  }

  const historyRec = deps.store.getConversation
    ? await deps.store.getConversation(user.waIdHash, now)
    : null;
  const convRes = await deps.conversationalAdapter.runTurn({
    user,
    userText,
    history: historyRec?.turns ?? [],
    allowedTools: getLlmToolsForUser(user),
    toolCtx,
    media,
    nowMs: now,
  });
  return { status: convRes.status === 500 ? 200 : convRes.status, reply: convRes.reply };
}
