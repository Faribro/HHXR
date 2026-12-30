import crypto from "node:crypto";
import type { InmateRecord } from "../../types/hhxr.ts";
import {
  sendTransactionalEmail,
  type TransactionalMailerDeps,
} from "../email/transactionalMailer.ts";
import { formatRealFacilityName } from "./metricsHelpers.ts";
import {
  DIAGNOSED_ATT_DAYS,
  REFERRED_RESULT_DAYS,
  SUSPECTED_REFERRAL_DAYS,
} from "./tools/registry.ts";

export const WHATSAPP_DEEP_LINK = "https://wa.me/918851478161?text=pending";

export interface StateDigestSummary {
  stateCode: string;
  referralOverdue: number;
  resultOverdue: number;
  attOverdue: number;
  sampleCaseIds: string[];
  topFacilities: Array<{ facility: string; overdue: number }>;
  deepLink: string;
}

export function isAuthorizedCronRequest(
  authHeader: string | null,
  expectedSecret: string | undefined
): boolean {
  const secret = (expectedSecret ?? "").trim();
  const header = (authHeader ?? "").trim();
  if (!secret || !header.startsWith("Bearer ")) return false;
  const provided = header.slice("Bearer ".length).trim();
  const bufA = Buffer.from(provided, "utf8");
  const bufB = Buffer.from(secret, "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function daysSince(iso: string, nowMs: number): number {
  if (!iso || iso.length < 10) return 0;
  const ms = Date.parse(iso.slice(0, 10));
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
}

/**
 * Pure non-PII digest builder — emits ONLY coded IDs, facility counts, and overdue totals
 * (zero inmate full names, zero HIV/TB labels).
 */
export function buildStateReminderDigest(
  stateCode: string,
  records: readonly InmateRecord[],
  nowMs = Date.now()
): StateDigestSummary {
  let referralOverdue = 0;
  let resultOverdue = 0;
  let attOverdue = 0;
  const facCounts = new Map<string, number>();
  const sampleCaseIds: string[] = [];

  for (const r of records) {
    let overdue = false;
    if (
      r.derivedStatus === "pending_referral" &&
      daysSince(r.cxrDate, nowMs) >= SUSPECTED_REFERRAL_DAYS
    ) {
      referralOverdue += 1;
      overdue = true;
    } else if (
      r.derivedStatus === "pending_diagnosis" &&
      daysSince(r.referralDate || r.cxrDate, nowMs) >= REFERRED_RESULT_DAYS
    ) {
      resultOverdue += 1;
      overdue = true;
    } else if (
      (r.derivedStatus === "pending_treatment" || r.derivedStatus === "pending_art") &&
      daysSince(r.diagnosisDate || r.referralDate || r.cxrDate, nowMs) >= DIAGNOSED_ATT_DAYS
    ) {
      attOverdue += 1;
      overdue = true;
    }
    if (overdue) {
      const fac = formatRealFacilityName(r.prisonFacility, r.district);
      facCounts.set(fac, (facCounts.get(fac) || 0) + 1);
      if (sampleCaseIds.length < 5) sampleCaseIds.push(r.inmateId);
    }
  }

  return {
    stateCode: stateCode.toUpperCase(),
    referralOverdue,
    resultOverdue,
    attOverdue,
    sampleCaseIds,
    topFacilities: Array.from(facCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([facility, overdue]) => ({ facility, overdue })),
    deepLink: WHATSAPP_DEEP_LINK,
  };
}

/**
 * Formats a non-PII morning digest email (coded IDs + facility counts + deep link only).
 */
export function buildDigestEmailContent(digests: readonly StateDigestSummary[]): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `SAMADHAAN HHXR — Daily Overdue Follow-Up Digest (${digests.length} state${digests.length === 1 ? "" : "s"})`;
  const textLines = [
    "SAMADHAAN HHXR — Morning Overdue Follow-Up Digest",
    "Non-PII operational summary (coded IDs & counts only).",
    "",
  ];
  for (const d of digests) {
    const total = d.referralOverdue + d.resultOverdue + d.attOverdue;
    textLines.push(
      `${d.stateCode}: ${total} overdue (Referral: ${d.referralOverdue}, Result: ${d.resultOverdue}, ATT/ART: ${d.attOverdue})`
    );
    for (const fac of d.topFacilities.slice(0, 3)) {
      textLines.push(`  - ${fac.facility}: ${fac.overdue}`);
    }
    if (d.sampleCaseIds.length > 0) {
      textLines.push(`  Sample coded IDs: ${d.sampleCaseIds.slice(0, 5).join(", ")}`);
    }
    textLines.push("");
  }
  textLines.push(`Open pending backlog in WhatsApp: ${WHATSAPP_DEEP_LINK}`);
  const text = textLines.join("\n");
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:2px solid #0f172a;color:#0f172a;"><pre style="white-space:pre-wrap;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;margin:0;">${escaped}</pre></div>`;
  return { subject, text, html };
}

export async function sendReminderDigestEmail(
  toEmail: string,
  digests: readonly StateDigestSummary[],
  deps?: TransactionalMailerDeps
) {
  const { subject, text, html } = buildDigestEmailContent(digests);
  return sendTransactionalEmail(
    {
      toEmail,
      subject,
      text,
      html,
      category: "digest",
      allowOfficialHelpline: true,
    },
    deps
  );
}
