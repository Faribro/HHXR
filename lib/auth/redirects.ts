/**
 * Safe relative same-origin redirect validator (`HHXR/lib/auth/redirects.ts`).
 * Blocks protocol-relative (`//evil.com`), backslash (`/\evil.com`), scheme URLs (`https://...`),
 * control characters, and empty values.
 */
export function sanitizeRelativeRedirectPath(
  raw: string | null | undefined,
  fallback = "/dashboard/pm"
): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//")) return fallback;
  if (trimmed.includes("\\")) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;
  return trimmed;
}
