export type ScopeRole = "PM" | "SPM" | "ME";

export interface SessionLike {
  user?: {
    id?: string | null;
    email?: string | null;
    role?: string | null;
    states?: string[] | null;
    isApproved?: boolean | null;
    canWriteSheets?: boolean | null;
    accessTier?: string | null;
    allowedSheetIds?: string[] | null;
    aclFingerprint?: string | null;
  } | null;
}

export interface ScopeRequirements {
  requiredRole?: ScopeRole | ScopeRole[];
  state?: string | null;
  sheetId?: string | null;
  requireWrite?: boolean;
}

export type ScopeDecision =
  | { ok: true }
  | {
      ok: false;
      status: 401 | 403;
      code:
        | "UNAUTHENTICATED"
        | "NOT_APPROVED"
        | "FORBIDDEN_ROLE"
        | "FORBIDDEN_STATE"
        | "FORBIDDEN_SHEET"
        | "FORBIDDEN_READ_ONLY";
      message: string;
    };

/**
 * Pure, zero-dependency server-side RBAC/ABAC authorization evaluator.
 * - PM: allowed across states when `isApproved !== false`.
 * - SPM / ME: strictly bound to assigned `states` and (when present) `allowedSheetIds`.
 * - `requireWrite`: fails closed (403) when `canWriteSheets === false` (viewer-tier OTP session).
 */
export function evaluateAuthorizedScope(
  session: SessionLike | null | undefined,
  req: ScopeRequirements = {}
): ScopeDecision {
  const user = session?.user;
  if (!user || !user.role) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
    };
  }

  if (user.isApproved === false) {
    return {
      ok: false,
      status: 403,
      code: "NOT_APPROVED",
      message: "Account is pending administrator approval.",
    };
  }

  const role = String(user.role).toUpperCase() as ScopeRole;

  if (req.requiredRole) {
    const allowed = Array.isArray(req.requiredRole)
      ? req.requiredRole.map((r) => r.toUpperCase())
      : [req.requiredRole.toUpperCase()];
    if (!allowed.includes(role)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_ROLE",
        message: "Insufficient role for this resource.",
      };
    }
  }

  // Enforce viewer-tier read-only restriction even on PM if explicitly marked false
  if (req.requireWrite && user.canWriteSheets === false) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_READ_ONLY",
      message: "Viewer access is read-only. Sheet writeback requires Editor permission.",
    };
  }

  if (role === "PM") {
    return { ok: true };
  }

  // State-scoped RBAC/ABAC for SPM / ME
  if (req.state) {
    const target = req.state.trim().toUpperCase();
    const states = Array.isArray(user.states)
      ? user.states.map((s) => String(s).trim().toUpperCase())
      : [];
    if (!states.includes("*") && !states.includes(target)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_STATE",
        message: `Access denied for state '${target}'.`,
      };
    }
  }

  if (req.sheetId && Array.isArray(user.allowedSheetIds) && user.allowedSheetIds.length > 0) {
    if (!user.allowedSheetIds.includes(req.sheetId)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_SHEET",
        message: "Access denied for the requested spreadsheet.",
      };
    }
  }

  return { ok: true };
}
