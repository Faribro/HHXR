import {
  META_LIMITS,
  type OutboundWhatsAppMessage,
  type WhatsAppReplyButton,
} from "./client.ts";
import type { WaBindingRecord } from "./store.ts";

function clampBtn(id: string, title: string): WhatsAppReplyButton {
  const cleanTitle = title.trim();
  return {
    id: id.trim().slice(0, META_LIMITS.buttonIdMax),
    title:
      cleanTitle.length > META_LIMITS.buttonTitleMax
        ? cleanTitle.slice(0, META_LIMITS.buttonTitleMax - 1).trimEnd() + "…"
        : cleanTitle,
  };
}

/**
 * Deterministically attaches up to 3 contextual 1-tap follow-up chips beneath a
 * natural-language text/voice/photo answer (conserving LLM calls on follow-ups).
 */
export function attachSmartFollowUpChips(
  user: WaBindingRecord,
  answerText: string,
  toolsExecuted: readonly string[]
): OutboundWhatsAppMessage {
  const cleanBody = answerText.trim();
  const safeBody =
    cleanBody.length > META_LIMITS.interactiveBodyMax
      ? cleanBody.slice(0, META_LIMITS.interactiveBodyMax - 1).trimEnd() + "…"
      : cleanBody;

  const set = new Set(toolsExecuted);
  let buttons: WhatsAppReplyButton[];

  if (user.role === "PM") {
    if (set.has("get_missing_vision_files")) {
      buttons = [
        clampBtn("menu:national", "National KPI"),
        clampBtn("menu:states", "8-State Rank"),
        clampBtn("menu:pending", "Pending Backlog"),
      ];
    } else if (set.has("get_state_breakdown")) {
      buttons = [
        clampBtn("menu:pending", "Pending Backlog"),
        clampBtn("menu:missing", "Missing Files"),
        clampBtn("menu:national", "National KPI"),
      ];
    } else {
      buttons = [
        clampBtn("menu:states", "8-State Rank"),
        clampBtn("menu:pending", "Pending Backlog"),
        clampBtn("menu:missing", "Missing Files"),
      ];
    }
  } else if (set.has("list_due_cases")) {
    buttons = [
      clampBtn(`state:${user.states[0] || "MH"}`, "State Summary"),
      clampBtn("due:test_result", "Due Results"),
      clampBtn("due:att_init", "Due ATT"),
    ];
  } else {
    buttons = [
      clampBtn("due:referral", "Referral Due"),
      clampBtn("due:test_result", "Due Results"),
      clampBtn(`state:${user.states[0] || "MH"}`, "State Summary"),
    ];
  }

  return {
    kind: "buttons",
    body: safeBody,
    buttons: buttons.slice(0, META_LIMITS.maxButtons),
  };
}
