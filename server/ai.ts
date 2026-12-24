/** Talks to OpenRouter. The default models cost nothing; set OPENROUTER_MODEL to use another one. */
import { ApiError } from "./errors.js";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type Tool = { type: "function"; function: { name: string; description: string; parameters: unknown } };

export const aiReady = () => Boolean(process.env.OPENROUTER_API_KEY);

/** Free models that answer under our "don't train on this" rule. If the first is busy, OpenRouter tries the next. */
const FREE_MODELS = ["recursive/flint-v1.1:free", "z-ai/glm-5.3:free", "google/gemma-4-31b-it:free"];
/** Free models can need a minute or more; the function itself stops at 120 seconds (vercel.json). */
const TOTAL_MS = 105_000;

type Reply = { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]; error?: { message?: string } };

/** One answer. Free models are often busy, so a failed attempt is repeated once: every attempt counts towards the free daily limit. */
export async function complete(messages: Message[], tools: Tool[] = [], useTools = true) {
  if (!aiReady()) throw new ApiError(503, "The AI assistant is not set up yet");
  const end = Date.now() + TOTAL_MS;
  for (let attempt = 0; attempt < 2 && end - Date.now() > 4000; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 3000 * attempt));
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal: AbortSignal.timeout(end - Date.now()),
        headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          models: process.env.OPENROUTER_MODEL ? [process.env.OPENROUTER_MODEL] : FREE_MODELS,
          // Thinking is hidden from the answer but costs time.
          reasoning: { effort: "low", exclude: true },
          messages, max_tokens: 2500, temperature: 0.2,
          ...(tools.length ? { tools, tool_choice: useTools ? "auto" : "none" } : {}),
          // Only providers that don't keep or train on what they receive.
          provider: { data_collection: "deny" },
        }),
      });
      const data = (await res.json().catch(() => null)) as Reply | null;
      const problem = data?.error?.message ?? "";
      if (res.status === 429 && /per.day/i.test(problem)) throw new ApiError(429, "Today's free AI requests are used up. They start again tomorrow.");
      if (res.status === 401 || res.status === 402) throw new ApiError(503, "The AI key was refused. Check OPENROUTER_API_KEY.");
      const message = data?.choices?.[0]?.message;
      const text = (message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      const calls = useTools ? (message?.tool_calls ?? []).filter((c) => c?.function?.name).slice(0, 6) : [];
      if (res.ok && (text || calls.length)) return { text, calls };
      console.warn("[ai]", res.status, problem || "empty answer");
    } catch (error) {
      if (error instanceof ApiError) throw error;
      console.warn("[ai]", error instanceof Error ? error.name : "failed");
    }
  }
  throw new ApiError(503, "The free AI models are busy. Please try again in a minute.");
}
