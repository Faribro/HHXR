import {
  hydrateGoogleSlidesTemplate,
  PDF_MIME_TYPE,
  PPTX_MIME_TYPE,
  type DeckExportFormat,
} from "./googleSlidesHydrator.ts";
import {
  aggregateDeckMetrics,
  assertZeroPiiDeck,
  buildExecutivePptx,
  type DeckType,
  type ExecutiveDeckSpec,
} from "./pptxBuilder.ts";

export interface GeneratedDeckResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  format: DeckExportFormat;
  engine: "google-slides" | "pptxgenjs";
  slideCount: number;
  byteLength: number;
  durationMs: number;
}

export async function generateExecutiveDeck(
  spec: ExecutiveDeckSpec & {
    format?: DeckExportFormat;
    delivery?: "chat" | "email";
    templateIdOverride?: string;
    outputFolderIdOverride?: string;
  }
): Promise<GeneratedDeckResult> {
  const start = Date.now();
  const nowMs = spec.nowMs ?? Date.now();
  const format: DeckExportFormat = spec.format === "pdf" ? "pdf" : "pptx";
  const deckType: DeckType = spec.deckType || "hhxr_executive";

  const templateId = (
    spec.templateIdOverride ||
    (deckType === "national_review"
      ? process.env.POCS_NATIONAL_SLIDES_TEMPLATE_ID
      : process.env.HHXR_SLIDES_TEMPLATE_ID) ||
    ""
  ).trim();
  const outputFolderId = (
    spec.outputFolderIdOverride ||
    process.env.HHXR_SLIDES_OUTPUT_FOLDER_ID ||
    ""
  ).trim();

  let engine: "google-slides" | "pptxgenjs" = "pptxgenjs";
  let buffer: Buffer;
  let mimeType: string;
  let filename: string;
  let slideCount = 6;

  if (templateId) {
    try {
      const agg = aggregateDeckMetrics(spec);
      assertZeroPiiDeck(Object.values(agg.tokens));
      const scopeSlug = spec.scopeStates.length === 8 ? "National" : spec.scopeStates.join("_");
      const datePart = new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const title = `SAMADHAAN_${deckType}_${scopeSlug}_${datePart}`;
      const hydrated = await hydrateGoogleSlidesTemplate({
        templateId,
        outputFolderId: outputFolderId || undefined,
        title,
        format,
        tokens: agg.tokens,
      });
      engine = "google-slides";
      buffer = hydrated.buffer;
      mimeType = format === "pdf" ? PDF_MIME_TYPE : PPTX_MIME_TYPE;
      filename = `${title}.${format}`;
    } catch {
      // Seamless fallback to native pure-JS pptxgenjs deck builder
      const built = await buildExecutivePptx(spec);
      engine = "pptxgenjs";
      buffer = built.buffer;
      mimeType = built.mimeType;
      filename = built.filename;
      slideCount = built.slideCount;
    }
  } else {
    const built = await buildExecutivePptx(spec);
    engine = "pptxgenjs";
    buffer = built.buffer;
    mimeType = built.mimeType;
    filename = built.filename;
    slideCount = built.slideCount;
  }

  const durationMs = Math.max(0, Date.now() - start);
  console.log(
    JSON.stringify({
      event: "hhxr_deck_export",
      timestamp: new Date(nowMs).toISOString(),
      engine,
      deckType,
      format,
      statesCount: spec.scopeStates.length,
      slideCount,
      bytes: buffer.byteLength,
      durationMs,
      delivery: spec.delivery || "chat",
    })
  );

  return {
    buffer,
    filename,
    mimeType,
    format,
    engine,
    slideCount,
    byteLength: buffer.byteLength,
    durationMs,
  };
}
