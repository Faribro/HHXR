import { NextRequest, NextResponse } from "next/server";
import {
  buildBeamReplyText,
  createBoundedDedupeSet,
  extractInboundTextMessages,
  verifyMetaSignature,
  verifyMetaWebhookChallenge,
} from "@/lib/whatsapp/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SEC_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

const g = globalThis as typeof globalThis & {
  __HHXR_WA_DEDUPE__?: ReturnType<typeof createBoundedDedupeSet>;
};

function getDedupeSet() {
  if (!g.__HHXR_WA_DEDUPE__) {
    g.__HHXR_WA_DEDUPE__ = createBoundedDedupeSet(500);
  }
  return g.__HHXR_WA_DEDUPE__;
}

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

  const messages = extractInboundTextMessages(payload);
  if (messages.length === 0) {
    return NextResponse.json(
      { ok: true, processed: 0 },
      { status: 200, headers: SEC_HEADERS }
    );
  }

  const dedupe = getDedupeSet();
  const apiVersion = (process.env.META_GRAPH_API_VERSION || "v27.0").trim();
  const phoneNumberId = (process.env.META_PHONE_NUMBER_ID || "").trim();
  const accessToken = (process.env.META_WHATSAPP_TOKEN || "").trim();

  let processed = 0;
  let replyFailed = false;

  for (const msg of messages) {
    if (dedupe.hasAndAdd(msg.messageId)) continue;
    processed += 1;

    if (!phoneNumberId || !accessToken) {
      replyFailed = true;
      console.warn("[whatsapp/webhook] Outbound reply skipped: credentials unconfigured.");
      continue;
    }

    const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
    const replyBody = buildBeamReplyText(msg.text);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: msg.from,
          type: "text",
          text: {
            preview_url: false,
            body: replyBody,
          },
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (!res.ok) {
        replyFailed = true;
        // Log ONLY HTTP status and Meta error code/type (NEVER phone numbers, bodies, or tokens)
        let metaCode = "";
        let metaType = "";
        try {
          const errJson = (await res.json()) as {
            error?: { code?: unknown; type?: unknown };
          };
          metaCode = errJson?.error?.code !== undefined ? String(errJson.error.code) : "";
          metaType = typeof errJson?.error?.type === "string" ? errJson.error.type : "";
        } catch {
          // ignore non-JSON error body
        }
        console.warn(
          `[whatsapp/webhook] Graph API reply failed: HTTP ${res.status} code=${metaCode} type=${metaType}`
        );
      }
    } catch (err) {
      replyFailed = true;
      const errName = err instanceof Error ? err.name : "FetchError";
      console.warn(`[whatsapp/webhook] Graph API reply error: ${errName}`);
    }
  }

  return NextResponse.json(
    replyFailed ? { ok: true, processed, replyFailed: true } : { ok: true, processed },
    { status: 200, headers: SEC_HEADERS }
  );
}
