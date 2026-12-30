import { NextRequest, NextResponse } from "next/server";
import {
  dispatchOutboundWhatsApp,
  downloadWhatsAppMedia,
  MAX_AUDIO_BYTES,
  MAX_IMAGE_BYTES,
} from "@/lib/whatsapp/client";
import {
  DEAD_LETTER_MAX_RETRY,
  parseCloudTasksHeaders,
  recordDeadLetter,
} from "@/lib/whatsapp/deadLetter";
import { executeConversationalTurnForBoundUser } from "@/lib/whatsapp/router";
import { getProductionRouterDeps } from "@/lib/whatsapp/runtimeDeps";
import {
  isAuthorizedTaskRequest,
  type QueueableInboundEvent,
} from "@/lib/whatsapp/taskDispatcher";
import type { MultimodalMediaInput } from "@/lib/whatsapp/vertexGeminiAdapter";
import { hashWaId } from "@/lib/whatsapp/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SEC_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

const DEAD_LETTER_FALLBACK_TEXT =
  "Sorry, I hit a brief delay processing that request. Please send it again or type menu for quick options.";

/**
 * Private Cloud Tasks target executing multi-turn conversational + multimodal LLM turns
 * asynchronously after the Meta webhook returns `200` within ~300ms.
 * - Permanent payload errors return `200` (no pointless retry).
 * - Transient failures return `500` on early retries so Cloud Tasks retries cleanly.
 * - On final retry (`retryCount >= 2` for `maxAttempts=3`), writes a zero-PII dead-letter
 *   doc to `wa_dead_letters`, emits `hhxr_wa_dead_letter`, sends a polite fallback reply,
 *   and closes the task with `200 { ok: false, deadLettered: true }`.
 */
export async function POST(req: NextRequest) {
  const expectedSecret =
    process.env.WHATSAPP_TASK_SECRET || process.env.WHATSAPP_REMINDER_CRON_SECRET;

  if (
    !isAuthorizedTaskRequest(
      {
        taskSecretHeader: req.headers.get("x-hhxr-task-secret"),
        authHeader: req.headers.get("authorization"),
      },
      expectedSecret
    )
  ) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: SEC_HEADERS }
    );
  }

  const taskMeta = parseCloudTasksHeaders(req.headers);

  let body: { event?: QueueableInboundEvent };
  try {
    body = (await req.json()) as { event?: QueueableInboundEvent };
  } catch {
    return NextResponse.json(
      { ok: false, permanentError: "INVALID_JSON" },
      { status: 200, headers: SEC_HEADERS }
    );
  }

  const ev = body?.event;
  const isValidText =
    ev?.kind === "text" &&
    typeof ev.from === "string" &&
    Boolean(ev.from.trim()) &&
    typeof ev.text === "string" &&
    Boolean(ev.text.trim());
  const isValidMedia =
    (ev?.kind === "audio" || ev?.kind === "image") &&
    typeof ev.from === "string" &&
    Boolean(ev.from.trim()) &&
    typeof ev.mediaId === "string" &&
    Boolean(ev.mediaId.trim());

  if (!ev || (!isValidText && !isValidMedia)) {
    return NextResponse.json(
      { ok: false, permanentError: "INVALID_EVENT" },
      { status: 200, headers: SEC_HEADERS }
    );
  }

  let media: MultimodalMediaInput | undefined;
  if (ev.kind === "audio" || ev.kind === "image") {
    const maxBytes = ev.kind === "audio" ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
    const dl = await downloadWhatsAppMedia(ev.mediaId, undefined, maxBytes);
    if (!dl.ok) {
      await dispatchOutboundWhatsApp(ev.from, {
        kind: "text",
        body:
          dl.reason === "MEDIA_TOO_LARGE"
            ? ev.kind === "audio"
              ? "That voice note is too large (max 6 MB). Please send a shorter clip or type your question."
              : "That image is too large (max 4 MB). Please send a smaller photo or type the coded Case ID."
            : "I couldn't download that media file right now. Please try again or type your message.",
      });
      return NextResponse.json({ ok: true, mediaError: dl.reason }, { status: 200, headers: SEC_HEADERS });
    }
    media = {
      kind: ev.kind,
      mimeType: dl.mimeType,
      buffer: dl.buffer,
      ...(ev.kind === "image" && ev.caption ? { caption: ev.caption } : {}),
    };
  }

  try {
    const deps = getProductionRouterDeps();
    const outcome = await executeConversationalTurnForBoundUser(ev, deps, media);
    if (outcome.reply) {
      await dispatchOutboundWhatsApp(ev.from, outcome.reply);
    }
    return NextResponse.json({ ok: true }, { status: 200, headers: SEC_HEADERS });
  } catch (err) {
    const errorCode = err instanceof Error ? err.name : "TRANSIENT_ERROR";
    if (taskMeta.retryCount >= DEAD_LETTER_MAX_RETRY) {
      const pepper =
        (process.env.AUTH_OTP_PEPPER || "").trim() ||
        (process.env.NEXTAUTH_SECRET || "").trim() ||
        "dev-only-hhxr-wa-pepper";
      let waIdHashPrefix = "unknown";
      try {
        waIdHashPrefix = hashWaId(ev.from, pepper).slice(0, 8);
      } catch {
        // ignore invalid phone format
      }

      await recordDeadLetter({
        taskName: taskMeta.taskName,
        waIdHashPrefix,
        eventKind: ev.kind,
        retryCount: taskMeta.retryCount,
        errorCode,
        httpStatus: 500,
        createdAt: Date.now(),
      });
      await dispatchOutboundWhatsApp(ev.from, {
        kind: "text",
        body: DEAD_LETTER_FALLBACK_TEXT,
      }).catch(() => undefined);

      return NextResponse.json(
        { ok: false, deadLettered: true },
        { status: 200, headers: SEC_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: false, retryable: true, errorCode },
      { status: 500, headers: SEC_HEADERS }
    );
  } finally {
    // Drop media buffer reference immediately after turn completes
    media = undefined;
  }
}
