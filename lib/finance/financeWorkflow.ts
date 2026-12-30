import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { OutboundWhatsAppMessage } from "../whatsapp/client.ts";
import {
  addManualItem,
  calculateClaimTotals,
  FINANCE_CATEGORIES,
  formatInr,
  normalizeFinanceCategory,
  removeItem,
  updateItemAmount,
  type FinanceLineItem,
} from "./claimCalculator.ts";

export type FinanceClaimStage =
  | "AWAITING_META"
  | "COLLECTING_RECEIPTS"
  | "AWAITING_REVIEW"
  | "GENERATED";

export interface FinanceClaimRecord {
  claimId: string;
  waIdHash: string;
  claimantName: string;
  claimantEmail: string;
  role: "PM" | "SPM" | "ME";
  stage: FinanceClaimStage;
  meetingName: string;
  meetingDates: string;
  city: string;
  items: FinanceLineItem[];
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

export const FINANCE_CLAIM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours lazy expiry
export const MAX_CLAIM_RECEIPTS = 15;

export interface FinanceClaimStore {
  get(waIdHash: string, nowMs?: number): Promise<FinanceClaimRecord | null>;
  save(record: FinanceClaimRecord): Promise<void>;
  clear(waIdHash: string): Promise<void>;
}

export class MemoryFinanceClaimStore implements FinanceClaimStore {
  private map = new Map<string, FinanceClaimRecord>();

  async get(waIdHash: string, nowMs = Date.now()): Promise<FinanceClaimRecord | null> {
    const rec = this.map.get(waIdHash);
    if (!rec || nowMs > rec.expiresAt) {
      if (rec) this.map.delete(waIdHash);
      return null;
    }
    return { ...rec, items: rec.items.map((i) => ({ ...i })) };
  }

  async save(record: FinanceClaimRecord): Promise<void> {
    this.map.set(record.waIdHash, {
      ...record,
      items: record.items.slice(0, MAX_CLAIM_RECEIPTS).map((i) => ({ ...i })),
    });
  }

  async clear(waIdHash: string): Promise<void> {
    this.map.delete(waIdHash);
  }
}

export class FirestoreFinanceClaimStore implements FinanceClaimStore {
  private projectId: string;
  private fetchFn: typeof fetch;
  private getToken: () => Promise<string>;

  constructor(opts?: {
    projectId?: string;
    fetchFn?: typeof fetch;
    getToken?: () => Promise<string>;
  }) {
    this.projectId =
      opts?.projectId ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      "medical-migration";
    this.fetchFn = opts?.fetchFn ?? fetch;
    this.getToken =
      opts?.getToken ??
      (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/datastore"]));
  }

  private docUrl(waIdHash: string): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/wa_finance_claims/${encodeURIComponent(waIdHash)}`;
  }

  async get(waIdHash: string, nowMs = Date.now()): Promise<FinanceClaimRecord | null> {
    const token = await this.getToken();
    const res = await this.fetchFn(this.docUrl(waIdHash), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`wa_finance_claims GET HTTP ${res.status}`);
    const doc = (await res.json()) as { fields?: Record<string, { stringValue?: string }> };
    const raw = doc.fields?.payloadJson?.stringValue;
    if (!raw) return null;
    const rec = JSON.parse(raw) as FinanceClaimRecord;
    if (nowMs > rec.expiresAt) return null;
    return rec;
  }

  async save(record: FinanceClaimRecord): Promise<void> {
    const token = await this.getToken();
    const safe: FinanceClaimRecord = {
      ...record,
      items: record.items.slice(0, MAX_CLAIM_RECEIPTS),
    };
    const res = await this.fetchFn(this.docUrl(record.waIdHash), {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          payloadJson: { stringValue: JSON.stringify(safe) },
          expiresAt: { integerValue: String(Math.floor(safe.expiresAt)) },
        },
      }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`wa_finance_claims SAVE HTTP ${res.status}`);
  }

  async clear(waIdHash: string): Promise<void> {
    const token = await this.getToken();
    await this.fetchFn(this.docUrl(waIdHash), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  }
}

const gFc = globalThis as typeof globalThis & { __HHXR_WA_FINANCE_STORE__?: FinanceClaimStore };

export function getFinanceClaimStore(): FinanceClaimStore {
  if (!gFc.__HHXR_WA_FINANCE_STORE__) {
    const driver = (process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase();
    gFc.__HHXR_WA_FINANCE_STORE__ =
      driver === "firestore" ? new FirestoreFinanceClaimStore() : new MemoryFinanceClaimStore();
  }
  return gFc.__HHXR_WA_FINANCE_STORE__;
}

export function createDraftClaim(params: {
  waIdHash: string;
  claimantName: string;
  claimantEmail: string;
  role: "PM" | "SPM" | "ME";
  nowMs?: number;
}): FinanceClaimRecord {
  const now = params.nowMs ?? Date.now();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  const day = new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(2, 10).replace(/-/g, "");
  return {
    claimId: `CLM-${day}-${suffix}`,
    waIdHash: params.waIdHash,
    claimantName: params.claimantName,
    claimantEmail: params.claimantEmail,
    role: params.role,
    stage: "AWAITING_META",
    meetingName: "",
    meetingDates: "",
    city: "",
    items: [],
    createdAt: now,
    updatedAt: now,
    expiresAt: now + FINANCE_CLAIM_TTL_MS,
  };
}

/**
 * Parses natural metadata text such as `"National Review Meeting, Dec 28-29, New Delhi"`.
 */
export function parseMeetingMetaText(text: string): {
  meetingName: string;
  meetingDates: string;
  city: string;
} {
  const parts = String(text || "")
    .split(/[\n,|]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    meetingName: (parts[0] || "Program Review Meeting").slice(0, 80),
    meetingDates: (parts[1] || "TBD").slice(0, 40),
    city: (parts[2] || "New Delhi").slice(0, 48),
  };
}

/**
 * Applies plain-text edits during receipt collection or review:
 * - `"fix bill 2 to 640"` / `"update 2 640"`
 * - `"remove bill 3"` / `"delete 3"`
 * - `"add auto 250"` / `"auto fare ₹350 today"`
 */
export function applyClaimTextEdit(
  items: readonly FinanceLineItem[],
  text: string
): { updated: FinanceLineItem[]; replyNote: string } | null {
  const trimmed = text.trim();

  // Fix bill N to AMOUNT
  const fixMatch = trimmed.match(/^(?:fix|update|edit|change)\s+(?:bill\s+|#)?(\d+)\s+(?:to|=)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)$/i);
  if (fixMatch) {
    const idx = Number(fixMatch[1]);
    const amt = Number(fixMatch[2]);
    const updated = updateItemAmount(items, idx, amt);
    if (!updated) return { updated: [...items], replyNote: `Could not find Bill #${idx}.` };
    return {
      updated,
      replyNote: `Updated Bill #${idx} to ${formatInr(Math.round(amt * 100))}.`,
    };
  }

  // Remove bill N
  const rmMatch = trimmed.match(/^(?:remove|delete)\s+(?:bill\s+|#)?(\d+)$/i);
  if (rmMatch) {
    const idx = Number(rmMatch[1]);
    const updated = removeItem(items, idx);
    if (!updated) return { updated: [...items], replyNote: `Could not find Bill #${idx}.` };
    return { updated, replyNote: `Removed Bill #${idx}.` };
  }

  // Add manual expense ("add auto 250", "Auto fare ₹350 today")
  const addMatch = trimmed.match(/^(?:add\s+)?([a-zA-Z][a-zA-Z\s&-]{1,36}?)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)(?:\s+today)?$/i);
  if (addMatch) {
    const desc = addMatch[1]!.trim();
    const amt = Number(addMatch[2]);
    if (amt > 0 && !/^(fix|update|edit|remove|delete)$/i.test(desc)) {
      const cat = normalizeFinanceCategory(desc);
      const updated = addManualItem(items, { vendor: desc, rupees: amt, category: cat });
      return {
        updated,
        replyNote: `Added Bill #${updated.length}: ${desc} (${cat}) — ${formatInr(Math.round(amt * 100))}.`,
      };
    }
  }

  return null;
}

export function buildClaimReviewMessage(claim: FinanceClaimRecord): OutboundWhatsAppMessage {
  const totals = calculateClaimTotals(claim.items);
  const lines = [
    `Claim Review: ${claim.claimId}`,
    `${claim.meetingName} | ${claim.meetingDates} | ${claim.city}`,
    "",
  ];
  for (const it of claim.items) {
    const flag = it.needsManualAmount ? " [NEEDS AMOUNT]" : "";
    lines.push(`• #${it.index} ${it.vendor} (${it.category}): ${formatInr(it.totalAmountPaise)}${flag}`);
  }
  const catLine = FINANCE_CATEGORIES.filter((c) => totals.byCategoryPaise[c] > 0)
    .map((c) => `${c}: ${formatInr(totals.byCategoryPaise[c])}`)
    .join(" | ");
  if (catLine) {
    lines.push("");
    lines.push(`Subtotals: ${catLine}`);
  }
  lines.push(`Grand Total: ${totals.grandTotalFormatted}`);
  lines.push(totals.grandTotalWords);

  if (totals.unresolvedCount > 0) {
    lines.push("");
    lines.push(`Please reply e.g. "fix bill 1 to 500" for the ${totals.unresolvedCount} unreadable bill(s) before generating.`);
  } else {
    lines.push("");
    lines.push(`Reply "fix bill N to X" or "remove bill N" to adjust, or tap below:`);
  }

  return {
    kind: "buttons",
    header: "Finance Claim Summary",
    body: lines.join("\n").slice(0, 1020),
    buttons: [
      { id: `finance_generate:${claim.claimId}`, title: "Generate Bills" },
      { id: `finance_cancel:${claim.claimId}`, title: "Cancel Claim" },
    ],
  };
}
