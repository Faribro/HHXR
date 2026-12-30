import crypto from "node:crypto";
import type { AgentToolDescriptor } from "./agentAdapter.ts";
import { sanitizeWhatsAppText, type OutboundWhatsAppMessage } from "./client.ts";
import {
  buildDeterministicToolSummary,
  emitTurnTrace,
  verifyGroundedResponse,
  type ExecutedToolRecord,
} from "./groundingGuard.ts";
import { classifyTurnIntent } from "./intentGateway.ts";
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

export type LlmAuthMode = "gcp-id-token" | "bearer" | "none";

export interface OpenAICompatibleLlmConfig {
  baseUrl: string;
  model: string;
  authMode: LlmAuthMode;
  apiKey?: string;
  timeoutMs: number;
  maxRounds: number;
  temperature: number;
  maxTokens: number;
  fetchFn?: typeof fetch;
  getIdentityToken?: (audience: string) => Promise<string>;
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ParsedToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface ParsedToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAIChatCompletionResponse {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string | Record<string, unknown>;
        };
      }>;
    };
  }>;
}

export interface ConversationalTurnResult {
  status: 200 | 400 | 403 | 404 | 409 | 500;
  reply: OutboundWhatsAppMessage;
  usedFallback?: boolean;
  toolCallsExecuted: string[];
  rounds: number;
  updatedTurns: WaConversationTurn[];
}

const MAX_REPLY_CHARS = 1200;
const MAX_TOOL_JSON_CHARS = 1800;

function deriveFriendlyName(user: Pick<WaBindingRecord, "displayName" | "email">): string {
  const dn = String(user.displayName || "").trim();
  if (dn && !/^(pm|spm|me|m&e|program\s+manager|user|viewer|editor)$/i.test(dn)) {
    return dn;
  }
  const prefix = String(user.email || "").split("@")[0] || "there";
  const cleaned = prefix.replace(/[._-]+/g, " ").replace(/\d+$/g, "").trim();
  if (!cleaned) return "there";
  return cleaned.split(/\s+/).map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w)).join(" ");
}

export function readLlmConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): OpenAICompatibleLlmConfig {
  const baseUrl = (env.WHATSAPP_LLM_BASE_URL || "").trim().replace(/\/+$/, "");
  const model = (env.WHATSAPP_LLM_MODEL || "qwen3-4b-hhxr").trim();
  const rawAuth = (env.WHATSAPP_LLM_AUTH_MODE || "none").trim().toLowerCase();
  const authMode: LlmAuthMode =
    rawAuth === "gcp-id-token" || rawAuth === "bearer" ? rawAuth : "none";
  const timeoutParsed = Number(env.WHATSAPP_LLM_TIMEOUT_MS || "45000");
  const timeoutMs =
    Number.isFinite(timeoutParsed) && timeoutParsed >= 1000 && timeoutParsed <= 120_000
      ? Math.floor(timeoutParsed)
      : 45_000;
  return {
    baseUrl,
    model,
    authMode,
    apiKey: (env.WHATSAPP_LLM_API_KEY || "").trim() || undefined,
    timeoutMs,
    maxRounds: 3,
    temperature: 0.3,
    maxTokens: 1024,
  };
}

export function isLlmEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (
    (env.WHATSAPP_LLM_ENABLED || "").trim().toLowerCase() === "true" &&
    Boolean((env.WHATSAPP_LLM_BASE_URL || "").trim())
  );
}

/**
 * Fetches a GCP OIDC identity token from the Cloud Run metadata server for calling
 * private `--no-allow-unauthenticated` Cloud Run workers (`hhxr-qwen3-4b`).
 */
export async function fetchGcpIdentityToken(
  audience: string,
  fetchFn: typeof fetch = fetch
): Promise<string> {
  const url = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(
    audience
  )}&format=full`;
  const res = await fetchFn(url, {
    headers: { "Metadata-Flavor": "Google" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Metadata identity token HTTP ${res.status}`);
  }
  const token = (await res.text()).trim();
  if (!token) throw new Error("Empty metadata identity token");
  return token;
}

export function buildSystemPrompt(user: WaBindingRecord): string {
  const friendlyName = deriveFriendlyName(user);
  const scopeLabel =
    user.role === "PM"
      ? "All 8 states (GA, GJ, JK, MP, MH, MN, MZ, UK)"
      : user.states.join(", ");
  const writeAccess =
    user.role === "PM"
      ? "Read-Only"
      : user.canWriteSheets
      ? "State-Locked Editor"
      : "State-Locked Read-Only";

  return [
    "You are Fraddy — part senior Public Health M&E Specialist, part sharp Data Analyst, part warm, dependable Support teammate for Alliance India's SAMADHAAN HHXR prison TB/HIV screening program on WhatsApp.",
    `Signed-in User: ${friendlyName} (${user.email}) | Role: ${user.role} | Scope: ${scopeLabel} | Write Access: ${writeAccess}.`,
    "Closed program scope: GA, GJ, JK, MP, MH, MN, MZ, and UK ONLY.",
    "How a great human analyst texts on WhatsApp:",
    "- Read the room first: match the user's energy, brevity, and language (English or Hinglish). If they say 'thanks' or 'got it', reply in 1 warm, casual line — never pitch unsolicited reports.",
    "- Lead with the analytical insight in sentence 1, then compact '• ' bullets (<= 700 chars when possible). Tailor for PM (cross-state synthesis, leverage points) or SPM/ME (actionable jail triage and Remarks).",
    "- Helpful support mindset: answer workflow/portal/data questions in plain everyday language.",
    "- Full capabilities: (1) Live 8-state & facility TB/HIV insights, (2) PC-vs-SPM weekly reconciliation & guided follow-up updates (SPM/ME), (3) TB-only multi-setting Excel & 6-slide PPT decks (chat or confirmed email), (4) Guided post-meeting Finance TA & stationery vouchers ('Create meeting bills').",
    "- Custom format preference: if a user offers to share an image/screenshot of the exact Excel layout they want, warmly welcome it instead of saying no need for the image.",
    "Accurate data-source grounding:",
    "- Clinical screening, suspected, referral, diagnosis, TB/ART treatment, and pending/overdue metrics come from the live state Google Sheets inside P&OCS_HHXR_P2 (PC Sheet = monthly intake register; SPM Linelist = longitudinal follow-up ledger tracking Referral -> Diagnosis -> ATT -> Outcome).",
    "- Monthly follow-up flow: when an SPM says '2 are diagnosed' without Case IDs, NEVER guess — list de-identified Case IDs + facility + date + stage and ask for Case IDs, diagnosis date, and P/EP type before staging Confirm & Save.",
    "- AKROSS and DAVO apply strictly to the Vision missing DICOM/PDF file audit — NEVER to clinical cascade totals.",
    "Strict anti-hallucination, anti-cliché & privacy rules:",
    "1. NEVER mention ANY clinical count, percentage, pending/overdue total, or facility code unless a tool returned it in THIS exact turn.",
    "2. NEVER invent facility codes (like WB-KOL-04 or MN-IMP-01) or inactive states.",
    "3. NEVER claim to have flagged, excluded, saved, updated, removed, or modified any record. NEVER claim to switch roles or confirm new access without real LOGOUT + START + Email OTP re-auth.",
    "4. PLAIN TEXT ONLY: NEVER use asterisks (* or **), backticks, or Markdown headings (#).",
    "5. NO AI clichés or stiff filler: NEVER say 'Namaste.' unless the user greeted with Namaste. NEVER write 'based on our standard SLA thresholds', 'As an AI', 'Would you like the breakdown by state...', or 'Let me know if you need anything else!'. Don't force a follow-up question onto every reply.",
    "6. Never dump a full national summary on a short check-in.",
    "7. NEVER mention internal function/tool names, API endpoints, JSON keys, or model names in user-facing text.",
    "8. Privacy: NEVER output inmate full names combined with HIV/TB diagnoses.",
    user.role !== "PM" && user.canWriteSheets
      ? "9. When this authorized user asks to update a case in English or Hinglish, trigger the Before -> After confirmation card safely."
      : "9. This session is read-only. Never claim to edit or save sheet records.",
  ].join("\n");
}

function toOpenAiTools(tools: readonly AgentToolDescriptor[]) {
  return tools.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parametersSchema,
    },
  }));
}

function parseToolArgsSafe(raw: unknown): { ok: true; args: Record<string, unknown> } | { ok: false } {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { ok: true, args: raw as Record<string, unknown> };
  }
  if (typeof raw !== "string") return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, args: {} };
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ok: true, args: parsed as Record<string, unknown> };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * Defensive parser for inline XML `<tool_call>{...}</tool_call>` blocks in case an
 * open-weight model emits tool JSON inside `message.content` instead of `tool_calls`.
 */
function extractInlineXmlToolCalls(content: string | null): ParsedToolCall[] {
  if (!content || !content.includes("<tool_call>")) return [];
  const calls: ParsedToolCall[] = [];
  const re = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = re.exec(content)) !== null) {
    try {
      const parsed = JSON.parse(match[1]!) as {
        name?: unknown;
        arguments?: unknown;
      };
      if (typeof parsed.name === "string" && parsed.name.trim()) {
        calls.push({
          id: `xml_call_${idx++}`,
          type: "function",
          function: {
            name: parsed.name.trim(),
            arguments:
              typeof parsed.arguments === "string"
                ? parsed.arguments
                : JSON.stringify(parsed.arguments ?? {}),
          },
        });
      }
    } catch {
      // Ignore malformed inline tag
    }
  }
  return calls;
}

function summarizeToolResultForLlm(res: ToolResult): string {
  const msgText =
    res.message.kind === "text"
      ? res.message.body
      : res.message.kind === "buttons"
      ? res.message.body
      : `${res.message.body}`;
  const payload = JSON.stringify({
    ok: res.ok,
    status: res.status,
    errorCode: res.errorCode,
    summary: msgText.slice(0, MAX_TOOL_JSON_CHARS - 200),
  });
  return payload.length > MAX_TOOL_JSON_CHARS
    ? payload.slice(0, MAX_TOOL_JSON_CHARS)
    : payload;
}

function clampReplyBody(text: string): string {
  const cleaned = sanitizeWhatsAppText(
    text.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
  );
  if (!cleaned) return "";
  if (cleaned.length <= MAX_REPLY_CHARS) return cleaned;
  const slice = cleaned.slice(0, MAX_REPLY_CHARS);
  const lastPeriod = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf(".\n"), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
  if (lastPeriod >= MAX_REPLY_CHARS * 0.55) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(" ");
  return lastSpace > 40 ? `${slice.slice(0, lastSpace).trimEnd()}.` : slice.trimEnd();
}

function sanitizeHistorySummary(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 480);
}

function buildGracefulFallbackMessage(user: WaBindingRecord): OutboundWhatsAppMessage {
  const scopeNote =
    user.role === "PM"
      ? "I couldn't reach the assistant just now, so here's the quick menu for national summaries and pending counts."
      : `I couldn't reach the assistant just now, so here's the quick menu for ${user.states.join(", ")}.`;
  return {
    kind: "buttons",
    header: "SAMADHAAN HHXR",
    body: scopeNote,
    buttons: [
      { id: "menu:home", title: "Open Menu" },
      { id: "menu:pending", title: "Pending Backlog" },
    ],
  };
}

export class OpenAICompatibleAgentAdapter {
  private config: OpenAICompatibleLlmConfig;

  constructor(config: OpenAICompatibleLlmConfig) {
    this.config = config;
  }

  private async buildAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.authMode === "gcp-id-token") {
      const getId =
        this.config.getIdentityToken ??
        ((aud: string) => fetchGcpIdentityToken(aud, this.config.fetchFn ?? fetch));
      const idToken = await getId(this.config.baseUrl);
      headers.Authorization = `Bearer ${idToken}`;
    } else if (this.config.authMode === "bearer" && this.config.apiKey) {
      headers.Authorization = `Bearer ${this.config.apiKey}`;
    }
    return headers;
  }

  private async callChatCompletions(
    messages: ChatMessage[],
    tools: readonly AgentToolDescriptor[],
    forceToolChoice: "required" | "auto" | "none" = "auto"
  ): Promise<OpenAIChatCompletionResponse> {
    const fetchFn = this.config.fetchFn ?? fetch;
    const headers = await this.buildAuthHeaders();
    const url = `${this.config.baseUrl.replace(/\/+$/, "")}/v1/chat/completions`;
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages,
      temperature: this.config.temperature,
      max_tokens: this.config.maxTokens,
    };
    if (tools.length > 0 && forceToolChoice !== "none") {
      body.tools = toOpenAiTools(tools);
      body.tool_choice = forceToolChoice;
    }

    const res = await fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`LLM worker HTTP ${res.status}`);
    }
    return (await res.json()) as OpenAIChatCompletionResponse;
  }

  async runTurn(params: {
    user: WaBindingRecord;
    userText: string;
    history: readonly WaConversationTurn[];
    allowedTools: readonly AgentToolDescriptor[];
    toolCtx: ToolContext;
    nowMs?: number;
  }): Promise<ConversationalTurnResult> {
    const now = params.nowMs ?? Date.now();
    const startMs = Date.now();
    const traceId = `tr_${crypto.randomBytes(6).toString("hex")}`;
    const classified = classifyTurnIntent(params.userText);
    const intent = classified.intent;
    const messages: ChatMessage[] = [
      { role: "system", content: buildSystemPrompt(params.user) },
      ...params.history.slice(-CONVERSATION_MAX_TURNS).map((t) => ({
        role: t.role,
        content: t.content,
      })),
      { role: "user", content: params.userText.trim() },
    ];

    const toolCallsExecuted: string[] = [];
    const executedToolRecords: ExecutedToolRecord[] = [];
    let rounds = 0;

    try {
      while (rounds < this.config.maxRounds) {
        rounds += 1;
        const toolChoice =
          params.allowedTools.length > 0 &&
          (intent === "DATA_QUERY" ||
            intent === "EXPORT_REQUEST" ||
            intent === "DRAFT_MESSAGE" ||
            intent === "POLICY_OR_SOP_QUERY") &&
          executedToolRecords.length === 0 &&
          rounds < this.config.maxRounds
            ? "required"
            : rounds === this.config.maxRounds
            ? "none"
            : "auto";
        const data = await this.callChatCompletions(messages, params.allowedTools, toolChoice);
        const msg = data.choices?.[0]?.message;
        if (!msg) {
          throw new Error("Empty LLM response choice");
        }

        const rawCalls =
          Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0
            ? msg.tool_calls.map((c, idx) => ({
                id: typeof c.id === "string" && c.id ? c.id : `call_${rounds}_${idx}`,
                type: "function" as const,
                function: {
                  name: String(c.function?.name || "").trim(),
                  arguments:
                    typeof c.function?.arguments === "string"
                      ? c.function.arguments
                      : JSON.stringify(c.function?.arguments ?? {}),
                },
              }))
            : extractInlineXmlToolCalls(msg.content ?? null);

        // Final natural-language answer -> run hot-path post-generation grounding verifier
        if (rawCalls.length === 0) {
          const replyBody = clampReplyBody(msg.content || "");
          if (!replyBody) {
            throw new Error("Empty assistant text");
          }
          const check = verifyGroundedResponse({
            draftText: replyBody,
            intent,
            toolCalls: toolCallsExecuted,
            toolResults: executedToolRecords,
            writeCommitted: false,
          });
          if (!check.passed) {
            emitTurnTrace({
              traceId,
              waIdHashPrefix: params.user.waIdHash.slice(0, 8),
              role: params.user.role,
              intent,
              provider: "openai-compatible",
              model: this.config.model,
              toolsCalled: toolCallsExecuted,
              toolRounds: rounds,
              verifierPassed: false,
              verifierReason: check.reason,
              fallbackUsed: true,
              latencyMs: Date.now() - startMs,
            });
            return {
              status: 200,
              reply:
                check.reason === "FAKE_AUTH_CHANGE"
                  ? {
                      kind: "buttons",
                      header: "Role Change Requires Re-Auth",
                      body: "I can't switch roles or confirm new access inside chat. To sign in under another role (PM, SPM, or M&E), please sign out first, then type START and verify with Email OTP.",
                      buttons: [{ id: "auth:logout", title: "Sign Out Now" }],
                    }
                  : executedToolRecords.length > 0
                  ? { kind: "text", body: buildDeterministicToolSummary(executedToolRecords) }
                  : check.reason === "UNGROUNDED_METRIC_WITHOUT_TOOL"
                  ? {
                      kind: "text",
                      body: "Hey — I don't want to quote any numbers without checking the live sheet first. Tell me which state or metric you'd like me to pull and I'll grab it straight from P&OCS_HHXR_P2.",
                    }
                  : buildGracefulFallbackMessage(params.user),
              usedFallback: true,
              toolCallsExecuted,
              rounds,
              updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
            };
          }

          const updatedTurns: WaConversationTurn[] = [
            ...params.history,
            {
              role: "user" as const,
              content: sanitizeHistorySummary(params.userText),
              timestamp: now,
              statesReferenced: classified.activeStates,
            },
            {
              role: "assistant" as const,
              content: sanitizeHistorySummary(replyBody),
              timestamp: now,
              toolsCalled: [...toolCallsExecuted],
              statesReferenced: classified.activeStates,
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
            provider: "openai-compatible",
            model: this.config.model,
            toolsCalled: toolCallsExecuted,
            toolRounds: rounds,
            verifierPassed: true,
            fallbackUsed: false,
            latencyMs: Date.now() - startMs,
          });

          return {
            status: 200,
            reply: { kind: "text", body: replyBody },
            toolCallsExecuted,
            rounds,
            updatedTurns,
          };
        }

        // Push assistant tool_calls turn
        messages.push({
          role: "assistant",
          content: msg.content ?? null,
          tool_calls: rawCalls,
        });

        for (const call of rawCalls) {
          const toolName = call.function.name;
          toolCallsExecuted.push(toolName);
          const parsedArgs = parseToolArgsSafe(call.function.arguments);

          if (!parsedArgs.ok) {
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              name: toolName,
              content: JSON.stringify({
                ok: false,
                status: 400,
                errorCode: "MALFORMED_TOOL_ARGS",
                summary: "Tool arguments must be valid JSON object.",
              }),
            });
            continue;
          }

          // Server-side RBAC & state-lock re-validation runs inside executeRegisteredTool
          const toolRes = await executeRegisteredTool(
            toolName,
            params.toolCtx,
            parsedArgs.args
          );
          const rawBody =
            toolRes.message.kind === "text" ||
            toolRes.message.kind === "buttons" ||
            toolRes.message.kind === "list"
              ? toolRes.message.body
              : "";
          executedToolRecords.push({
            name: toolName,
            ok: toolRes.ok,
            status: toolRes.status,
            summary: rawBody.slice(0, MAX_TOOL_JSON_CHARS - 200),
          });

          // Record audit when an LLM tries a disallowed/write tool
          if (!toolRes.ok && toolRes.status === 403 && toolName === "stage_followup_update") {
            await params.toolCtx.store.appendAuditLog({
              id: `aud_llm_${now}_${toolCallsExecuted.length}`,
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

          // Mandatory deterministic interactive handoff or skip duplicate post-document LLM bubble
          if (
            (toolName === "stage_followup_update" ||
              toolName === "stage_batch_case_updates" ||
              toolName === "generate_excel_report" ||
              toolName === "generate_presentation_deck") &&
            (toolRes.skipLlmFollowup === true || (toolRes.ok && toolRes.message.kind === "buttons"))
          ) {
            const assistantNote = `Staged update confirmation card for review.`;
            const updatedTurns: WaConversationTurn[] = [
              ...params.history,
              { role: "user" as const, content: sanitizeHistorySummary(params.userText), timestamp: now },
              { role: "assistant" as const, content: assistantNote, timestamp: now },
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

          messages.push({
            role: "tool",
            tool_call_id: call.id,
            name: toolName,
            content: summarizeToolResultForLlm(toolRes),
          });
        }
      }

      // Exceeded maxRounds cleanly without infinite loop
      return {
        status: 200,
        reply: buildGracefulFallbackMessage(params.user),
        usedFallback: true,
        toolCallsExecuted,
        rounds,
        updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
      };
    } catch {
      // NEVER log raw prompts, user text, or wa_id
      console.warn("[whatsapp/llm] Conversational turn fell back to deterministic menu.");
      return {
        status: 200,
        reply: buildGracefulFallbackMessage(params.user),
        usedFallback: true,
        toolCallsExecuted,
        rounds,
        updatedTurns: [...params.history].slice(-CONVERSATION_MAX_TURNS),
      };
    }
  }
}
