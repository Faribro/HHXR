import crypto from "node:crypto";
import type { OutboundWhatsAppMessage } from "./client.ts";
import type { WaBindingRecord, WaRole, WhatsAppStore } from "./store.ts";

export interface ResolvedAclIdentity {
  email: string;
  displayName: string;
  role: WaRole;
  states: string[];
  canWriteSheets: boolean;
}

export interface OnboardingDeps {
  store: WhatsAppStore;
  pepper: string;
  resolveIdentityByEmail: (
    email: string,
    preferredRole?: WaRole,
    preferredState?: string
  ) => Promise<ResolvedAclIdentity | null>;
  sendOtpEmail: (params: {
    email: string;
    otp: string;
    role: WaRole;
    stateLabel: string;
  }) => Promise<boolean>;
  nowMs?: () => number;
  generateOtp?: () => string;
}

export const OTP_TTL_MS = 10 * 60 * 1000; // 10 min lazy expiry
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RATE_MAX = 5;
export const OTP_RATE_WINDOW_MS = 60 * 60 * 1000; // 5 / hour
export const ACL_REFRESH_INTERVAL_MS = 15 * 60 * 1000; // 15 min

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const OTP_RE = /^\d{6}$/;

export function hashOtpValue(otp: string, waIdHash: string, pepper: string): string {
  return crypto
    .createHmac("sha256", pepper.trim())
    .update(`${waIdHash}:${otp.trim()}`, "utf8")
    .digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), "utf8");
  const bufB = Buffer.from(b.toLowerCase(), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function buildWelcomeMenuForRole(user: WaBindingRecord): OutboundWhatsAppMessage {
  if (user.role === "PM") {
    return {
      kind: "buttons",
      header: "SAMADHAAN HHXR · PM",
      body: `Signed in as ${user.displayName} (Program Manager · Read-Only).\n\nChoose an action or type: summary, states, pending, missing, or logout.`,
      footer: "All 8 states · Zero PII",
      buttons: [
        { id: "menu:national", title: "National KPI" },
        { id: "menu:states", title: "8-State Rank" },
        { id: "menu:missing", title: "Missing Files" },
      ],
    };
  }
  const scopeLabel = user.states.join(", ");
  const modeLabel = user.canWriteSheets ? "Read + Stage Update" : "Read-Only";
  return {
    kind: "buttons",
    header: `SAMADHAAN · ${scopeLabel}`,
    body: `Signed in as ${user.displayName} (${user.role} · ${modeLabel}).\n\nChoose an action or type: summary, pending, case <ID>, or logout.`,
    footer: `Locked to ${scopeLabel}`,
    buttons: [
      { id: "menu:state_detail", title: "State Summary" },
      { id: "menu:due_list", title: "Due Cases" },
      { id: "menu:pending", title: "Backlog" },
    ],
  };
}

/**
 * Silent 15-minute live ACL refresh. Immediately revokes (`active: false`) if removed from ACL.
 */
export async function refreshBindingIfStale(
  binding: WaBindingRecord,
  deps: OnboardingDeps
): Promise<WaBindingRecord | null> {
  const now = (deps.nowMs ?? Date.now)();
  if (now - binding.lastAclVerifiedAt <= ACL_REFRESH_INTERVAL_MS) {
    return binding;
  }

  let fresh: ResolvedAclIdentity | null = null;
  try {
    fresh = await deps.resolveIdentityByEmail(binding.email);
  } catch {
    // Transient upstream failure: keep current binding until next check
    return binding;
  }

  if (!fresh) {
    await deps.store.deactivateBinding(binding.waIdHash);
    await deps.store.clearPendingWritesForUser(binding.waIdHash);
    await deps.store.appendAuditLog({
      id: `aud_${crypto.randomBytes(6).toString("hex")}`,
      waIdHash: binding.waIdHash,
      email: binding.email,
      role: binding.role,
      action: "ACL_REVOKED",
      dryRun: false,
      ok: true,
      timestamp: now,
    });
    return null;
  }

  const updated: WaBindingRecord = {
    ...binding,
    displayName: fresh.displayName,
    role: fresh.role,
    states: [...fresh.states],
    canWriteSheets: fresh.canWriteSheets,
    lastAclVerifiedAt: now,
    active: true,
  };
  await deps.store.saveBinding(updated);
  return updated;
}

export async function handleUnboundOnboarding(
  waIdHash: string,
  text: string,
  deps: OnboardingDeps
): Promise<OutboundWhatsAppMessage> {
  const now = (deps.nowMs ?? Date.now)();
  const trimmed = text.trim();

  // Check if user is submitting a 6-digit OTP for an active challenge
  const activeChallenge = await deps.store.getOtpChallenge(waIdHash, now);
  if (activeChallenge && OTP_RE.test(trimmed)) {
    const candidateHash = hashOtpValue(trimmed, waIdHash, deps.pepper);
    if (!timingSafeHexEqual(candidateHash, activeChallenge.otpHash)) {
      const updated = await deps.store.incrementOtpAttempt(waIdHash, now);
      await deps.store.appendAuditLog({
        id: `aud_${crypto.randomBytes(6).toString("hex")}`,
        waIdHash,
        email: activeChallenge.email,
        role: "UNBOUND",
        action: "OTP_VERIFY_FAILED",
        dryRun: false,
        ok: false,
        errorCode:
          updated && updated.attempts >= updated.maxAttempts ? "OTP_LOCKED" : "OTP_INVALID",
        timestamp: now,
      });

      if (!updated || updated.attempts >= updated.maxAttempts) {
        return {
          kind: "text",
          body: "Too many incorrect codes. Your verification session has been locked for security. Send your registered email address to request a new code.",
        };
      }
      const left = Math.max(0, updated.maxAttempts - updated.attempts);
      return {
        kind: "text",
        body: `Incorrect 6-digit code. ${left} attempt${left === 1 ? "" : "s"} remaining. Please check your email and try again.`,
      };
    }

    // Verified — bind waIdHash -> email/role/states
    await deps.store.deleteOtpChallenge(waIdHash);
    const binding: WaBindingRecord = {
      waIdHash,
      email: activeChallenge.email,
      displayName: activeChallenge.displayName,
      role: activeChallenge.role,
      states: [...activeChallenge.states],
      canWriteSheets: activeChallenge.canWriteSheets,
      boundAt: now,
      lastAclVerifiedAt: now,
      active: true,
    };
    await deps.store.saveBinding(binding);
    await deps.store.appendAuditLog({
      id: `aud_${crypto.randomBytes(6).toString("hex")}`,
      waIdHash,
      email: binding.email,
      role: binding.role,
      action: "OTP_BOUND",
      dryRun: false,
      ok: true,
      timestamp: now,
    });
    return buildWelcomeMenuForRole(binding);
  }

  // Support explicit role/state sign-in prefix: e.g. "SPM JK email@domain.com" or "PM email@domain.com"
  const roleEmailMatch = trimmed.match(/^(?:(PM|SPM|M&E|ME)\s+(?:([A-Z]{2})\s+)?)?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})$/i);
  if (roleEmailMatch && EMAIL_RE.test(roleEmailMatch[3]!)) {
    const rawRole = (roleEmailMatch[1] || "").toUpperCase();
    const preferredRole: WaRole | undefined =
      rawRole === "PM"
        ? "PM"
        : rawRole === "SPM"
        ? "SPM"
        : rawRole === "M&E" || rawRole === "ME"
        ? "ME"
        : undefined;
    const preferredState = roleEmailMatch[2] ? roleEmailMatch[2].toUpperCase() : undefined;
    const email = roleEmailMatch[3]!.toLowerCase();
    const rate = await deps.store.checkRateLimit(
      `otp:${waIdHash}`,
      OTP_RATE_MAX,
      OTP_RATE_WINDOW_MS,
      now
    );
    if (!rate.allowed) {
      return {
        kind: "text",
        body: `Too many verification code requests. Please try again in ${Math.ceil(rate.retryAfterSec / 60)} min.`,
      };
    }

    const identity = await deps.resolveIdentityByEmail(email, preferredRole, preferredState);
    if (!identity) {
      await deps.store.appendAuditLog({
        id: `aud_${crypto.randomBytes(6).toString("hex")}`,
        waIdHash,
        email: "redacted",
        role: "UNBOUND",
        action: "ONBOARD_EMAIL_DENIED",
        dryRun: false,
        ok: false,
        errorCode: "EMAIL_NOT_AUTHORIZED",
        timestamp: now,
      });
      // Generic safe denial — never leak whether an email exists
      return {
        kind: "text",
        body: "This email is not authorized for SAMADHAAN HHXR. Contact your Program Manager.",
      };
    }

    const otp = (deps.generateOtp ?? generateSixDigitOtp)();
    await deps.store.saveOtpChallenge({
      waIdHash,
      email: identity.email,
      displayName: identity.displayName,
      role: identity.role,
      states: [...identity.states],
      canWriteSheets: identity.canWriteSheets,
      otpHash: hashOtpValue(otp, waIdHash, deps.pepper),
      attempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAt: now + OTP_TTL_MS,
      createdAt: now,
    });

    const sent = await deps.sendOtpEmail({
      email: identity.email,
      otp,
      role: identity.role,
      stateLabel: identity.role === "PM" ? "ALL" : identity.states.join(", "),
    });

    await deps.store.appendAuditLog({
      id: `aud_${crypto.randomBytes(6).toString("hex")}`,
      waIdHash,
      email: identity.email,
      role: identity.role,
      action: "OTP_SENT",
      dryRun: false,
      ok: sent,
      errorCode: sent ? undefined : "MAILER_FAILED",
      timestamp: now,
    });

    if (!sent) {
      return {
        kind: "text",
        body: "Unable to send verification code right now. Please try again in a few minutes.",
      };
    }

    return {
      kind: "text",
      body: "A 6-digit verification code has been sent to your registered HHXR email. Reply with the 6-digit code within 10 minutes to sign in.",
    };
  }

  // If user has a pending challenge but sent non-OTP text
  if (activeChallenge) {
    return {
      kind: "text",
      body: "Please reply with the 6-digit verification code sent to your email (expires in 10 min), or send a different registered email address.",
    };
  }

  return {
    kind: "text",
    body: "Welcome to SAMADHAAN HHXR Assistant.\n\nTo sign in securely, reply with your official registered HHXR email address (or e.g. 'SPM JK your@email.com' to pick a specific authorized role/state).",
  };
}

export async function handleLogout(
  binding: WaBindingRecord,
  store: WhatsAppStore,
  nowMs = Date.now()
): Promise<OutboundWhatsAppMessage> {
  await store.deactivateBinding(binding.waIdHash);
  await store.clearPendingWritesForUser(binding.waIdHash);
  await store.deleteOtpChallenge(binding.waIdHash);
  await store.appendAuditLog({
    id: `aud_${crypto.randomBytes(6).toString("hex")}`,
    waIdHash: binding.waIdHash,
    email: binding.email,
    role: binding.role,
    action: "LOGOUT",
    dryRun: false,
    ok: true,
    timestamp: nowMs,
  });
  return {
    kind: "text",
    body: "You've been signed out of SAMADHAAN HHXR and any draft updates were cleared. Type START anytime to sign back in with your email OTP as PM, SPM, or M&E.",
  };
}
