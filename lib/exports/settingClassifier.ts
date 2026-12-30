import { normalizeGeoToken } from "../whatsapp/reconciliationEngine.ts";

export type FacilitySetting = "Prison" | "OCS" | "JH_CCI" | "DRC";

export const FACILITY_SETTINGS: readonly FacilitySetting[] = [
  "Prison",
  "OCS",
  "JH_CCI",
  "DRC",
] as const;

const PRISON_RE = /\b(jail|prison|borstal|correctional)\b/i;
const JH_CCI_RE =
  /\b(juvenile|juviline|cci|observation\s*home|special\s*home|children['’]?\s*home|child\s*care|bal\s*grih)\b/i;
const DRC_RE =
  /\b(ddrc|ddac|drc|de[\s-]*addiction|deaddiction|rehab|dac)\b/i;

/**
 * Classifies a live facility row into one of the 4 canonical P&OCS setting tabs
 * matching the reference workbook (`Prison`, `OCS`, `JH_CCI`, `DRC`).
 */
export function classifyFacilitySetting(
  facilityName: string | null | undefined,
  extraHint?: string | null
): FacilitySetting {
  const combined = `${String(facilityName || "")} ${String(extraHint || "")}`
    .replace(/\s+/g, " ")
    .trim();
  if (!combined) return "OCS";
  if (PRISON_RE.test(combined)) return "Prison";
  if (JH_CCI_RE.test(combined)) return "JH_CCI";
  if (DRC_RE.test(combined)) return "DRC";
  return "OCS";
}

/**
 * Deterministically normalizes dirty district/facility display names while
 * keeping underlying patient counts untouched:
 * - `Gir-Somnath` -> `Gir Somnath`
 * - `Juviline` -> `Juvenile`
 * - `Ddrc Ddac Pvt Dac` -> `DDRC / DDAC`
 * - `Juvenile Homes & Cci` -> `Juvenile Homes & CCI`
 */
export function normalizeSettingDisplayName(raw: string | null | undefined): string {
  const base = normalizeGeoToken(String(raw || ""));
  if (!base) return "Unspecified";

  let out = base
    .replace(/\bjuviline\b/gi, "juvenile")
    .split(" ")
    .map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");

  out = out
    .replace(/\bDdrc\s+Ddac(?:\s+Pvt\s+Dac)?\b/gi, "DDRC / DDAC")
    .replace(/\bDdrc\b/gi, "DDRC")
    .replace(/\bDdac\b/gi, "DDAC")
    .replace(/\bDrc\b/gi, "DRC")
    .replace(/\bCci\b/gi, "CCI")
    .replace(/\bOcs\b/gi, "OCS")
    .replace(/\bJh\b/gi, "JH")
    .replace(/\bTb\b/gi, "TB")
    .replace(/\bDac\b/gi, "DAC")
    .replace(/\s+/g, " ")
    .trim();

  return out || "Unspecified";
}
