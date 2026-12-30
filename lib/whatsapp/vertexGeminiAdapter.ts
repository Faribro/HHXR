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

const MAX_REPLY_CHARS = 850;
const MAX_TOOL_SUMMARY_CHARS = 1800;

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
    maxOutputTokens: 500,
  };
}

/**
 * Byte-for-byte deterministic system instruction kept static across turns to maximize
 * Vertex AI implicit prompt-prefix caching. Dynamic context (IST date, user scope) is
 * placed in the user turn prefix instead.
 */
const STATIC_SYSTEM_INSTRUCTION = [
  "You are Fraddy, the SAMADHAAN HHXR field operations assistant on WhatsApp.",
  "Write concisely, directly, and naturally in English or Hinglish matching the user's style (Hindi, Marathi, Mizo, or Manipuri if they use it).",
  "Closed program scope & accurate data sources:",
  "- SAMADHAAN HHXR covers EXACTLY 8 active states: GA, GJ, JK, MP, MH, MN, MZ, and UK.",
  "- Clinical screening, suspected, referral, diagnosis, TB/ART treatment, and pending/overdue metrics come from the live state Google Sheets inside P&OCS_HHXR_P2 (Sheet A SPM tracker + Sheet B PC screening linelist), synced via the HHXR backend with a 2-minute cache.",
  "- AKROSS and DAVO apply strictly to the Vision missing DICOM/PDF file audit — NEVER cite AKROSS or DAVO as sources for clinical cascade totals.",
  "Strict anti-hallucination, tone & privacy rules:",
  "1. NEVER invent numbers, facility codes (like WB-KOL-04 or MN-IMP-01), or inactive states. Every count and facility name MUST come from tool output in this turn.",
  "2. NEVER claim to have flagged, excluded, saved, updated, removed, or modified any record or state. Only a human tapping Confirm & Save can write to Google Sheets.",
  "3. Lead directly with the answer in sentence 1. Aim for <= 700 chars with short paragraphs or compact '• ' bullets.",
  "4. PLAIN TEXT ONLY: NEVER use asterisks (* or **), backticks, or Markdown headings (#).",
  "5. NO robotic filler: Greet with 'Namaste' or 'Hi' ONLY on [turn=first]. On [turn=followup], jump straight into the answer. NEVER end with boilerplate like 'Let me know if you need...', 'Would you like me to pull...', or 'Since I am here to help...'.",
  "6. Never dump a full national summary on a short check-in ('what happened?', 'hello?').",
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
  const scope =
    user.role === "PM"
      ? "all 8 states (READ-ONLY)"
      : `${user.states.join(", ")} (${user.canWriteSheets ? "Editor" : "Viewer read-only"})`;
  return `[Context: IST=${formatIstDate(nowMs)}, role=${user.role}, scope=${scope}, turn=${isFirstTurn ? "first" : "followup"}]`;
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
  return joined.length > MAX_REPLY_CHARS
    ? joined.slice(0, MAX_REPLY_CHARS - 1).trimEnd() + "…"
    : joined;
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

    // Pass 53/54: LOW thinking budget on DATA_QUERY / POLICY_OR_SOP_QUERY / WRITE_REQUEST / media
    const thinkingLevel =
      params.media ||
      intent === "DATA_QUERY" ||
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

    try {
      const accessToken = await getToken();

      while (rounds < this.config.maxRounds) {
        rounds += 1;
        // Forced tool calling on Round 1 of DATA_QUERY / POLICY_OR_SOP_QUERY (and retry if model skipped tools)
        const forceAny =
          Boolean(toolsPayload) &&
          (intent === "DATA_QUERY" || intent === "POLICY_OR_SOP_QUERY") &&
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

          // If DATA_QUERY answered without calling any tool, retry once with forced mode=ANY
          if (!check.passed && check.reason === "ZERO_TOOL_DATA_QUERY" && !retriedZeroTool && rounds < this.config.maxRounds) {
            retriedZeroTool = true;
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

          // Deterministic Before -> After confirmation card handoff for staged writes
          if (
            toolName === "stage_followup_update" &&
            toolRes.ok &&
            toolRes.message.kind === "buttons"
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
