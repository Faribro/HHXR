import type { WhatsAppDataProvider } from "./tools/registry.ts";

export const WA_READ_CACHE_TTL_MS = 120_000; // 2 minutes

interface CachedEntry<T> {
  value: T;
  fetchedAtMs: number;
}

/**
 * Lightweight 120-second in-memory read cache wrapping aggregate read-only methods
 * so multi-turn WhatsApp follow-ups avoid re-fetching Google Sheets.
 * Cleared immediately whenever `invalidateStateCache` is called after a live write.
 */
export function wrapWithReadCache(
  inner: WhatsAppDataProvider,
  ttlMs = WA_READ_CACHE_TTL_MS,
  nowMs: () => number = () => Date.now()
): WhatsAppDataProvider {
  let nationalCache: CachedEntry<Awaited<ReturnType<WhatsAppDataProvider["getNationalCascade"]>>> | null = null;
  let statesCache: CachedEntry<Awaited<ReturnType<WhatsAppDataProvider["getAllStatesSummary"]>>> | null = null;
  let visionCache: CachedEntry<Awaited<ReturnType<WhatsAppDataProvider["getMissingVisionFiles"]>>> | null = null;

  const isFresh = (entry: CachedEntry<unknown> | null): boolean =>
    Boolean(entry && nowMs() - entry.fetchedAtMs < ttlMs);

  const clearAll = () => {
    nationalCache = null;
    statesCache = null;
    visionCache = null;
  };

  return {
    ...inner,
    async getNationalCascade() {
      if (isFresh(nationalCache)) return nationalCache!.value;
      const value = await inner.getNationalCascade();
      nationalCache = { value, fetchedAtMs: nowMs() };
      return value;
    },
    async getAllStatesSummary() {
      if (isFresh(statesCache)) return statesCache!.value;
      const value = await inner.getAllStatesSummary();
      statesCache = { value, fetchedAtMs: nowMs() };
      return value;
    },
    async getMissingVisionFiles() {
      if (isFresh(visionCache)) return visionCache!.value;
      const value = await inner.getMissingVisionFiles();
      visionCache = { value, fetchedAtMs: nowMs() };
      return value;
    },
    async invalidateStateCache(stateCode: string) {
      clearAll();
      if (inner.invalidateStateCache) {
        await inner.invalidateStateCache(stateCode);
      }
    },
  };
}
