import {
  sendTransactionalEmail,
  type TransactionalMailerDeps,
} from "../email/transactionalMailer.ts";
import type { StateReconciliationSummary } from "./reconciliationEngine.ts";
import { WHATSAPP_DEEP_LINK } from "./reminders.ts";

export type WeeklyComplianceMode = "friday-recap" | "monday-gaps";

export interface WeeklyEmailPlan {
  stateCode: string;
  mode: WeeklyComplianceMode;
  intendedTo: string[];
  intendedCc: string[];
  effectiveTo: string[];
  effectiveCc: string[];
  soakOverrideApplied: boolean;
  subject: string;
  text: string;
  html: string;
  hasActionableGap: boolean;
}

export interface WeeklyDispatchSummary {
  stateCode: string;
  intendedToCount: number;
  intendedCcCount: number;
  soakOverrideApplied: boolean;
  sent: boolean;
  pcStatus: StateReconciliationSummary["pcStatus"];
  weeklyScreened: number;
  weeklySuspected: number;
  suspectedMissingInSpmCount: number;
  suspectedStaleInSpmCount: number;
  reconciledCount: number;
  hasActionableGap: boolean;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseEmailList(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export function parseStateRecipientsMap(
  rawJson: string | undefined
): Record<string, string[]> {
  if (!rawJson || !rawJson.trim()) return {};
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        out[k.toUpperCase()] = v
          .map((x) => String(x || "").trim().toLowerCase())
          .filter((x) => x.includes("@"));
      } else if (typeof v === "string") {
        out[k.toUpperCase()] = parseEmailList(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Builds the non-PII email plan for a single state.
 * - `friday-recap`: supportive, gentle weekly recap with ZERO leadership CC.
 * - `monday-gaps`: strategic gap audit adding `WEEKLY_GAP_CC_EMAILS` ONLY when `hasActionableGap === true`.
 * - `WEEKLY_REPORT_SOAK_OVERRIDE_EMAIL`: redirects live recipients safely during soak testing.
 */
export function buildWeeklyEmailPlan(params: {
  mode: WeeklyComplianceMode;
  summary: StateReconciliationSummary;
  stateRecipientsMap?: Record<string, string[]>;
  escalationCcEmails?: string[];
  soakOverrideEmail?: string | null;
}): WeeklyEmailPlan {
  const { mode, summary } = params;
  const sc = summary.stateCode.toUpperCase();
  const stateTo = params.stateRecipientsMap?.[sc] ?? [];
  const intendedTo = [...new Set(stateTo)];

  // Friday recap is strictly gentle with ZERO leadership CC.
  // Monday gaps escalates to CC ONLY when an actionable gap exists.
  const intendedCc =
    mode === "monday-gaps" && summary.hasActionableGap
      ? [...new Set((params.escalationCcEmails ?? []).filter((e) => !intendedTo.includes(e)))]
      : [];

  const soak = (params.soakOverrideEmail || "").trim().toLowerCase();
  const soakOverrideApplied = Boolean(soak && soak.includes("@"));
  const effectiveTo = soakOverrideApplied ? [soak] : intendedTo;
  const effectiveCc = soakOverrideApplied ? [] : intendedCc;

  const lines: string[] = [];
  let subject: string;

  if (mode === "friday-recap") {
    subject = `SAMADHAAN HHXR — ${sc} Weekly Screening Recap (${summary.weekWindow.startIso} to ${summary.weekWindow.endIso})`;
    lines.push(`Hi ${sc} team,`);
    lines.push("");
    lines.push(`Here's a quick Friday check-in for ${summary.weekWindow.label}:`);
    lines.push("");
    lines.push("What's done this week:");
    if (summary.screeningDatesThisWeek.length > 0) {
      lines.push(`• Screening dates logged in PC sheet: ${summary.screeningDatesThisWeek.join(", ")}`);
    } else {
      lines.push(
        `• No screening dates logged in PC sheet yet this week (last logged: ${summary.lastScreeningDate || "none"}).`
      );
    }
    lines.push(`• Screened this week: ${summary.weeklyScreened}`);
    lines.push(`• TB suspects identified this week: ${summary.weeklySuspected}`);
    lines.push(`• Suspected cases reconciled up-to-date: ${summary.reconciledCount}`);
    lines.push("");

    if (summary.hasActionableGap) {
      lines.push("Gentle nudge before EOD:");
      if (summary.pcStatus === "MISSING_IN_PC_SHEET") {
        lines.push(`• Please upload missing PC sheet dates: ${summary.missingPcDates.join(", ")}`);
      }
      if (summary.suspectedMissingInSpmCount > 0) {
        lines.push(
          `• ${summary.suspectedMissingInSpmCount} suspected case(s) in the PC sheet aren't yet reflected in the SPM tracker.`
        );
      }
      if (summary.suspectedStaleInSpmCount > 0) {
        lines.push(
          `• ${summary.suspectedStaleInSpmCount} tracked suspected case(s) need follow-up status/date updates.`
        );
      }
      if (summary.topGapFacilities.length > 0) {
        lines.push("Top facilities to check:");
        for (const f of summary.topGapFacilities.slice(0, 3)) {
          lines.push(`  - ${f.facility}: ${f.missingInSpm} missing in SPM, ${f.staleInSpm} stale`);
        }
      }
    } else if (summary.pcStatus === "NO_SCREENING_LOGGED_THIS_WEEK") {
      lines.push(
        "If camps ran this week, please upload the PC screening sheet before EOD Friday (or ignore if no camps were scheduled)."
      );
    } else {
      lines.push("Great work — PC and SPM tracking are reconciled cleanly for this week.");
    }
  } else {
    subject = summary.hasActionableGap
      ? `SAMADHAAN HHXR — ${sc} Monday Gap Audit (${summary.suspectedMissingInSpmCount} Missing in SPM · ${summary.suspectedStaleInSpmCount} Stale)`
      : `SAMADHAAN HHXR — ${sc} Monday Audit: All Clear (${summary.weekWindow.startIso} to ${summary.weekWindow.endIso})`;
    lines.push(`Hi ${sc} team,`);
    lines.push("");
    lines.push(
      `Monday audit for completed week ${summary.weekWindow.label} (non-PII operational summary):`
    );
    lines.push(`• PC sheet status: ${summary.pcStatus}`);
    lines.push(
      `• Screening dates logged: ${summary.screeningDatesThisWeek.length > 0 ? summary.screeningDatesThisWeek.join(", ") : "None"}`
    );
    if (summary.missingPcDates.length > 0) {
      lines.push(`• Missing PC sheet dates: ${summary.missingPcDates.join(", ")}`);
    }
    lines.push(`• Weekly screened: ${summary.weeklyScreened} | Suspected: ${summary.weeklySuspected}`);
    lines.push(`• Missing from SPM tracker: ${summary.suspectedMissingInSpmCount}`);
    lines.push(`• Present in SPM but stale/un-updated: ${summary.suspectedStaleInSpmCount}`);
    lines.push(`• Reconciled up-to-date: ${summary.reconciledCount}`);
    if (summary.topGapFacilities.length > 0) {
      lines.push("");
      lines.push("Priority facilities:");
      for (const f of summary.topGapFacilities.slice(0, 5)) {
        lines.push(`• ${f.facility}: ${f.missingInSpm} missing, ${f.staleInSpm} stale`);
      }
    }
  }

  lines.push("");
  lines.push(`Walk through gaps on WhatsApp: ${WHATSAPP_DEEP_LINK}`);
  if (soakOverrideApplied) {
    lines.push("");
    lines.push(
      `[SOAK TEST OVERRIDE] Intended TO count: ${intendedTo.length}, Intended CC count: ${intendedCc.length}.`
    );
  }

  const text = lines.join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:620px;margin:0 auto;padding:20px;border:2px solid #0f172a;color:#0f172a;"><pre style="white-space:pre-wrap;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;margin:0;">${escapeHtml(text)}</pre></div>`;

  return {
    stateCode: sc,
    mode,
    intendedTo,
    intendedCc,
    effectiveTo,
    effectiveCc,
    soakOverrideApplied,
    subject,
    text,
    html,
    hasActionableGap: summary.hasActionableGap,
  };
}

export async function dispatchWeeklyComplianceEmails(
  summaries: readonly StateReconciliationSummary[],
  opts: {
    mode: WeeklyComplianceMode;
    dryRun: boolean;
    env?: Record<string, string | undefined>;
    mailerDeps?: TransactionalMailerDeps;
  }
): Promise<{
  emailsSent: number;
  plans: WeeklyEmailPlan[];
  stateSummaries: WeeklyDispatchSummary[];
}> {
  const env = opts.env ?? process.env;
  const stateRecipientsMap = parseStateRecipientsMap(env.WEEKLY_STATE_RECIPIENTS_JSON);
  const escalationCcEmails = parseEmailList(env.WEEKLY_GAP_CC_EMAILS);
  const soakOverrideEmail = (env.WEEKLY_REPORT_SOAK_OVERRIDE_EMAIL || "").trim() || null;

  const plans: WeeklyEmailPlan[] = [];
  const stateSummaries: WeeklyDispatchSummary[] = [];
  let emailsSent = 0;

  for (const summary of summaries) {
    const plan = buildWeeklyEmailPlan({
      mode: opts.mode,
      summary,
      stateRecipientsMap,
      escalationCcEmails,
      soakOverrideEmail,
    });
    plans.push(plan);

    let sent = false;
    if (!opts.dryRun && plan.effectiveTo.length > 0) {
      for (const toEmail of plan.effectiveTo) {
        const res = await sendTransactionalEmail(
          {
            toEmail,
            cc: plan.effectiveCc.length > 0 ? plan.effectiveCc : undefined,
            subject: plan.subject,
            text: plan.text,
            html: plan.html,
            category: "digest",
            allowOfficialHelpline: true,
          },
          {
            ...opts.mailerDeps,
            env: opts.mailerDeps?.env ?? env,
          }
        );
        if (res.ok) {
          emailsSent += 1;
          sent = true;
        }
      }
    }

    stateSummaries.push({
      stateCode: summary.stateCode,
      intendedToCount: plan.intendedTo.length,
      intendedCcCount: plan.intendedCc.length,
      soakOverrideApplied: plan.soakOverrideApplied,
      sent,
      pcStatus: summary.pcStatus,
      weeklyScreened: summary.weeklyScreened,
      weeklySuspected: summary.weeklySuspected,
      suspectedMissingInSpmCount: summary.suspectedMissingInSpmCount,
      suspectedStaleInSpmCount: summary.suspectedStaleInSpmCount,
      reconciledCount: summary.reconciledCount,
      hasActionableGap: summary.hasActionableGap,
    });
  }

  return { emailsSent, plans, stateSummaries };
}
