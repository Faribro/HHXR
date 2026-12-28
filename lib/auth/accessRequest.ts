import { z } from "zod";
import { normalizeDesignation, type Designation } from "./types.ts";

export const ALLOWED_ACCESS_REQUEST_STATES = [
  "GA",
  "GJ",
  "JK",
  "MP",
  "MH",
  "MN",
  "MZ",
  "UK",
] as const;

export type AccessRequestStateCode = (typeof ALLOWED_ACCESS_REQUEST_STATES)[number] | "ALL";

export const ALLOWED_SHEET_CHOICES = ["SPM_ME", "PC"] as const;
export type RequestedSheetChoice = (typeof ALLOWED_SHEET_CHOICES)[number];

export const ALLOWED_ACCESS_LEVELS = ["Editor", "Viewer"] as const;
export type RequestedAccessLevel = (typeof ALLOWED_ACCESS_LEVELS)[number];

const stateSet = new Set<string>(ALLOWED_ACCESS_REQUEST_STATES);

const rawAccessRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  role: z.string().trim().min(1).max(16).optional(),
  designation: z.string().trim().min(1).max(16).optional(),
  stateCode: z.string().trim().max(16).nullable().optional(),
  state: z.string().trim().max(16).nullable().optional(),
  requestedSheets: z.array(z.enum(ALLOWED_SHEET_CHOICES)).min(1).max(2),
  accessLevel: z.enum(ALLOWED_ACCESS_LEVELS).default("Editor"),
  justification: z.string().trim().max(500).optional(),
});

export interface ValidatedAccessRequest {
  fullName: string;
  email: string;
  role: Designation;
  stateCode: AccessRequestStateCode;
  requestedSheets: RequestedSheetChoice[];
  accessLevel: RequestedAccessLevel;
  sheetSummary: string;
  justification: string;
}

export function isExcludedServiceAccountEmail(email: string): boolean {
  const lower = email.trim().toLowerCase();
  return (
    lower.includes("medical-migration") ||
    lower.endsWith(".iam.gserviceaccount.com")
  );
}

export function formatSheetSummaryBadge(
  sheets: readonly RequestedSheetChoice[]
): "Sheet A + B" | "Sheet A only" | "Sheet B only" | "" {
  const hasA = sheets.includes("SPM_ME");
  const hasB = sheets.includes("PC");
  if (hasA && hasB) return "Sheet A + B";
  if (hasA) return "Sheet A only";
  if (hasB) return "Sheet B only";
  return "";
}

export function validateAccessRequestPayload(
  input: unknown
):
  | { ok: true; data: ValidatedAccessRequest }
  | { ok: false; message: string } {
  const parsed = rawAccessRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        "Valid full name, email, role, state, access level, and at least one sheet selection are required.",
    };
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (isExcludedServiceAccountEmail(email)) {
    return {
      ok: false,
      message: "Service accounts cannot submit editor access requests.",
    };
  }

  const rawRole = parsed.data.role || parsed.data.designation;
  const role = normalizeDesignation(rawRole);
  if (!role) {
    return { ok: false, message: "Role must be SPM, M&E, or PM." };
  }

  let stateCode: AccessRequestStateCode;
  if (role === "PM") {
    stateCode = "ALL";
  } else {
    const candidate = (parsed.data.stateCode || parsed.data.state || "")
      .trim()
      .toUpperCase();
    if (!candidate || candidate === "ALL" || !stateSet.has(candidate)) {
      return {
        ok: false,
        message: "A valid state code (GA, GJ, JK, MP, MH, MN, MZ, UK) is required for SPM and M&E.",
      };
    }
    stateCode = candidate as AccessRequestStateCode;
  }

  const uniqueSheets = Array.from(new Set(parsed.data.requestedSheets));
  if (uniqueSheets.length === 0) {
    return {
      ok: false,
      message: "Select at least one sheet (SPM & M&E Sheet or PC Sheet).",
    };
  }

  return {
    ok: true,
    data: {
      fullName: parsed.data.fullName.trim(),
      email,
      role,
      stateCode,
      requestedSheets: uniqueSheets,
      accessLevel: parsed.data.accessLevel,
      sheetSummary: formatSheetSummaryBadge(uniqueSheets),
      justification: (parsed.data.justification || "").trim(),
    },
  };
}
