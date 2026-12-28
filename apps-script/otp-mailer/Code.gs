/**
 * HHXR SAMADHAAN — Body-Signed OTP Mailer Web App (Google Apps Script V8)
 *
 * SECURITY:
 * - Google Apps Script doPost(e) strips HTTP Authorization/X-Signature headers.
 *   All auth travels strictly inside the JSON body envelope.
 * - Verifies HMAC-SHA256 signature in constant time against Script Property
 *   `HHXR_HMAC_SECRET`.
 * - Enforces ±120s clock skew and CacheService nonce replay deduplication (300s).
 * - Checks MailApp.getRemainingDailyQuota() pre-send and returns QUOTA_EXHAUSTED
 *   when remaining quota <= 5 so Next.js fails over cleanly.
 * - NEVER logs plaintext OTP values.
 */

var MAX_CLOCK_SKEW_MS = 120000;
var NONCE_TTL_SECONDS = 300;
var MIN_QUOTA_RESERVE = 5;

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function bytesToHex_(bytes) {
  var out = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    var h = b.toString(16);
    out.push(h.length === 1 ? "0" + h : h);
  }
  return out.join("");
}

function safeEqualHex_(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  var ca = a.trim().toLowerCase();
  var cb = b.trim().toLowerCase();
  if (ca.length === 0 || ca.length !== cb.length) return false;
  var diff = 0;
  for (var i = 0; i < ca.length; i++) {
    diff |= ca.charCodeAt(i) ^ cb.charCodeAt(i);
  }
  return diff === 0;
}

function doPost(e) {
  var reqId = "unknown";
  var slotId =
    PropertiesService.getScriptProperties().getProperty("HHXR_SENDER_SLOT_ID") ||
    "mailer-primary";

  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : "";
    if (!rawBody) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "INVALID_SIGNATURE",
        retryable: false,
        message: "Empty request body.",
      });
    }

    var body = JSON.parse(rawBody);
    reqId = String(body.requestId || "unknown");
    var version = String(body.version || "");
    var timestampMs = Number(body.timestampMs);
    var nonce = String(body.nonce || "");
    var signature = String(body.signature || "");
    var payload = body.payload || {};

    var secret =
      PropertiesService.getScriptProperties().getProperty("HHXR_HMAC_SECRET") || "";
    if (!secret) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "MAIL_SEND_FAILED",
        retryable: true,
        message: "Mailer secret not configured.",
      });
    }

    if (
      version !== "1" ||
      !isFinite(timestampMs) ||
      !nonce ||
      !signature ||
      !payload.toEmail ||
      !payload.otp
    ) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "INVALID_SIGNATURE",
        retryable: false,
        message: "Malformed envelope.",
      });
    }

    // 1. Clock skew check (±120s)
    var nowMs = Date.now();
    if (Math.abs(nowMs - timestampMs) > MAX_CLOCK_SKEW_MS) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "CLOCK_SKEW",
        retryable: false,
        message: "Timestamp outside permitted skew window.",
      });
    }

    // 2. Canonical payload JSON & HMAC verification
    var canonicalPayloadJson = JSON.stringify({
      toEmail: String(payload.toEmail),
      otp: String(payload.otp),
      designation: String(payload.designation || ""),
      stateLabel: String(payload.stateLabel || ""),
      expiresMinutes: Number(payload.expiresMinutes || 5),
    });

    var signingInput =
      version + "." + reqId + "." + timestampMs + "." + nonce + "." + canonicalPayloadJson;
    var digestBytes = Utilities.computeHmacSha256Signature(
      signingInput,
      secret,
      Utilities.Charset.UTF_8
    );
    var expectedSig = bytesToHex_(digestBytes);

    if (!safeEqualHex_(signature, expectedSig)) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "INVALID_SIGNATURE",
        retryable: false,
        message: "Signature verification failed.",
      });
    }

    // 3. Nonce replay deduplication (300s)
    var cache = CacheService.getScriptCache();
    var nonceKey = "hhxr_nonce_" + nonce;
    if (cache.get(nonceKey)) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "REPLAY_DETECTED",
        retryable: false,
        message: "Duplicate nonce rejected.",
      });
    }
    cache.put(nonceKey, "1", NONCE_TTL_SECONDS);

    // 4. Quota pre-check
    var remaining = MailApp.getRemainingDailyQuota();
    if (remaining <= MIN_QUOTA_RESERVE) {
      return jsonResponse_({
        ok: false,
        requestId: reqId,
        errorCode: "QUOTA_EXHAUSTED",
        retryable: true,
        remainingQuota: remaining,
        message: "Daily MailApp quota threshold reached on sender slot.",
      });
    }

    // 5. Send email (NEVER log payload.otp)
    var subject = "SAMADHAAN HHXR — Your 6-Digit Verification Code";
    var textBody =
      "Your one-time verification code for SAMADHAAN HHXR (" +
      String(payload.designation || "") +
      (payload.stateLabel ? " · " + String(payload.stateLabel) : "") +
      ") is:\n\n" +
      String(payload.otp) +
      "\n\nThis code expires in " +
      Number(payload.expiresMinutes || 5) +
      " minutes. If you did not request this sign-in, ignore this message.";

    MailApp.sendEmail({
      to: String(payload.toEmail),
      subject: subject,
      body: textBody,
      name: "SAMADHAAN HHXR Access",
    });

    return jsonResponse_({
      ok: true,
      requestId: reqId,
      senderSlotId: slotId,
      remainingQuota: Math.max(0, remaining - 1),
      dispatchedAtIso: new Date().toISOString(),
    });
  } catch (err) {
    console.error("HHXR_OTP_MAILER_ERROR requestId=" + reqId);
    return jsonResponse_({
      ok: false,
      requestId: reqId,
      errorCode: "MAIL_SEND_FAILED",
      retryable: true,
      message: "Failed to dispatch verification email.",
    });
  }
}
