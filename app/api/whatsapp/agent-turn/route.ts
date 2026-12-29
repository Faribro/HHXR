import { NextRequest, NextResponse } from "next/server";
import {
  dispatchOutboundWhatsApp,
  downloadWhatsAppMedia,
  MAX_AUDIO_BYTES,
  MAX_IMAGE_BYTES,
} from "@/lib/whatsapp/client";
import { executeConversationalTurnForBoundUser } from "@/lib/whatsapp/router";
import { getProductionRouterDeps } from "@/lib/whatsapp/runtimeDeps";
import {
  isAuthorizedTaskRequest,
  type QueueableInboundEvent,
} from "@/lib/whatsapp/taskDispatcher";
import type { MultimodalMediaInput } from "@/lib/whatsapp/vertexGeminiAdapter";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SEC_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

/**
 * Private Cloud Tasks target executing multi-turn conversational + multimodal LLM turns
 * asynchronously after the Meta webhook returns `200` within ~300ms.
 * Strictly guarded by timing-safe `X-HHXR-Task-Secret` / Bearer token.
 * Media bytes are processed strictly in memory and discarded immediately after the turn.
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

  let body: { event?: QueueableInboundEvent };
  try {
    body = (await req.json()) as { event?: QueueableInboundEvent };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: SEC_HEADERS }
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
      { error: "Invalid agent-turn event" },
      { status: 400, headers: SEC_HEADERS }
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
  } finally {
    // Drop media buffer reference immediately after turn completes
    media = undefined;
  }

  return NextResponse.json({ ok: true }, { status: 200, headers: SEC_HEADERS });
}
