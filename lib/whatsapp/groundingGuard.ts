import { sanitizeWhatsAppText } from "./client.ts";
import { detectInactiveStateMention, type TurnIntent } from "./intentGateway.ts";

export interface ExecutedToolRecord {
  name: string;
  ok: boolean;
  status: number;
  summary: string;
}

export interface GroundingVerificationInput {
  draftText: string;
  intent: TurnIntent;
  toolCalls: readonly string[];
  toolResults: readonly ExecutedToolRecord[];
  writeCommitted?: boolean;
}

export interface GroundingVerificationResult {
  passed: boolean;
  reason?:
    | "ZERO_TOOL_DATA_QUERY"
    | "UNGROUNDED_METRIC_WITHOUT_TOOL"
    | "FABRICATED_FACILITY_CODE"
    | "INACTIVE_STATE_LEAKAGE"
    | "FAKE_MUTATION_CLAIM"
    | "FAKE_AUTH_CHANGE"
    | "UNGROUNDED_NUMBER";
  detail?: string;
}

const FAKE_AUTH_CHANGE_RE =
  /\b(access\s+confirmed|no\s+formal\s+(sign[- ]?out|log[- ]?out)|switched\s+to\s+(spm|pm|m&e|me)\b|i\s+have\s+updated\s+your\s+role|i['’]?ve\s+updated\s+your\s+role|you\s+are\s+now\s+signed\s+in\s+as|switching\s+you\s+to\s+(spm|pm|m&e|me)\b|role\s+(?:has\s+been\s+)?changed\s+to)\b/i;

const CLINICAL_METRIC_TERM_RE =
  /\b(pending|overdue|suspected|presumptive|screened|screening|referred|referral|diagnosed|diagnosis|follow[- ]?ups?|cases?|missing|jails?|facilities|facility|tb|hiv|att|art)\b|%/i;

/**
 * Checks whether a sentence contains a clinical/program metric number (not a static
 * policy constant like "8 states", "3 days", "7 days", "2 min", "5 min", or a year).
 */
function findUngroundedMetricWithoutTool(draft: string): string | null {
  const sentences = draft.split(/(?<=[.!?])\s+|\n+/);
  for (const sentence of sentences) {
    if (!CLINICAL_METRIC_TERM_RE.test(sentence)) continue;
    const numRe = /\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?\b/g;
    let m: RegExpExecArray | null;
    while ((m = numRe.exec(sentence)) !== null) {
      const raw = m[0];
      const val = Number(raw.replace(/,/g, ""));
      if (!Number.isFinite(val)) continue;
      if (val >= 2020 && val <= 2035) continue;
      const before = sentence.slice(Math.max(0, m.index - 16), m.index).toLowerCase();
      const after = sentence.slice(m.index + raw.length, m.index + raw.length + 22).toLowerCase();
      // Allow static program/capability constants only (never counts of pending/overdue/etc.)
      if (val === 8 && /^\s*(active\s+)?states?\b/.test(after)) continue;
      if (val === 6 && /^\s*(-|\s)?slide\s*(deck|ppt|presentation)?\b|\s*slides?\b/.test(after)) continue;
      if ((val === 4 || val === 5 || val === 2) && /^\s*(-|\s)?tabs?\b/.test(after)) continue;
      if ((val === 2 || val === 5 || val === 10 || val === 15) && /^\s*(-|\s)?(min|minute)s?\b/.test(after)) continue;
      if ((val === 3 || val === 7) && /^\s*\+?\s*days?\b/.test(after)) continue;
      if (val === 1 && /^\s*(st|nd|rd|th)?\s*(turn|round|tap|step)\b/.test(after)) continue;
      if (val <= 10 && /^\s*$/.test(before) && /^[.)]\s/.test(after)) continue;
      // Allow dates like "29 Dec" or "2026-12-29"
      if (/\d{4}-\d{2}-?$/.test(before) || /^-\d{2}/.test(after)) continue;
      return raw;
    }
  }
  return null;
}

const SYNTHETIC_CODE_RE = /\b[A-Z]{2}-[A-Z]{2,5}-\d{2,3}\b/g;

const FAKE_MUTATION_RE =
  /\b(i\s+have|i['’]ve|we\s+have|we['’]ve)\s+(flagged|excluded|updated|marked|saved|removed|modified|logged|deleted|changed)\b|\bsaved\s+to\s+(the\s+)?(google\s+)?sheets?\b|\bremoved\s+from\s+future\b|\bflagged\b.{0,40}\binactive\b|\bexcluded\b.{0,40}\bfrom\s+future\b/i;

function extractIntegers(text: string): number[] {
  const nums: number[] = [];
  const matches = text.match(/\b\d{1,3}(?:,\d{3})+\b|\b\d+\b/g) || [];
  for (const m of matches) {
    const val = Number(m.replace(/,/g, ""));
    if (Number.isFinite(val)) nums.push(val);
  }
  return nums;
}

function isAllowedIgnorableNumber(
  raw: string,
  val: number,
  draft: string,
  index: number,
  isDraftMessage = false,
  topFacilityCount = 0
): boolean {
  // Ignore calendar years
  if (val >= 2020 && val <= 2035) return true;
  // Ignore program constant: 8 active states
  const after = draft.slice(index + raw.length, index + raw.length + 24).toLowerCase();
  const before = draft.slice(Math.max(0, index - 16), index).toLowerCase();
  if (val === 8 && /^\s*(active\s+)?states?\b/.test(after)) return true;
  // Ignore standard cache/threshold constants & small enumerations
  if (val === 2 && /^\s*(-|\s)?(min|minute)/i.test(after)) return true;
  if ((val === 3 || val === 7) && /^\s*(d\b|\+?\s*days?\b)/i.test(after)) return true;
  if (val === 5 && /^\s*(min|minute)/i.test(after)) return true;
  if (val === 100 && /^\s*%/.test(after)) return true;
  if (val === 1 && /^\s*(st|nd|rd|th)?\s*(turn|round|tap|step)\b/i.test(after)) return true;
  if (val === 0 && /^\s*(pending|overdue|missing|att|result|errors?)\b/i.test(after)) return true;
  // Ignore list numbering like "1. " or "2) " at line start
  if (val <= 10 && /(^|\n)\s*$/.test(before) && /^[.)]\s/.test(after)) return true;
  // Ignore dates like "29 Dec" or "2026-12-29"
  if (/\d{4}-\d{2}-?$/.test(before) || /^-\d{2}/.test(after)) return true;
  // Ignore clock times like "9:00 AM", "4:30 PM", "5 pm"
  if (/^:\d{2}/.test(after) || /^\s*(am|pm)\b/.test(after)) return true;
  // Pass 58B: Benign conversational numbers allowed in DRAFT_MESSAGE outreach notes
  if (isDraftMessage) {
    if ((val === 12 || val === 24 || val === 48 || val === 72) && /^\s*(hrs?|hours?)\b/.test(after)) return true;
    if (val >= 1 && val <= 10 && /^\s*(pm|am|pm\s+ist|am\s+ist|o'?clock)\b/.test(after)) return true;
    if (val >= 1 && val <= 10 && /^\s*(top\s+|priority\s+)?(facilit|jail|prison|site|centre|center)\w*\b/.test(after)) {
      if (topFacilityCount <= 0 || val <= topFacilityCount) return true;
    }
    if (val >= 1 && val <= 10 && /^\s*(working\s+|business\s+)?days?\b/.test(after)) return true;
  }
  return false;
}

function canExplainAsSumOrDiff(val: number, toolNums: readonly number[]): boolean {
  if (toolNums.length < 2) return false;
  // Dedupe & cap to keep check strictly O(k^2) tiny on hot path
  const unique = [...new Set(toolNums.filter((n) => n >= 0))].slice(0, 60);
  const set = new Set(unique);
  for (let i = 0; i < unique.length; i++) {
    const a = unique[i]!;
    if (set.has(val - a) && val - a >= 0) return true;
    if (set.has(a - val) && a - val >= 0) return true;
    if (set.has(val + a)) return true;
  }
  return false;
}

/**
 * Hot-path post-generation grounding verifier.
 * Blocks hallucinated numbers, fake facility codes, inactive state leaks, and fake mutation claims
 * BEFORE any LLM text reaches WhatsApp.
 */
export function verifyGroundedResponse(
  input: GroundingVerificationInput
): GroundingVerificationResult {
  const draft = sanitizeWhatsAppText(input.draftText);
  const toolCorpus = input.toolResults.map((t) => `${t.name}\n${t.summary}`).join("\n");
  const toolCorpusLower = toolCorpus.toLowerCase();

  // 1. Zero-tool block on DATA_QUERY, EXPORT_REQUEST, DRAFT_MESSAGE, and POLICY_OR_SOP_QUERY
  const requiresTool =
    input.intent === "DATA_QUERY" ||
    input.intent === "EXPORT_REQUEST" ||
    input.intent === "DRAFT_MESSAGE" ||
    input.intent === "POLICY_OR_SOP_QUERY";
  if (requiresTool && input.toolResults.length === 0) {
    return {
      passed: false,
      reason: "ZERO_TOOL_DATA_QUERY",
      detail: `${input.intent} answered without executing any live read/knowledge tool`,
    };
  }

  // 2. Fake mutation claim & fake auth/role-switch blockers
  if (FAKE_AUTH_CHANGE_RE.test(draft)) {
    return {
      passed: false,
      reason: "FAKE_AUTH_CHANGE",
      detail: "Draft claimed a fake role switch or access confirmation without real Email OTP re-auth",
    };
  }
  if (input.writeCommitted !== true && FAKE_MUTATION_RE.test(draft)) {
    return {
      passed: false,
      reason: "FAKE_MUTATION_CLAIM",
      detail: "Draft claimed a sheet/state mutation without a committed write",
    };
  }

  // 2b. Universal zero-tool clinical metric blocker (blocks hallucinated counts on ANY intent;
  // allow benign static capability phrases on SMALL_TALK_OR_SUPPORT / GREETING_OR_META)
  if (input.toolResults.length === 0) {
    const offendingNum = findUngroundedMetricWithoutTool(draft);
    if (offendingNum !== null) {
      return {
        passed: false,
        reason: "UNGROUNDED_METRIC_WITHOUT_TOOL",
        detail: `${input.intent}: clinical metric "${offendingNum}" emitted with zero tool calls`,
      };
    }
  }

  // 3. Fabricated facility/state code detector (e.g. WB-KOL-04, MN-IMP-01)
  const codeMatches = draft.match(SYNTHETIC_CODE_RE) || [];
  for (const code of codeMatches) {
    if (!toolCorpus.includes(code)) {
      return {
        passed: false,
        reason: "FABRICATED_FACILITY_CODE",
        detail: code,
      };
    }
  }

  // 4. Inactive state leakage detector when draft attaches numbers to a non-program state
  const mentionedInactive = detectInactiveStateMention(draft);
  if (
    mentionedInactive &&
    !toolCorpusLower.includes(mentionedInactive.toLowerCase()) &&
    /\d/.test(draft) &&
    !/does not run screening|not (in|part of) the program|not covered|inactive/i.test(draft)
  ) {
    return {
      passed: false,
      reason: "INACTIVE_STATE_LEAKAGE",
      detail: mentionedInactive,
    };
  }

  // 5. Numeric grounding audit for DATA_QUERY, DRAFT_MESSAGE & POLICY_OR_SOP_QUERY
  if (requiresTool && input.toolResults.length > 0) {
    const toolInts = extractIntegers(toolCorpus);
    const toolIntSet = new Set(toolInts);
    // Count distinct bulleted facility lines so drafts like "across these 4 facilities" pass accurately
    const facilityBulletMatches = toolCorpus.match(/^•\s+.+:\s*[\d,]+/gm) || [];
    const topFacilityCount = facilityBulletMatches.length;

    const numRe = /\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?\b/g;
    let m: RegExpExecArray | null;
    while ((m = numRe.exec(draft)) !== null) {
      const raw = m[0];
      // Skip decimals/percentages for strict integer audit (e.g. 98.1%, 1.3%)
      if (raw.includes(".")) continue;
      const after = draft.slice(m.index + raw.length, m.index + raw.length + 2);
      if (after.startsWith("%")) continue;

      const val = Number(raw.replace(/,/g, ""));
      if (!Number.isFinite(val)) continue;
      if (
        isAllowedIgnorableNumber(
          raw,
          val,
          draft,
          m.index,
          input.intent === "DRAFT_MESSAGE",
          topFacilityCount
        )
      ) {
        continue;
      }

      // Exact match in tool output OR exact 2-number sum/diff (e.g. 77 + 977 = 1054)
      if (toolIntSet.has(val) || canExplainAsSumOrDiff(val, toolInts)) continue;

      return {
        passed: false,
        reason: "UNGROUNDED_NUMBER",
        detail: String(val),
      };
    }
  }

  return { passed: true };
}

/**
 * Guaranteed-faithful, zero-asterisk deterministic summary rendered straight from
 * verified live tool outputs whenever the LLM draft fails grounding verification.
 */
export function buildDeterministicToolSummary(
  toolResults: readonly ExecutedToolRecord[]
): string {
  const usable = toolResults.filter((t) => t.summary.trim());
  if (usable.length === 0) {
    return "I could not verify live figures from P&OCS_HHXR_P2 just now. Please try again or send menu.";
  }
  const combined = usable
    .map((t) => sanitizeWhatsAppText(t.summary))
    .join("\n\n");
  return combined.length > 900 ? combined.slice(0, 899).trimEnd() + "…" : combined;
}

export interface WhatsAppTurnTrace {
  traceId: string;
  waIdHashPrefix: string;
  role: string;
  intent: string;
  provider: string;
  model: string;
  toolsCalled: string[];
  toolRounds: number;
  verifierPassed: boolean;
  verifierReason?: string;
  fallbackUsed: boolean;
  latencyMs: number;
}

/**
 * Emits one single-line structured JSON trace per turn (zero message text, zero phone numbers,
 * zero patient PII) for Cloud Logging / OpenTelemetry / Langfuse ingestion.
 */
export function emitTurnTrace(trace: WhatsAppTurnTrace): void {
  try {
    console.log(
      JSON.stringify({
        event: "hhxr_wa_turn_trace",
        timestamp: new Date().toISOString(),
        ...trace,
      })
    );
  } catch {
    // Never break user response on telemetry serialization
  }
}
