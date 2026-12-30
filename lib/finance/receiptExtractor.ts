import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import { buildVertexGeminiEndpoint, readVertexGeminiConfigFromEnv } from "../whatsapp/vertexGeminiAdapter.ts";
import {
  normalizeFinanceCategory,
  rupeesToPaise,
  type FinanceCategory,
} from "./claimCalculator.ts";

export interface ExtractedReceiptResult {
  vendor: string;
  billDate: string;
  billNo: string;
  category: FinanceCategory;
  baseAmountPaise: number;
  gstAmountPaise: number;
  totalAmountPaise: number;
  confidence: number;
  needsManualAmount: boolean;
  unreadableReason?: string;
  notes?: string;
}

export interface ReceiptExtractorDeps {
  fetchFn?: typeof fetch;
  getAccessToken?: () => Promise<string>;
  project?: string;
  location?: string;
  model?: string;
  timeoutMs?: number;
}

const SENSITIVE_LONG_DIGITS_RE = /\b\d[\d\s-]{8,}\d\b/g;

/**
 * Strips accidental 10+ digit bank account, card, Aadhaar, or phone numbers
 * from extracted vendor/notes strings so sensitive IDs never persist or print.
 */
export function sanitizeReceiptText(raw: string | undefined | null, maxLen = 80): string {
  const cleaned = String(raw || "")
    .replace(SENSITIVE_LONG_DIGITS_RE, "[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLen);
}

const EXTRACT_PROMPT = [
  "You are a receipt OCR parser for a non-profit finance claim voucher.",
  "Extract strictly the following JSON object from this receipt image or PDF:",
  "{",
  '  "vendor": "short merchant/vendor name (no phone/account/ID numbers)",',
  '  "billDate": "YYYY-MM-DD or empty string",',
  '  "billNo": "short invoice/bill number or empty string",',
  '  "category": "TA | DA | Hotel | Stationery | Local Conveyance | Other",',
  '  "baseAmount": number (pre-tax rupees, 0 if unknown),',
  '  "gstAmount": number (tax rupees, 0 if unknown),',
  '  "totalAmount": number (final payable total in rupees, 0 if unreadable),',
  '  "confidence": number between 0 and 1,',
  '  "unreadableReason": "short reason if blurry/cropped, else empty string",',
  '  "notes": "short item description (no bank/card/ID numbers)"',
  "}",
  "Rules: NEVER guess unreadable numbers. If blurry or total is missing, set confidence < 0.7 and totalAmount = 0.",
  "Respond with JSON only.",
].join("\n");

function parseSafeNumber(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * Calls Vertex AI Gemini Vision (ADC OAuth) strictly in memory to extract structured
 * receipt fields. Never persists image/PDF bytes and flags low-confidence receipts for
 * manual confirmation instead of guessing.
 */
export async function extractReceiptWithVision(
  input: { buffer: Buffer; mimeType: string },
  deps?: ReceiptExtractorDeps
): Promise<ExtractedReceiptResult> {
  const envCfg = readVertexGeminiConfigFromEnv();
  const project = (deps?.project || envCfg.project).trim();
  const location = (deps?.location || envCfg.location).trim();
  const model = (deps?.model || envCfg.model).trim();
  const fetchFn = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? 20_000;
  const getToken =
    deps?.getAccessToken ??
    (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/cloud-platform"]));

  try {
    const token = await getToken();
    const endpoint = buildVertexGeminiEndpoint(project, location, model);
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: EXTRACT_PROMPT },
              {
                inlineData: {
                  mimeType: input.mimeType,
                  data: input.buffer.toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 400,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Vision HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim() || "";
    const cleanedJson = rawText.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleanedJson) as Record<string, unknown>;

    const confidence = Math.max(0, Math.min(1, parseSafeNumber(parsed.confidence)));
    const totalRupees = parseSafeNumber(parsed.totalAmount);
    const gstRupees = parseSafeNumber(parsed.gstAmount);
    let baseRupees = parseSafeNumber(parsed.baseAmount);
    if (baseRupees <= 0 && totalRupees > 0) {
      baseRupees = Math.max(0, totalRupees - gstRupees);
    }

    const totalAmountPaise = rupeesToPaise(totalRupees);
    const gstAmountPaise = rupeesToPaise(gstRupees);
    const baseAmountPaise = rupeesToPaise(baseRupees);
    const needsManualAmount = confidence < 0.75 || totalAmountPaise <= 0;

    return {
      vendor: sanitizeReceiptText(String(parsed.vendor || ""), 64) || "Receipt",
      billDate: String(parsed.billDate || "").trim().slice(0, 10),
      billNo: sanitizeReceiptText(String(parsed.billNo || ""), 32),
      category: normalizeFinanceCategory(String(parsed.category || "")),
      baseAmountPaise: needsManualAmount ? 0 : baseAmountPaise,
      gstAmountPaise: needsManualAmount ? 0 : gstAmountPaise,
      totalAmountPaise: needsManualAmount ? 0 : totalAmountPaise,
      confidence,
      needsManualAmount,
      unreadableReason: needsManualAmount
        ? sanitizeReceiptText(String(parsed.unreadableReason || "Receipt blurry or amount unclear"), 100)
        : undefined,
      notes: sanitizeReceiptText(String(parsed.notes || ""), 100) || undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.name : "VisionError";
    return {
      vendor: "Receipt",
      billDate: "",
      billNo: "",
      category: "Other",
      baseAmountPaise: 0,
      gstAmountPaise: 0,
      totalAmountPaise: 0,
      confidence: 0,
      needsManualAmount: true,
      unreadableReason: `Could not auto-read receipt (${msg})`,
    };
  }
}
