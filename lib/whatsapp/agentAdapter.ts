import type { OutboundWhatsAppMessage } from "./client.ts";
import type { WaBindingRecord } from "./store.ts";

export interface AgentToolDescriptor {
  name: string;
  description: string;
  allowedRoles: readonly ("PM" | "SPM" | "ME")[];
  parametersSchema: Record<string, unknown>;
}

export type NaturalLanguageResult =
  | { kind: "tool_call"; toolName: string; args: Record<string, unknown> }
  | { kind: "clarification"; message: OutboundWhatsAppMessage }
  | { kind: "out_of_scope"; message: OutboundWhatsAppMessage };

/**
 * Phase-2 seam for `Qwen3-4B-Instruct-2507` (`llama-server --jinja --reasoning off`) or `vLLM`.
 * See `OpenAICompatibleAgentAdapter` in `./llmAgentAdapter.ts` for the full multi-turn tool loop.
 */
export interface NaturalLanguageAgentAdapter {
  interpretNaturalLanguage(
    user: WaBindingRecord,
    text: string,
    allowedTools: readonly AgentToolDescriptor[]
  ): Promise<NaturalLanguageResult>;
}

const OFF_TOPIC_RE =
  /\b(weather|cricket|movie|recipe|joke|poem|song|news|stock|crypto|translate|homework|essay)\b/i;

export class DeterministicFallbackAdapter implements NaturalLanguageAgentAdapter {
  async interpretNaturalLanguage(
    user: WaBindingRecord,
    text: string,
    _allowedTools: readonly AgentToolDescriptor[]
  ): Promise<NaturalLanguageResult> {
    if (OFF_TOPIC_RE.test(text)) {
      return {
        kind: "out_of_scope",
        message: {
          kind: "buttons",
          header: "SAMADHAAN HHXR Scope",
          body: "I can only assist with SAMADHAAN HHXR TB/HIV screening operations, backlog checks, and authorized follow-up updates.",
          buttons: [
            { id: "menu:home", title: "Open Menu" },
            { id: "menu:pending", title: "Pending Backlog" },
          ],
        },
      };
    }

    const hint =
      user.role === "PM"
        ? "Try 'summary', 'states', 'pending', 'missing', or tap Open Menu."
        : `Try 'summary', 'pending', 'case <ID>', or tap Open Menu for ${user.states.join(", ")}.`;

    return {
      kind: "clarification",
      message: {
        kind: "buttons",
        header: "SAMADHAAN HHXR",
        body: `I didn't recognize that command.\n${hint}`,
        buttons: [
          { id: "menu:home", title: "Open Menu" },
          { id: "menu:pending", title: "Pending Backlog" },
        ],
      },
    };
  }
}
