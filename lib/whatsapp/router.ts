import {
  DeterministicFallbackAdapter,
  type NaturalLanguageAgentAdapter,
} from "./agentAdapter.ts";
import type { OutboundWhatsAppMessage } from "./client.ts";
import {
  buildWelcomeMenuForRole,
  handleLogout,
  handleUnboundOnboarding,
  refreshBindingIfStale,
  type ResolvedAclIdentity,
} from "./onboarding.ts";
import type { WaRole, WhatsAppStore } from "./store.ts";
import {
  executeRegisteredTool,
  getAllowedToolsForRole,
  type WhatsAppDataProvider,
} from "./tools/registry.ts";
import {
  buildBeamReplyText,
  hashWaId,
  type InboundWhatsAppEvent,
} from "./webhook.ts";

export const MSG_RATE_MAX = 20;
export const MSG_RATE_WINDOW_MS = 60 * 1000; // 20 msgs / min

export interface RouterDeps {
  store: WhatsAppStore;
  data: WhatsAppDataProvider;
  pepper: string;
  writeMode: "dry-run" | "live";
  resolveIdentityByEmail: (email: string) => Promise<ResolvedAclIdentity | null>;
  sendOtpEmail: (params: {
    email: string;
    otp: string;
    role: WaRole;
    stateLabel: string;
  }) => Promise<boolean>;
  agentAdapter?: NaturalLanguageAgentAdapter;
  nowMs?: () => number;
  generateOtp?: () => string;
}

export interface RouterOutcome {
  skipped?: boolean;
  reason?: "duplicate" | "rate_limited";
  reply?: OutboundWhatsAppMessage;
  status: 200 | 400 | 403 | 404 | 409 | 429;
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
    const textInput = event.kind === "text" ? event.text : event.actionTitle || "";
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
    nowMs: deps.nowMs,
  };

  // 6. Interactive button / list reply dispatcher
  if (event.kind === "interactive") {
    const id = event.actionId.trim();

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

  // 7. Deterministic text commands
  if (event.kind !== "text") {
    return { status: 200, reply: buildWelcomeMenuForRole(user) };
  }
  const rawText = event.text.trim();
  const lower = rawText.toLowerCase();

  if (lower === "logout" || lower === "unlink") {
    const reply = await handleLogout(user, deps.store, now);
    return { status: 200, reply };
  }
  if (lower === "menu" || lower === "help" || lower === "start" || lower === "hi" || lower === "hello") {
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
  if (lower.startsWith("update ")) {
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

  // 8. Pluggable Phase-2 LLM Seam (`Qwen3LlamaServerAdapter`)
  const adapter = deps.agentAdapter ?? new DeterministicFallbackAdapter();
  const allowedTools = getAllowedToolsForRole(user.role);
  const aiRes = await adapter.interpretNaturalLanguage(user, rawText, allowedTools);
  if (aiRes.kind === "tool_call") {
    const r = await executeRegisteredTool(aiRes.toolName, toolCtx, aiRes.args);
    return { status: r.status, reply: r.message };
  }
  return { status: 200, reply: aiRes.message };
}
