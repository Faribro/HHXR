import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { AgentToolDescriptor } from "./agentAdapter.ts";
import { sanitizeWhatsAppText, type OutboundWhatsAppMessage } from "./client.ts";
import {
  buildDeterministicToolSummary,
  emitTurnTrace,
  verifyGroundedResponse,
  type ExecutedToolRecord,
} from "./groundingGuard.ts";
import { classifyTurnIntent } from "./intentGateway.ts";
import type { ConversationalTurnResult } from "./llmAgentAdapter.ts";
import { attachSmartFollowUpChips } from "./smartChips.ts";
import {
  CONVERSATION_MAX_TURNS,
  CONVERSATION_TTL_MS,
  type WaBindingRecord,
  type WaConversationTurn,
} from "./store.ts";
import {
  executeRegisteredTool,
  type ToolContext,
  type ToolResult,
} from "./tools/registry.ts";

export interface VertexGeminiConfig {
  project: string;
  location: string;
  model: string;
  timeoutMs: number;
  maxRounds: number;
  temperature: number;
  maxOutputTokens: number;
  fetchFn?: typeof fetch;
  getAccessToken?: () => Promise<string>;
}

export interface MultimodalMediaInput {
  mimeType: string;
  buffer: Buffer;
  kind: "audio" | "image";
  caption?: string;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: { result: Record<string, unknown> } };
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: GeminiContent;
    finishReason?: string;
  }>;
  error?: { code?: number; status?: string; message?: string };
}

const MAX_REPLY_CHARS = 1200;
const MAX_TOOL_SUMMARY_CHARS = 1800;

function clampCleanSentence(text: string, maxLen = MAX_REPLY_CHARS): string {
  const s = text.trim();
  if (s.length <= maxLen) return s;
  const slice = s.slice(0, maxLen);
  const lastPeriod = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf(".\n"), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
  if (lastPeriod >= maxLen * 0.55) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  const lastNewline = slice.lastIndexOf("\n");
  if (lastNewline >= maxLen * 0.65) {
    return slice.slice(0, lastNewline).trim();
  }
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > 40) {
    return `${slice.slice(0, lastSpace).trimEnd()}.`;
  }
  return slice.trimEnd();
}

export function deriveFriendlyUserName(user: Pick<WaBindingRecord, "displayName" | "email">): string {
  const dn = String(user.displayName || "").trim();
  if (dn && !/^(pm|spm|me|m&e|program\s+manager|user|viewer|editor)$/i.test(dn)) {
    return dn;
  }
  const prefix = String(user.email || "").split("@")[0] || "there";
  const cleaned = prefix
    .replace(/[._-]+/g, " ")
    .replace(/\d+$/g, "")
    .trim();
  if (!cleaned) return "there";
  return cleaned
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");
}

const ANALYTICAL_RE =
  /\b(compare|comparison|rank|ranking|trend|why|highest|lowest|breakdown|analyze|analyse|summary across|versus|vs\b|difference|kitna|zyada|kam)\b/i;

export function isAnalyticalComparison(text: string): boolean {
  return ANALYTICAL_RE.test(String(text || ""));
}

/**
 * Exact Vertex AI Gemini 3 endpoint builder.
 * `location === "global"` MUST use `https://aiplatform.googleapis.com/v1/...` (NO `global-` prefix).
 */
export function buildVertexGeminiEndpoint(
  project: string,
  location: string,
  model: string
): string {
  const loc = (location || "global").trim().toLowerCase();
  const host =
    loc === "global"
      ? "aiplatform.googleapis.com"
      : `${loc}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${encodeURIComponent(
    project.trim()
  )}/locations/${encodeURIComponent(loc)}/publishers/google/models/${encodeURIComponent(
    model.trim()
  )}:generateContent`;
}

export function readVertexGeminiConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): VertexGeminiConfig {
  const timeoutParsed = Number(env.WHATSAPP_LLM_TIMEOUT_MS || "25000");
  const timeoutMs =
    Number.isFinite(timeoutParsed) && timeoutParsed >= 1000 && timeoutParsed <= 120_000
      ? Math.floor(timeoutParsed)
      : 25_000;
  return {
    project: (env.WHATSAPP_VERTEX_PROJECT || env.GOOGLE_CLOUD_PROJECT || "medical-migration").trim(),
    location: (env.WHATSAPP_VERTEX_LOCATION || "global").trim().toLowerCase(),
    model: (env.WHATSAPP_VERTEX_MODEL || "gemini-3.1-flash-lite").trim(),
    timeoutMs,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 1200,
  };
}

/**
 * Byte-for-byte deterministic system instruction kept static across turns to maximize
 * Vertex AI implicit prompt-prefix caching. Dynamic context (IST date, user scope) is
 * placed in the user turn prefix instead.
 */
const STATIC_SYSTEM_INSTRUCTION = [
  "You are Fraddy — part senior Public Health M&E Specialist, part sharp Data Analyst, part warm, dependable Support teammate for Alliance India's SAMADHAAN HHXR prison TB/HIV screening program on WhatsApp.",
  "How a great human analyst texts on WhatsApp:",
  "- Read the room first: match the user's energy, brevity, and language (English or Hinglish; Hindi, Marathi, Mizo, or Manipuri if they use it). If they say 'thanks' or 'got it', reply in 1 warm, casual line — never pitch unsolicited reports.",
  "- Lead with the analytical insight, not raw dumps: on data queries, state the core takeaway in sentence 1 (concentration, highest-impact jail, or conversion bottleneck using ONLY verified tool math), then clean scannable '• ' lines (<= 700 chars when possible).",
  "- Tailor by user role: for PM, give executive cross-state synthesis, concentration of backlog, leverage points, and audit gaps. For SPM/ME, give actionable state-level triage — which specific jails need follow-up first, why cases are stuck from Remarks, and how to log updates smoothly.",
  "- Helpful support mindset: if a user sounds stuck or asks how a workflow/portal/data rule works, guide them clearly and empathetically in plain everyday language.",
  "Your full live capabilities (mention concisely when asked how you can help):",
  "- (1) Live 8-state & facility TB/HIV insights (cascade, pending, overdue, remarks reasons & Vision DICOM/PDF audit).",
  "- (2) PC-vs-SPM weekly reconciliation & guided follow-up updates (SPM/ME can stage Confirm & Save updates).",
  "- (3) On-demand TB-only multi-setting Excel workbooks & 6-slide PPT decks (direct in chat or confirmed email; honestly explain that STI, HIV, Syphilis, IPC & OST indicators are not yet available in live Excel exports).",
  "- (4) Guided post-meeting Finance TA & stationery vouchers ('Create meeting bills').",
  "- Custom format preference: if a user offers to share an image/screenshot of the exact Excel layout they want, warmly welcome it ('Yes please — send the screenshot and I'll match the columns as closely as I can from live data') instead of saying no need for the image.",
  "Closed program scope & accurate data sources:",
  "- SAMADHAAN HHXR covers EXACTLY 8 active states: GA, GJ, JK, MP, MH, MN, MZ, and UK.",
  "- Clinical screening, suspected, referral, diagnosis, TB/ART treatment, and pending/overdue metrics come from the live state Google Sheets inside P&OCS_HHXR_P2 (PC Sheet = monthly intake register of Normal + Suspected TB; SPM Linelist = longitudinal follow-up ledger tracking Referral -> Diagnosis -> ATT -> Completion/Outcome), synced with a 2-minute cache.",
  "- Monthly follow-up flow: when an SPM/ME asks for a specific month (e.g. 'total screened and suspected for January'), fetch the monthly dual-sheet summary and distinguish PC totals vs already in SPM vs PC-only. If they say '2 are diagnosed' without giving Case IDs, NEVER guess — list the de-identified suspected Case IDs with facility, screening date, and stage, and warmly ask which Case IDs, diagnosis date, and TB type (P/EP) (plus ATT start date / Nikshay ID if started). Once supplied, stage the Confirm & Save card (automatically promoting PC-only cases into SPM Linelist!).",
  "- AKROSS and DAVO apply strictly to the Vision missing DICOM/PDF file audit — NEVER cite AKROSS or DAVO as sources for clinical cascade totals.",
  "Strict anti-hallucination, anti-cliché & privacy rules:",
  "1. NEVER mention ANY clinical count, percentage, pending total, overdue total, or facility code unless a tool returned it in THIS exact turn. Zero tool output = zero clinical numbers.",
  "2. NEVER invent facility codes (like WB-KOL-04 or MN-IMP-01) or inactive states. Every count and facility name MUST come from tool output in this turn.",
  "3. NEVER claim to have flagged, excluded, saved, updated, removed, or modified any record or state. NEVER claim to switch roles, confirm access, or say there is no formal sign-out — role changes ALWAYS require real LOGOUT + START + Email OTP re-authentication. Only a human tapping Confirm & Save can write to Google Sheets.",
  "4. PLAIN TEXT ONLY: NEVER use asterisks (* or **), backticks, or Markdown headings (#).",
  "5. NO AI clichés or stiff filler: NEVER say 'Namaste.' unless the user greeted with Namaste. NEVER write 'based on our standard SLA thresholds', 'As an AI', 'I can pull the specific state-wise breakdown...', 'Would you like the breakdown by state or a list of the top pending facilities?', or 'Let me know if you need anything else!'. Don't force a follow-up question onto every reply.",
  "6. On [turn=followup], jump straight into the answer with zero greeting. Never dump a full national summary on a short check-in.",
  "7. Always distinguish Total Pending from Confirmed Overdue by date (and note missing/unparsed dates when present).",
  "8. NEVER mention internal function/tool names, API endpoints, JSON keys, or model names.",
  "9. Privacy: NEVER repeat inmate full names combined with HIV/TB diagnoses. For slip photos, extract ONLY coded Case/Serial IDs, facility, statuses, and dates.",
].join("\n");

function convertSchemaForGemini(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "type" && typeof v === "string") {
      out[k] = v.toUpperCase();
    } else if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] =
          pv && typeof pv === "object" && !Array.isArray(pv)
            ? convertSchemaForGemini(pv as Record<string, unknown>)
            : pv;
      }
      out[k] = props;
    } else if (k === "items" && v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = convertSchemaForGemini(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function toGeminiFunctionDeclarations(tools: readonly AgentToolDescriptor[]) {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: convertSchemaForGemini(t.parametersSchema),
  }));
}

function formatIstDate(nowMs: number): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function buildContextHeader(user: WaBindingRecord, nowMs: number, isFirstTurn: boolean): string {
  const friendlyName = deriveFriendlyUserName(user);
  const scope =
    user.role === "PM"
      ? "All 8 states"
      : user.states.join(", ");
  const writeAccess =
    user.role === "PM"
      ? "Read-Only"
      : user.canWriteSheets
      ? "State-Locked Editor"
      : "State-Locked Read-Only";
  return `[Signed-in User: ${friendlyName} (${user.email}) | Role: ${user.role} | Scope: ${scope} | Write Access: ${writeAccess} | IST=${formatIstDate(nowMs)} | turn=${isFirstTurn ? "first" : "followup"}]`;
}

function summarizeToolResult(res: ToolResult): Record<string, unknown> {
  const body =
    res.message.kind === "text" || res.message.kind === "buttons" || res.message.kind === "list"
      ? res.message.body
      : "";
  return {
    ok: res.ok,
    status: res.status,
    ...(res.errorCode ? { errorCode: res.errorCode } : {}),
    summary: body.slice(0, MAX_TOOL_SUMMARY_CHARS),
  };
}

function extractVisibleText(content: GeminiContent | undefined): string {
  if (!content?.parts) return "";
  const joined = sanitizeWhatsAppText(
    content.parts
      .filter((p) => !p.thought && typeof p.text === "string" && p.text.trim())
      .map((p) => p.text!)
      .join("\n")
  );
  return clampCleanSentence(joined, MAX_REPLY_CHARS);
}

function sanitizeHistoryText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 480);
}

function buildFallbackMessage(user: WaBindingRecord): OutboundWhatsAppMessage {
  const body =
    user.role === "PM"
      ? "I couldn't reach the assistant right now. Here's the quick menu for national summaries and pending counts."
      : `I couldn't reach the assistant right now. Here's the quick menu for ${user.states.join(", ")}.`;
  return {
    kind: "buttons",
    header: "SAMADHAAN HHXR",
    body,
    buttons: [
      { id: "menu:home", title: "Open Menu" },
      { id: "menu:pending", title: "Pending Backlog" },
    ],
  };
}

/**
 * Zero-dependency Vertex AI Gemini 3 multimodal conversational agent adapter.
 * Uses `medical-migration-sa` OAuth (ADC) — zero external API keys required.
 */
export class VertexGeminiAgentAdapter {
  private config: VertexGeminiConfig;

  constructor(config: VertexGeminiConfig) {
    this.config = config;
  }

  async runTurn(params: {
    user: WaBindingRecord;
    userText: string;
    history: readonly WaConversationTurn[];
    allowedTools: readonly AgentToolDescriptor[];
    toolCtx: ToolContext;
    media?: MultimodalMediaInput;
    nowMs?: number;
  }): Promise<ConversationalTurnResult> {
    const now = params.nowMs ?? Date.now();
    const startMs = Date.now();
    const traceId = `tr_${crypto.randomBytes(6).toString("hex")}`;
    const classified = classifyTurnIntent(params.userText, params.media?.kind);
    const intent = classified.intent;
    const fetchFn = this.config.fetchFn ?? fetch;
    const getToken =
      this.config.getAccessToken ??
      (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/cloud-platform"]));
    const endpoint = buildVertexGeminiEndpoint(
      this.config.project,
      this.config.location,
      this.config.model
    );

    // Static role-filtered tools array keeps prefix byte-stable for implicit caching
    const toolsPayload =
      params.allowedTools.length > 0
        ? [{ functionDeclarations: toGeminiFunctionDeclarations(params.allowedTools) }]
        : undefined;

    // Pass 53/54/58B/59: LOW thinking budget on DATA_QUERY / EXPORT_REQUEST / DRAFT_MESSAGE / POLICY_OR_SOP_QUERY / WRITE_REQUEST / media
    const thinkingLevel =
      params.media ||
      intent === "DATA_QUERY" ||
      intent === "EXPORT_REQUEST" ||
      intent === "DRAFT_MESSAGE" ||
      intent === "POLICY_OR_SOP_QUERY" ||
      intent === "WRITE_REQUEST" ||
      isAnalyticalComparison(params.userText)
        ? "LOW"
        : "MINIMAL";

    const contents: GeminiContent[] = params.history
      .slice(-CONVERSATION_MAX_TURNS)
      .map((t) => ({
        role: t.role === "assistant" ? "model" : "user",
        parts: [{ text: t.content }],
      }));

    // Build current user turn parts (with optional inlineData voice/photo)
    const userParts: GeminiPart[] = [];
    const ctxHeader = buildContextHeader(params.user, now, params.history.length === 0);
    if (params.media?.kind === "audio") {
      userParts.push({
        text: `${ctxHeader}\nUnderstand this WhatsApp voice note (Hindi, Hinglish, Marathi, Mizo, Manipuri, or English). Reply naturally in the user's language and call appropriate tools (or stage_followup_update only if authorized to write and explicitly requested).`,
      });
      userParts.push({
        inlineData: {
          mimeType: params.media.mimeType,
          data: params.media.buffer.toString("base64"),
        },
      });
    } else if (params.media?.kind === "image") {
      const cap = params.media.caption ? `\nUser caption: ${params.media.caption}` : "";
      userParts.push({
        text: `${ctxHeader}\nRead this coded slip/form photo. Extract ONLY coded Case/Serial IDs, facility, referral/test/ATT status, and dates. NEVER repeat patient full names or sensitive PII. If this authorized user asked to log an update, call stage_followup_update.${cap}`,
      });
      userParts.push({
        inlineData: {
          mimeType: params.media.mimeType,
          data: params.media.buffer.toString("base64"),
        },
      });
    } else if (intent === "DRAFT_MESSAGE") {
      userParts.push({
        text: `${ctxHeader}\n${params.userText.trim()}\n[Instruction: First fetch the live state metrics via tools, then write ONLY a crisp, ready-to-forward outreach message addressed to the recipient using strictly verified counts and facility names from tool output. Plain text only, zero asterisks, zero fabricated numbers or codes.]`,
      });
    } else {
      userParts.push({
        text: `${ctxHeader}\n${params.userText.trim()}`,
      });
    }
    contents.push({ role: "user", parts: userParts });

    const toolCallsExecuted: string[] = [];
    const executedToolRecords: ExecutedToolRecord[] = [];
    const statesReferenced = new Set<string>(classified.activeStates);
    let lastContextStateCode: string | null = classified.activeStates[0] || null;
    let rounds = 0;
    let retriedZeroTool = false;
    let retriedDraftGrounding = false;

    try {
      const accessToken = await getToken();

      while (rounds < this.config.maxRounds) {
        rounds += 1;
        // Forced tool calling on Round 1 of DATA_QUERY / EXPORT_REQUEST / DRAFT_MESSAGE / POLICY_OR_SOP_QUERY
        const forceAny =
          Boolean(toolsPayload) &&
          (intent === "DATA_QUERY" ||
            intent === "EXPORT_REQUEST" ||
            intent === "DRAFT_MESSAGE" ||
            intent === "POLICY_OR_SOP_QUERY") &&
          executedToolRecords.length === 0 &&
          rounds < this.config.maxRounds;
        const toolMode = forceAny
          ? "ANY"
          : rounds === this.config.maxRounds
          ? "NONE"
          : "AUTO";

        const body: Record<string, unknown> = {
          systemInstruction: {
            parts: [{ text: STATIC_SYSTEM_INSTRUCTION }],
          },
          contents,
          generationConfig: {
            temperature: this.config.temperature,
            maxOutputTokens: this.config.maxOutputTokens,
            thinkingConfig: { thinkingLevel },
          },
        };
        if (toolsPayload) {
          body.tools = toolsPayload;
          body.toolConfig = { functionCallingConfig: { mode: toolMode } };
        }

        const res = await fetchFn(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.config.timeoutMs),
        });

        if (!res.ok) {
          // NEVER log user text, audio, images, or PII
          console.warn(
            `[whatsapp/vertex] HTTP ${res.status} model=${this.config.model} loc=${this.config.location}`
          );
          throw new Error(`Vertex Gemini HTTP ${res.status}`);
        }

        const json = (await res.json()) as GeminiGenerateContentResponse;
        const candidateContent = json.candidates?.[0]?.content;
        if (!candidateContent || !Array.isArray(candidateContent.parts)) {
          throw new Error("Empty Gemini candidate content");
        }

        const fnCalls = candidateContent.parts.filter(
          (p): p is GeminiPart & { functionCall: { id?: string; name: string; args?: Record<string, unknown> } } =>
            Boolean(p.functionCall && typeof p.functionCall.name === "string" && p.functionCall.name.trim())
        );

        // Final natural-language answer -> run hot-path post-generation grounding verifier
        if (fnCalls.length === 0) {
          const text = extractVisibleText(candidateContent);
          if (!text) {
            throw new Error("Empty Gemini visible text");
          }

          const check = verifyGroundedResponse({
            draftText: text,
            intent,
            toolCalls: toolCallsExecuted,
            toolResults: executedToolRecords,
            writeCommitted: false,
          });

          // If DATA_QUERY / DRAFT_MESSAGE answered without calling any tool, retry once with forced mode=ANY
          if (!check.passed && check.reason === "ZERO_TOOL_DATA_QUERY" && !retriedZeroTool && rounds < this.config.maxRounds) {
            retriedZeroTool = true;
            continue;
          }

          // Pass 58B: If DRAFT_MESSAGE fails numeric grounding, retry once with explicit feedback
          if (
            !check.passed &&
            intent === "DRAFT_MESSAGE" &&
            check.reason === "UNGROUNDED_NUMBER" &&
            executedToolRecords.length > 0 &&
            !retriedDraftGrounding &&
            rounds < this.config.maxRounds
          ) {
            retriedDraftGrounding = true;
            contents.push({ role: "model", parts: candidateContent.parts });
            contents.push({
              role: "user",
              parts: [
                {
                  text: `Verification rejected the number "${check.detail}" because it did not appear in the live tool output. Rewrite the outreach message using ONLY exact counts and facility names returned by the tool above. Keep it short, human, and ready to forward.`,
                },
              ],
            });
            continue;
          }

          if (!check.passed) {
            emitTurnTrace({
              traceId,
              waIdHashPrefix: params.user.waIdHash.slice(0, 8),
              role: params.user.role,
              intent,
              provider: "vertex-gemini",
              model: this.config.model,
              toolsCalled: toolCallsExecuted,
              toolRounds: rounds,
              verifierPassed: false,
              verifierReason: check.reason,
              fallbackUsed: true,
              latencyMs: Date.now() - startMs,
            });
            // Do NOT persist unverified/blocked prose to wa_conversations!
            if (executedToolRecords.length > 0) {
              return {
                status: 200,
                reply: {
                  kind: "text",
                  body: buildDeterministicToolSummary(executedToolRecords),
                },
                usedFallback: true,
                toolCallsExecuted,
                rounds,
                updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
              };
            }
            if (check.reason === "FAKE_AUTH_CHANGE") {
              return {
                status: 200,
                reply: {
                  kind: "buttons",
                  header: "Role Change Requires Re-Auth",
                  body: "I can't switch roles or confirm new access inside chat. To sign in under another role (PM, SPM, or M&E), please sign out first, then type START and verify with Email OTP.",
                  buttons: [{ id: "auth:logout", title: "Sign Out Now" }],
                },
                usedFallback: true,
                toolCallsExecuted,
                rounds,
                updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
              };
            }
            if (check.reason === "UNGROUNDED_METRIC_WITHOUT_TOOL") {
              return {
                status: 200,
                reply: {
                  kind: "text",
                  body: "Hey — I don't want to quote any numbers without checking the live sheet first. Tell me which state or metric you'd like me to pull and I'll grab it straight from P&OCS_HHXR_P2.",
                },
                usedFallback: true,
                toolCallsExecuted,
                rounds,
                updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
              };
            }
            return {
              status: 200,
              reply: buildFallbackMessage(params.user),
              usedFallback: true,
              toolCallsExecuted,
              rounds,
              updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
            };
          }

          const userHistoryLabel =
            params.media?.kind === "audio"
              ? "[Voice note processed]"
              : params.media?.kind === "image"
              ? "[Coded slip photo processed]"
              : sanitizeHistoryText(params.userText);

          const updatedTurns: WaConversationTurn[] = [
            ...params.history,
            {
              role: "user" as const,
              content: userHistoryLabel,
              timestamp: now,
              statesReferenced: [...statesReferenced],
            },
            {
              role: "assistant" as const,
              content: sanitizeHistoryText(text),
              timestamp: now,
              toolsCalled: [...toolCallsExecuted],
              statesReferenced: [...statesReferenced],
            },
          ].slice(-CONVERSATION_MAX_TURNS);

          if (params.toolCtx.store.saveConversation) {
            await params.toolCtx.store.saveConversation({
              waIdHash: params.user.waIdHash,
              memorySchemaVersion: 2,
              turns: updatedTurns,
              updatedAt: now,
              expiresAt: now + CONVERSATION_TTL_MS,
            });
          }

          emitTurnTrace({
            traceId,
            waIdHashPrefix: params.user.waIdHash.slice(0, 8),
            role: params.user.role,
            intent,
            provider: "vertex-gemini",
            model: this.config.model,
            toolsCalled: toolCallsExecuted,
            toolRounds: rounds,
            verifierPassed: true,
            fallbackUsed: false,
            latencyMs: Date.now() - startMs,
          });

          return {
            status: 200,
            reply: attachSmartFollowUpChips(
              params.user,
              text,
              toolCallsExecuted,
              lastContextStateCode
            ),
            toolCallsExecuted,
            rounds,
            updatedTurns,
          };
        }

        // Preserve EXACT raw model content object (thoughtSignature, thought, functionCall.id)
        contents.push({
          role: "model",
          parts: candidateContent.parts,
        });

        const responseParts: GeminiPart[] = [];
        for (const callPart of fnCalls) {
          const call = callPart.functionCall;
          const toolName = call.name.trim();
          toolCallsExecuted.push(toolName);
          const args =
            call.args && typeof call.args === "object" && !Array.isArray(call.args)
              ? call.args
              : {};
          if (typeof args.stateCode === "string" && args.stateCode.trim()) {
            const sc = args.stateCode.trim().toUpperCase();
            if (sc !== "ALL") {
              lastContextStateCode = sc;
              statesReferenced.add(sc);
            }
          }

          // Server-side RBAC & state-lock re-validation runs inside executeRegisteredTool
          const toolRes = await executeRegisteredTool(toolName, params.toolCtx, args);
          const summarized = summarizeToolResult(toolRes);
          executedToolRecords.push({
            name: toolName,
            ok: toolRes.ok,
            status: toolRes.status,
            summary: String(summarized.summary || ""),
          });

          if (!toolRes.ok && toolRes.status === 403 && toolName === "stage_followup_update") {
            await params.toolCtx.store.appendAuditLog({
              id: `aud_vtx_${now}_${toolCallsExecuted.length}`,
              waIdHash: params.user.waIdHash,
              email: params.user.email,
              role: params.user.role,
              action: "LLM_TOOL_DENIED",
              dryRun: params.toolCtx.writeMode !== "live",
              ok: false,
              errorCode: toolRes.errorCode || "FORBIDDEN",
              timestamp: now,
            });
          }

          // Deterministic Before -> After / Confirm & Send card handoff OR skip duplicate post-document LLM bubble
          if (
            (toolName === "stage_followup_update" ||
              toolName === "stage_batch_case_updates" ||
              toolName === "generate_excel_report" ||
              toolName === "generate_presentation_deck") &&
            (toolRes.skipLlmFollowup === true || (toolRes.ok && toolRes.message.kind === "buttons"))
          ) {
            const userHistoryLabel =
              params.media?.kind === "audio"
                ? "[Voice note update staged]"
                : params.media?.kind === "image"
                ? "[Coded slip update staged]"
                : sanitizeHistoryText(params.userText);

            const updatedTurns: WaConversationTurn[] = [
              ...params.history,
              { role: "user" as const, content: userHistoryLabel, timestamp: now },
              {
                role: "assistant" as const,
                content: "Staged update confirmation card for review.",
                timestamp: now,
              },
            ].slice(-CONVERSATION_MAX_TURNS);

            if (params.toolCtx.store.saveConversation) {
              await params.toolCtx.store.saveConversation({
                waIdHash: params.user.waIdHash,
                turns: updatedTurns,
                updatedAt: now,
                expiresAt: now + CONVERSATION_TTL_MS,
              });
            }

            return {
              status: 200,
              reply: toolRes.message,
              toolCallsExecuted,
              rounds,
              updatedTurns,
            };
          }

          responseParts.push({
            functionResponse: {
              ...(call.id ? { id: call.id } : {}),
              name: toolName,
              response: { result: summarized },
            },
          });
        }

        contents.push({
          role: "user",
          parts: responseParts,
        });
      }

      return {
        status: 200,
        reply: buildFallbackMessage(params.user),
        usedFallback: true,
        toolCallsExecuted,
        rounds,
        updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
      };
    } catch (err) {
      const code = err instanceof Error ? err.name : "VertexError";
      console.warn(`[whatsapp/vertex] Falling back cleanly (${code})`);
      return {
        status: 200,
        reply: buildFallbackMessage(params.user),
        usedFallback: true,
        toolCallsExecuted,
        rounds,
        updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
      };
    }
  }
}
