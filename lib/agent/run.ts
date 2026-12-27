import { google } from "@ai-sdk/google";
import { isStepCount, streamText, tool, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import type * as z from "zod";
import type { User } from "../auth";
import { isAffirmative } from "../services/guardrails";
import { runTool, TOOLS } from "../tools";
import { systemPrompt } from "./prompt";

export type AgentEvent =
  | { t: "text"; text: string }
  | { t: "tool"; id: string; name: string; input: unknown }
  | { t: "result"; id: string; name: string; output: unknown }
  | { t: "error"; message: string }
  | { t: "done"; messages: ModelMessage[]; usage: { inputTokens: number; outputTokens: number }; steps: number };

export const MODEL = () => process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

/** Turns our tool registry into AI SDK tools. place_order gets an extra code gate (rule M4 + M5). */
function buildTools(user: User, userText: string, onCall: () => void) {
  const out: ToolSet = {};
  for (const t of TOOLS) {
    out[t.name] = tool({
      description: t.description,
      inputSchema: t.input as z.ZodType<Record<string, unknown>>,
      execute: async (input: Record<string, unknown>) => {
        onCall();
        const args = { ...input };
        if (t.name === "place_order" && !isAffirmative(userText)) {
          // The model may only place an order if the user's latest message is a clear "yes".
          return { ok: false, error_code: "USER_CONFIRMATION_MISSING",
            message: "The user's latest message is not a clear yes. Show the preview and ask 'Shall I place this order? (yes/no)'." };
        }
        return (await runTool(user, t.name, args)).result;
      },
    });
  }
  return out;
}

export async function* agentEvents(user: User, history: ModelMessage[], message: string, model?: LanguageModel): AsyncGenerator<AgentEvent> {
  let toolCalls = 0;
  const result = streamText({
    model: model ?? google(MODEL()),
    instructions: systemPrompt(user),
    messages: [...history, { role: "user", content: message }],
    tools: buildTools(user, message, () => { toolCalls++; }),
    stopWhen: isStepCount(8),
  });
  for await (const part of result.fullStream) {
    if (part.type === "text-delta") yield { t: "text", text: part.text };
    else if (part.type === "tool-call") yield { t: "tool", id: part.toolCallId, name: part.toolName, input: part.input };
    else if (part.type === "tool-result") yield { t: "result", id: part.toolCallId, name: part.toolName, output: part.output };
    else if (part.type === "tool-error") yield { t: "error", message: `Tool ${part.toolName} failed` };
    else if (part.type === "error") yield { t: "error", message: String((part.error as Error)?.message ?? part.error) };
  }
  const [response, usage, steps] = await Promise.all([result.response, result.totalUsage, result.steps]);
  yield {
    t: "done", messages: response.messages,
    usage: { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 },
    steps: steps.length || toolCalls,
  };
}
