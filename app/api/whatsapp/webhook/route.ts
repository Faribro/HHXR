import { NextRequest, NextResponse } from "next/server";
import { dispatchOutboundWhatsApp, markMessageRead } from "@/lib/whatsapp/client";
import { handleInboundWhatsAppEvent } from "@/lib/whatsapp/router";
import { getProductionRouterDeps } from "@/lib/whatsapp/runtimeDeps";
import {
  extractInboundEvents,
  verifyMetaSignature,
  verifyMetaWebhookChallenge,
} from "@/lib/whatsapp/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SEC_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

/**
 * Meta WhatsApp Cloud API webhook verification handshake.
 */
export async function GET(req: NextRequest) {
  const result = verifyMetaWebhookChallenge(
    req.nextUrl.searchParams,
    process.env.META_WEBHOOK_VERIFY_TOKEN
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: "Verification failed" },
      { status: 403, headers: SEC_HEADERS }
    );
  }
  return new Response(result.challenge, {
    status: 200,
    headers: {
      ...SEC_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

/**
 * Meta WhatsApp Cloud API signed inbound event receiver.
 * Strictly validates `X-Hub-Signature-256` against unmodified wire bytes before JSON parsing.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");

  if (!verifyMetaSignature(rawBody, signature, process.env.META_APP_SECRET)) {
    return NextResponse.json(
      { error: "Invalid signature" },
      { status: 403, headers: SEC_HEADERS }
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: SEC_HEADERS }
    );
  }

  const events = extractInboundEvents(payload);
  if (events.length === 0) {
    return NextResponse.json(
      { ok: true, processed: 0 },
      { status: 200, headers: SEC_HEADERS }
    );
  }

  const deps = getProductionRouterDeps();
  let processed = 0;
  let queued = 0;
  let replyFailed = false;

  for (const ev of events) {
    const outcome = await handleInboundWhatsAppEvent(ev, deps);
    if (outcome.skipped && outcome.reason === "duplicate") continue;
    processed += 1;

    if (outcome.queued) {
      queued += 1;
      // Typing indicator is already dispatched by router.onTypingNeeded(ev.messageId)
      continue;
    }

    if (outcome.reply) {
      const sendRes = await dispatchOutboundWhatsApp(ev.from, outcome.reply);
      if (!sendRes.ok) {
        replyFailed = true;
      } else {
        void markMessageRead(ev.messageId);
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      processed,
      ...(queued > 0 ? { queued: true, queuedCount: queued } : {}),
      ...(replyFailed ? { replyFailed: true } : {}),
    },
    { status: 200, headers: SEC_HEADERS }
  );
}
