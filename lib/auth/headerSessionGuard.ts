export interface HeaderRoleInputs {
  /** Role from reactive `useSession()` client hook. */
  sessionRole?: string | null;
  /** Role from fresh `no-store` `/api/auth/session` probe (race-guarded). */
  probedRole?: string | null;
  /** Role passed from verified Server Component (`getServerSession(authOptions)`). */
  serverRole?: string | null;
}

/**
 * Resolves the effective header role without allowing an unauthenticated/stale
 * client `SessionProvider` snapshot to hide PM-only UI (e.g., "Medical Files")
 * immediately after OTP sign-in.
 */
export function resolveEffectiveHeaderRole(inputs: HeaderRoleInputs): string | null {
  const s = typeof inputs.sessionRole === "string" ? inputs.sessionRole.trim() : "";
  if (s) return s;
  const p = typeof inputs.probedRole === "string" ? inputs.probedRole.trim() : "";
  if (p) return p;
  const srv = typeof inputs.serverRole === "string" ? inputs.serverRole.trim() : "";
  if (srv) return srv;
  return null;
}

/** Strictly PM-only gate for the "Medical Files" (`/vision`) header button. */
export function canShowMedicalFilesButton(role?: string | null): boolean {
  return String(role || "").trim().toUpperCase() === "PM";
}

export interface SessionProbeResponse {
  status: number;
  role: string | null;
  email: string | null;
}

export interface SessionProbeTracker {
  begin(): { seq: number; isCurrent: () => boolean };
  commit(seq: number, result: SessionProbeResponse): { applied: boolean; role: string | null };
  reset(): void;
  getCurrentRole(): string | null;
}

/**
 * Monotonic sequence tracker ensuring an older/stale in-flight pre-login 401
 * (or empty session response) can NEVER overwrite a newer authenticated 200 PM session.
 */
export function createSessionProbeTracker(initialRole: string | null = null): SessionProbeTracker {
  let latestSeq = 0;
  let currentRole: string | null = initialRole;
  let lastAppliedSeq = 0;

  return {
    begin() {
      latestSeq += 1;
      const seq = latestSeq;
      return {
        seq,
        isCurrent: () => seq === latestSeq,
      };
    },
    commit(seq, result) {
      // Drop any out-of-order response from an earlier request
      if (seq < lastAppliedSeq || seq < latestSeq) {
        return { applied: false, role: currentRole };
      }
      lastAppliedSeq = seq;
      if (result.status >= 200 && result.status < 300) {
        currentRole = result.role ? result.role.trim() : null;
        return { applied: true, role: currentRole };
      }
      // On 401/403 from the latest probe, clear stale role
      if (result.status === 401 || result.status === 403) {
        currentRole = null;
        return { applied: true, role: currentRole };
      }
      return { applied: false, role: currentRole };
    },
    reset() {
      latestSeq += 1;
      lastAppliedSeq = latestSeq;
      currentRole = null;
    },
    getCurrentRole() {
      return currentRole;
    },
  };
}
