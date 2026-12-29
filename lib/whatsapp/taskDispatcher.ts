import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { InboundWhatsAppEvent } from "./webhook.ts";

export type QueueableInboundEvent = Extract<
  InboundWhatsAppEvent,
  { kind: "text" | "audio" | "image" }
>;

export interface AgentTurnTaskPayload {
  event: QueueableInboundEvent;
}

export interface CloudTasksConfig {
  projectId: string;
  location: string;
  queueName: string;
  targetBaseUrl: string;
  taskSecret: string;
  fetchFn?: typeof fetch;
  getAccessToken?: () => Promise<string>;
}

const DETERMINISTIC_COMMANDS = new Set([
  "ping",
  "logout",
  "unlink",
  "menu",
  "help",
  "start",
  "hi",
  "hello",
  "reset",
  "new chat",
  "summary",
  "kpi",
  "national",
  "states",
  "pending",
  "backlog",
  "missing",
  "vision",
  "files",
]);

/**
 * Classifies whether an inbound event should stay on the `<500ms` deterministic inline path
 * (zero LLM calls, zero Cloud Tasks queue hops).
 */
export function isDeterministicEvent(event: InboundWhatsAppEvent): boolean {
  if (event.kind !== "text") return true;
  const lower = event.text.trim().toLowerCase();
  if (!lower) return true;
  if (DETERMINISTIC_COMMANDS.has(lower)) return true;
  if (
    lower.startsWith("state ") ||
    lower.startsWith("case ") ||
    lower.startsWith("update ")
  ) {
    return true;
  }
  // 6-digit OTP or bare email stays on fast inline onboarding path
  if (/^\d{6}$/.test(lower) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Timing-safe verification for internal `/api/whatsapp/agent-turn` calls.
 * Accepts either `X-HHXR-Task-Secret: <secret>` or `Authorization: Bearer <secret>`.
 */
export function isAuthorizedTaskRequest(
  headers: { taskSecretHeader: string | null; authHeader: string | null },
  expectedSecret: string | undefined
): boolean {
  const secret = (expectedSecret ?? "").trim();
  if (!secret) return false;

  const candidate = (headers.taskSecretHeader ?? "").trim()
    ? (headers.taskSecretHeader ?? "").trim()
    : (headers.authHeader ?? "").trim().startsWith("Bearer ")
    ? (headers.authHeader ?? "").trim().slice("Bearer ".length).trim()
    : "";

  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function readCloudTasksConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): CloudTasksConfig {
  return {
    projectId: (env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || "medical-migration").trim(),
    location: (env.WHATSAPP_TASKS_LOCATION || "asia-south1").trim(),
    queueName: (env.WHATSAPP_TASKS_QUEUE || "hhxr-wa-agent-turns").trim(),
    targetBaseUrl: (env.APP_BASE_URL || env.NEXTAUTH_URL || "").trim().replace(/\/+$/, ""),
    taskSecret: (
      env.WHATSAPP_TASK_SECRET ||
      env.WHATSAPP_REMINDER_CRON_SECRET ||
      ""
    ).trim(),
  };
}

/**
 * Zero-dependency Google Cloud Tasks REST v2 HTTP enqueue helper.
 * Keeps Meta webhook acks under ~300ms while the private worker runs up to 45s.
 */
export async function enqueueAgentTurnTask(
  payload: AgentTurnTaskPayload,
  cfg?: Partial<CloudTasksConfig>
): Promise<{ ok: true; taskName?: string } | { ok: false; status: number; error: string }> {
  const resolved: CloudTasksConfig = {
    ...readCloudTasksConfigFromEnv(),
    ...cfg,
  };
  if (!resolved.targetBaseUrl || !resolved.taskSecret) {
    return { ok: false, status: 0, error: "CLOUD_TASKS_UNCONFIGURED" };
  }

  const fetchFn = resolved.fetchFn ?? fetch;
  const getToken =
    resolved.getAccessToken ??
    (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/cloud-platform"]));

  try {
    const token = await getToken();
    const queueUrl = `https://cloudtasks.googleapis.com/v2/projects/${encodeURIComponent(
      resolved.projectId
    )}/locations/${encodeURIComponent(resolved.location)}/queues/${encodeURIComponent(
      resolved.queueName
    )}/tasks`;

    const targetUrl = `${resolved.targetBaseUrl}/api/whatsapp/agent-turn`;
    const bodyBase64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");

    const res = await fetchFn(queueUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        task: {
          httpRequest: {
            httpMethod: "POST",
            url: targetUrl,
            headers: {
              "Content-Type": "application/json",
              "X-HHXR-Task-Secret": resolved.taskSecret,
            },
            body: bodyBase64,
          },
          dispatchDeadline: "120s",
        },
      }),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return { ok: false, status: res.status, error: `CLOUD_TASKS_HTTP_${res.status}` };
    }
    const json = (await res.json().catch(() => ({}))) as { name?: string };
    return { ok: true, taskName: json.name };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.name : "CLOUD_TASKS_ERROR",
    };
  }
}
