import {
  META_LIMITS,
  sanitizeWhatsAppText,
  type OutboundWhatsAppMessage,
} from "./client.ts";
import {
  buildHumanGreetingText,
  GREETING_FRESH_GAP_MS,
} from "./intentGateway.ts";
import type { WaBindingRecord, WaConversationTurn } from "./store.ts";

/**
 * Pass 56 Opening Greeting Starter Menu:
 * Attaches 3 role-aware starter buttons ONLY on the opening greeting of a fresh
 * session or new day (>4 hours since last turn). Mid-conversation greetings stay
 * clean 0-button plain text so buttons never spam the chat.
 */
export function buildStarterGreetingMessage(
  user: WaBindingRecord,
  userText: string,
  history: readonly WaConversationTurn[],
  nowMs: number
): OutboundWhatsAppMessage {
  const lastTurn = history.length > 0 ? history[history.length - 1] : undefined;
  const isFreshSession =
    !lastTurn || nowMs - lastTurn.timestamp > GREETING_FRESH_GAP_MS;

  const body = sanitizeWhatsAppText(
    buildHumanGreetingText(userText, nowMs, isFreshSession)
  );

  if (!isFreshSession) {
    return { kind: "text", body };
  }

  if (user.role === "PM") {
    return {
      kind: "buttons",
      body,
      buttons: [
        { id: "menu:states", title: "8-State Rank" },
        { id: "menu:pending", title: "Pending Backlog" },
        { id: "menu:missing", title: "Missing Files" },
      ],
    };
  }

  const primaryState = (user.states[0] || "State").toUpperCase();
  return {
    kind: "buttons",
    body,
    buttons: user.canWriteSheets
      ? [
          { id: "linelist:open", title: "Update Cases" },
          { id: "menu:state_detail", title: `${primaryState} Summary`.slice(0, 20) },
          { id: "menu:pending", title: "Pending Backlog" },
        ]
      : [
          { id: "menu:state_detail", title: `${primaryState} Summary`.slice(0, 20) },
          { id: "menu:pending", title: "Pending Backlog" },
          { id: "menu:due_list", title: "Due Cases" },
        ],
  };
}

/**
 * Pass 52C / 56 Conversational Default:
 * Normal conversational AI replies ALWAYS return clean 0-button plain text so chatting
 * feels like texting a real operations colleague rather than a menu bot.
 * Interactive buttons are reserved strictly for:
 *   1. Staged Sheet Writes (`Confirm & Save` / `Cancel` returned directly by tool executor)
 *   2. Fresh-session opening greeting / explicit menu (`START`, `menu`, `help`)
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
