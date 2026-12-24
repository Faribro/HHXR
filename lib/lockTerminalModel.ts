import type {
  AllowedDesignationCode,
  DesignationOption,
  PublicStateLockOption,
} from "./accessCodesService.ts";

export const DEFAULT_DESIGNATION_CODE: AllowedDesignationCode = "SPM";

export const ROLE_ALLOWED_CODES: ReadonlyArray<AllowedDesignationCode> = [
  "PM",
  "SPM",
  "ME",
];

export function isPmDesignation(code: string): boolean {
  return code.trim().toUpperCase() === "PM";
}

/**
 * Returns only STATE_WORKSPACE rows (excludes ALL / PM_CONSOLIDATED),
 * sorted alphabetically A→Z by stateName.
 */
export function getWorkspaceStates(
  states: readonly PublicStateLockOption[]
): PublicStateLockOption[] {
  return states
    .filter((s) => s.accessScope === "STATE_WORKSPACE" && s.stateCode !== "ALL")
    .slice()
    .sort((a, b) => a.stateName.localeCompare(b.stateName));
}

/**
 * Case-insensitive substring filter matching both stateName and stateCode.
 */
export function filterWorkspaceStates(
  states: readonly PublicStateLockOption[],
  query: string
): PublicStateLockOption[] {
  const workspace = getWorkspaceStates(states);
  const q = query.trim().toLowerCase();
  if (!q) return workspace;
  return workspace.filter(
    (s) =>
      s.stateName.toLowerCase().includes(q) ||
      s.stateCode.toLowerCase().includes(q)
  );
}

/**
 * Filters designations to strictly PM, SPM, ME in a consistent order.
 */
export function getRoleDesignations(
  designations: readonly DesignationOption[]
): DesignationOption[] {
  const filtered = designations.filter((d) =>
    ROLE_ALLOWED_CODES.includes(d.code)
  );
  if (filtered.length > 0) return filtered;
  return [
    { code: "PM", label: "Project Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
    { code: "SPM", label: "State Programme Manager (SPM)", defaultScope: "STATE_WORKSPACE" },
    { code: "ME", label: "M&E Officer (ME)", defaultScope: "STATE_WORKSPACE" },
  ];
}
