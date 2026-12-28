export type PmSessionLike = {
  user?: {
    role?: string | null;
  } | null;
} | null | undefined;

export type PmPolicyResult<T extends NonNullable<PmSessionLike> = NonNullable<PmSessionLike>> =
  | { ok: true; session: T }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Pure, zero-dependency PM-only authorization policy helper
 * shared across runtime server guards and Node unit tests.
 */
export function evaluatePmSession<T extends NonNullable<PmSessionLike>>(
  session: T | null | undefined
): PmPolicyResult<T> {
  if (!session || !session.user) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required. Please sign in as Program Manager (PM).",
    };
  }

  const role = String(session.user.role || "").toUpperCase();
  if (role !== "PM") {
    return {
      ok: false,
      status: 403,
      error: "Forbidden. VISION is strictly restricted to the Program Manager (PM) role.",
    };
  }

  return { ok: true, session };
}
