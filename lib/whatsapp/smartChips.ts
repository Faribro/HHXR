import {
  META_LIMITS,
  sanitizeWhatsAppText,
  type OutboundWhatsAppMessage,
} from "./client.ts";
import type { WaBindingRecord } from "./store.ts";

/**
 * Pass 52C Conversational Default:
 * Normal conversational AI replies ALWAYS return clean 0-button plain text so chatting
 * feels like texting a real operations colleague rather than a menu bot.
 * Interactive buttons are reserved strictly for:
 *   1. Staged Sheet Writes (`Confirm & Save` / `Cancel` returned directly by tool executor)
 *   2. Explicit menu / onboarding (`START`, `menu`, `help`, deterministic menu taps)
 *   3. Error / timeout fallback (`buildFallbackMessage`)
 */
export function attachSmartFollowUpChips(
  _user: WaBindingRecord,
  answerText: string,
  _toolsExecuted: readonly string[],
  _contextStateCode?: string | null
): OutboundWhatsAppMessage {
  const cleanBody = sanitizeWhatsAppText(answerText);
  const safeTextBody =
    cleanBody.length > META_LIMITS.textBodyMax
      ? cleanBody.slice(0, META_LIMITS.textBodyMax - 1).trimEnd() + "…"
      : cleanBody;

  return { kind: "text", body: safeTextBody };
}
