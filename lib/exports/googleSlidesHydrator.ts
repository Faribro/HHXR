import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";

export type DeckExportFormat = "pptx" | "pdf";

export const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const PDF_MIME_TYPE = "application/pdf";

export interface SlidesHydrationInput {
  templateId: string;
  outputFolderId?: string;
  title: string;
  format: DeckExportFormat;
  tokens: Record<string, string>;
  chartObjectIds?: string[];
  fetchFn?: typeof fetch;
  getToken?: () => Promise<string>;
  timeoutMs?: number;
}

export interface SlidesHydrationResult {
  buffer: Buffer;
  mimeType: string;
  format: DeckExportFormat;
  copyId: string;
  cleanedUp: boolean;
  replacedTokenCount: number;
}

function collectTextFromSlidesJson(presentation: unknown): string {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.content === "string") {
      out.push(obj.content);
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === "object") walk(v);
    }
  };
  walk(presentation);
  return out.join("\n");
}

/**
 * Zero-SDK Google Slides Master Template Hydrator (Drive v3 + Slides v1 REST APIs).
 * Activates automatically when `HHXR_SLIDES_TEMPLATE_ID` or `POCS_NATIONAL_SLIDES_TEMPLATE_ID` is set.
 */
export async function hydrateGoogleSlidesTemplate(
  input: SlidesHydrationInput
): Promise<SlidesHydrationResult> {
  const fetchFn = input.fetchFn ?? fetch;
  const timeoutMs = input.timeoutMs ?? 20_000;
  const getToken =
    input.getToken ??
    (() =>
      getSharedDriveAccessToken([
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/presentations",
      ]));

  const accessToken = await getToken();
  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };

  // 1. Copy master template
  const copyBody: Record<string, unknown> = { name: input.title };
  if (input.outputFolderId?.trim()) {
    copyBody.parents = [input.outputFolderId.trim()];
  }
  const copyRes = await fetchFn(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(input.templateId.trim())}/copy?supportsAllDrives=true&fields=id`,
    {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(copyBody),
      signal: AbortSignal.timeout(timeoutMs),
    }
  );
  if (!copyRes.ok) {
    throw new Error(`Slides template copy HTTP ${copyRes.status}`);
  }
  const copyJson = (await copyRes.json()) as { id?: string };
  const copyId = String(copyJson.id || "").trim();
  if (!copyId) {
    throw new Error("Slides template copy returned empty file id");
  }

  let cleanedUp = false;
  try {
    // 2. Replace all {{TOKEN}} placeholders + optional refreshSheetsChart
    const requests: Array<Record<string, unknown>> = [];
    for (const [rawKey, value] of Object.entries(input.tokens)) {
      const tokenText = rawKey.startsWith("{{") ? rawKey : `{{${rawKey}}}`;
      requests.push({
        replaceAllText: {
          containsText: { text: tokenText, matchCase: true },
          replaceText: String(value ?? ""),
        },
      });
    }
    for (const chartId of input.chartObjectIds || []) {
      if (chartId.trim()) {
        requests.push({ refreshSheetsChart: { objectId: chartId.trim() } });
      }
    }

    if (requests.length > 0) {
      const updRes = await fetchFn(
        `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(copyId)}:batchUpdate`,
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ requests }),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );
      if (!updRes.ok) {
        throw new Error(`Slides batchUpdate HTTP ${updRes.status}`);
      }
    }

    // 3. Verify zero unresolved {{...}} tokens remain
    const getPresRes = await fetchFn(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(copyId)}`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (getPresRes.ok) {
      const presJson = await getPresRes.json();
      const extractedText = collectTextFromSlidesJson(presJson);
      const unresolved = extractedText.match(/\{\{[A-Z0-9_]+\}\}/g) || [];
      if (unresolved.length > 0) {
        throw new Error(`UNRESOLVED_SLIDES_TOKENS: ${[...new Set(unresolved)].slice(0, 6).join(", ")}`);
      }
    }

    // 4. Export as editable .pptx or .pdf
    const mimeType = input.format === "pdf" ? PDF_MIME_TYPE : PPTX_MIME_TYPE;
    const expRes = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(copyId)}/export?mimeType=${encodeURIComponent(mimeType)}`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!expRes.ok) {
      throw new Error(`Slides export HTTP ${expRes.status}`);
    }
    const buffer = Buffer.from(await expRes.arrayBuffer());
    return {
      buffer,
      mimeType,
      format: input.format,
      copyId,
      cleanedUp: false,
      replacedTokenCount: Object.keys(input.tokens).length,
    };
  } finally {
    // Delete temp copy when no output folder is configured so Drive stays clean
    if (!input.outputFolderId?.trim()) {
      const delRes = await fetchFn(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(copyId)}?supportsAllDrives=true`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(Math.min(timeoutMs, 10_000)),
        }
      ).catch(() => null);
      if (delRes && (delRes.ok || delRes.status === 204 || delRes.status === 404)) {
        cleanedUp = true;
      }
    }
  }
}
