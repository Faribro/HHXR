import { evaluateAuthorizedScope, type SessionLike } from "./auth/authorization.ts";

export interface StateMapNode {
  code: string;
  name: string;
  /** Normalized 2D coordinates on a 100×100 India viewport */
  x: number;
  y: number;
  screened: number;
  pending: number;
  diagnosed: number;
  accentHex: string;
}

export const HHXR_STATE_COORDS: Readonly<
  Record<string, { name: string; x: number; y: number; accentHex: string }>
> = {
  JK: { name: "Jammu & Kashmir", x: 34, y: 16, accentHex: "#0284C7" },
  UK: { name: "Uttarakhand", x: 46, y: 29, accentHex: "#0D9488" },
  GJ: { name: "Gujarat", x: 22, y: 50, accentHex: "#D97706" },
  MP: { name: "Madhya Pradesh", x: 42, y: 49, accentHex: "#1E3A8A" },
  MH: { name: "Maharashtra", x: 32, y: 65, accentHex: "#7C3AED" },
  GA: { name: "Goa", x: 27, y: 74, accentHex: "#059669" },
  MN: { name: "Manipur", x: 84, y: 44, accentHex: "#E11D48" },
  MZ: { name: "Mizoram", x: 81, y: 52, accentHex: "#EA580C" },
};

export interface RawStateSummaryLike {
  stateCode: string;
  stateName: string;
  screened: number;
  pendingFollowUp: number;
  diagnosedTotal: number;
}

/**
 * Filters 3D map state nodes strictly to the authenticated session's scope.
 * - PM: all 8 states
 * - SPM / ME: strictly `token.states`
 * - Unauthenticated / unapproved: empty list
 */
export function filterMapStatesForSession(
  rows: readonly RawStateSummaryLike[],
  session: SessionLike | null | undefined
): StateMapNode[] {
  const baseCheck = evaluateAuthorizedScope(session);
  if (!baseCheck.ok) return [];

  const nodes: StateMapNode[] = [];
  for (const row of rows) {
    const code = row.stateCode.trim().toUpperCase();
    const coord = HHXR_STATE_COORDS[code];
    if (!coord) continue;
    const stateCheck = evaluateAuthorizedScope(session, { state: code });
    if (!stateCheck.ok) continue;

    nodes.push({
      code,
      name: row.stateName || coord.name,
      x: coord.x,
      y: coord.y,
      screened: row.screened || 0,
      pending: row.pendingFollowUp || 0,
      diagnosed: row.diagnosedTotal || 0,
      accentHex: coord.accentHex,
    });
  }

  return nodes.sort((a, b) => a.code.localeCompare(b.code));
}
