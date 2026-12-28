export type Designation = "PM" | "SPM" | "M&E";

export type DriveNormalizedRole =
  | "owner"
  | "writer"
  | "commenter"
  | "reader"
  | "none";

export type AccessTier = "EDITOR" | "VIEWER" | "NONE";

export type CoincidenceStatus =
  | "RECONCILED_EDITOR"
  | "RECONCILED_VIEWER"
  | "DRIFT_PARTIAL"
  | "MISSING_ON_SHEET_A"
  | "MISSING_ON_SHEET_B"
  | "MISSING_ON_PM_SHEET";

/** Server-only full ACL record (NEVER serialized raw to client). */
export interface ResolvedEditorAcl {
  email: string;
  designation: Designation;
  state: string | null;
  rolesOnSheetA: DriveNormalizedRole;
  rolesOnSheetB: DriveNormalizedRole;
  sheetAAccess: AccessTier;
  sheetBAccess: AccessTier;
  accessTier: AccessTier;
  canWriteSheets: boolean;
  reconciled: boolean;
  coincidenceStatus: CoincidenceStatus;
  allowedSheetIds: string[];
  aclFetchedAtMs: number;
}

/** Safe client-facing DTO returned by POST /api/auth/editors. */
export interface EditorDropdownOption {
  /** HMAC-SHA256 signed opaque token binding { email, designation, state, exp }. */
  selectorToken: string;
  /** Full email by default unless AUTH_MASK_EDITOR_EMAILS=true. */
  displayEmail: string;
  rolesOnSheetA: DriveNormalizedRole;
  rolesOnSheetB: DriveNormalizedRole;
  sheetAAccess: AccessTier;
  sheetBAccess: AccessTier;
  accessTier: AccessTier;
  canWriteSheets: boolean;
  reconciled: boolean;
  coincidenceStatus: CoincidenceStatus;
  warningMessage: string | null;
}

/** POST /api/auth/editors */
export interface EditorsRequest {
  designation: Designation;
  state?: string | null;
}

export interface EditorsResponse {
  ok: true;
  designation: Designation;
  state: string | null;
  editors: EditorDropdownOption[];
  sheetLabels: {
    sheetA: string;
    sheetB: string | null;
  };
  cachedAtMs: number;
}

/** POST /api/auth/otp/send */
export interface OtpSendRequest {
  selectorToken: string;
}

export interface OtpSendResponse {
  ok: true;
  challengeId: string;
  maskedEmail: string;
  expiresInSec: number;
  resendAfterSec: number;
  senderSlotId: string;
}

/** POST /api/auth/otp/verify */
export interface OtpVerifyRequest {
  challengeId: string;
  otp: string;
}

export interface OtpVerifyResponse {
  ok: true;
  session: {
    designation: Designation;
    state: string | null;
    verifiedEmail: string;
    sheetAAccess: AccessTier;
    sheetBAccess: AccessTier;
    accessTier: AccessTier;
    canWriteSheets: boolean;
    allowedSheetCount: number;
    expiresAtIso: string;
  };
  redirectTo: string;
}

/** POST /api/auth/signup */
export interface SignupRequest {
  email: string;
  designation?: Designation;
  role?: Designation;
  state?: string | null;
  stateCode?: string | null;
  requestedSheets: Array<"SPM_ME" | "PC">;
  accessLevel: "Editor" | "Viewer";
  fullName: string;
  justification?: string;
}

export interface SignupResponse {
  ok: true;
  requestId: string;
  status: "PENDING_APPROVAL";
  role: Designation;
  stateCode: string;
  requestedSheets: Array<"SPM_ME" | "PC">;
  accessLevel: "Editor" | "Viewer";
  sheetSummary: string;
  message: string;
}

export type AuthErrorCode =
  | "INVALID_INPUT"
  | "FORBIDDEN_ORIGIN"
  | "RATE_LIMITED"
  | "ACL_UNAVAILABLE"
  | "ACL_NOT_RECONCILED"
  | "SELECTOR_EXPIRED"
  | "SELECTOR_INVALID_SIGNATURE"
  | "OTP_DISPATCH_FAILED"
  | "MAILER_AUTH_REQUIRED"
  | "MAILER_SIGNATURE_MISMATCH"
  | "MAILER_QUOTA"
  | "MAILER_UNREACHABLE"
  | "MAILER_NOT_CONFIGURED"
  | "OTP_INVALID_OR_EXPIRED"
  | "OTP_LOCKED_OUT"
  | "SIGNUP_DOMAIN_NOT_ALLOWLISTED";

/** Unified Error Contract (all Pass 36 /api/auth/* routes). */
export interface AuthErrorResponse {
  ok: false;
  errorCode: AuthErrorCode;
  code?: AuthErrorCode;
  message: string;
  retryAfterSec?: number;
}

/** Server-side OTP Challenge Record (AuthStore). */
export interface OtpChallengeRecord {
  challengeId: string;
  email: string;
  emailHash: string;
  designation: Designation;
  state: string | null;
  allowedSheetIds: string[];
  otpSalt: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  createdAtMs: number;
  expiresAtMs: number;
  consumedAtMs: number | null;
  requesterIpHash: string;
}

export interface SignupAuditRecord {
  requestId: string;
  email: string;
  designation: Designation;
  role?: Designation;
  state: string | null;
  stateCode?: string;
  requestedSheets?: Array<"SPM_ME" | "PC">;
  accessLevel?: "Editor" | "Viewer";
  sheetSummary?: string;
  fullName: string;
  justification: string;
  status: "PENDING_APPROVAL";
  createdAtIso: string;
}

/** Storage abstraction (localhost globalThis/file adapter; swap to Firestore/Redis on Cloud Run). */
export interface AuthStore {
  putChallenge(record: OtpChallengeRecord): Promise<void>;
  getChallenge(challengeId: string): Promise<OtpChallengeRecord | null>;
  verifyAndConsumeChallenge(
    challengeId: string,
    verifyFn: (record: OtpChallengeRecord) => boolean,
    nowMs?: number
  ): Promise<
    | { status: "VERIFIED"; record: OtpChallengeRecord }
    | { status: "INVALID"; attemptsRemaining: number }
    | { status: "LOCKED_OUT" }
    | { status: "NOT_FOUND_OR_EXPIRED" }
  >;
  checkAndIncrementRateLimit(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs?: number
  ): Promise<{ allowed: boolean; retryAfterSec: number }>;
  saveSignupRequest(req: SignupAuditRecord): Promise<void>;
  listSignupRequests(): Promise<SignupAuditRecord[]>;
}

/** Normalizes external designation aliases ("ME" -> "M&E"). */
export function normalizeDesignation(raw: string | null | undefined): Designation | null {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "PM") return "PM";
  if (upper === "SPM") return "SPM";
  if (upper === "M&E" || upper === "ME") return "M&E";
  return null;
}

/** Maps external designation to internal HhxrRole used by NextAuth & requirePmSession. */
export function toInternalRole(designation: Designation): "PM" | "SPM" | "ME" {
  return designation === "M&E" ? "ME" : designation;
}
