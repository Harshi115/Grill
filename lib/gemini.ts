import { z } from "zod";
import { FieldError } from "./field-error";
import { retryJsonPrompt } from "./prompts/retry-json";

export class ModelError extends Error {}

type GenerateOptions<T> = {
  system: string; input: unknown; audio?: { mimeType: string; data: string }; schema: z.ZodType<T, z.ZodTypeDef, unknown>; /** Throws when the content is unusable. It may return a repaired result. */ validate?: (result: T) => T | void;
};
type Candidate = { content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string };
type GeminiResponse = { candidates?: Candidate[] };

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Overload errors and short per-minute limits pass by themselves, so wait for them before giving up.
async function fetchWithRetry(url: string, init: () => RequestInit): Promise<Response> {
  for (const delay of [1500, 4000]) {
    const response = await fetch(url, init());
    if (response.status === 429) {
      const detail = await response.text();
      const seconds = Math.ceil(Number(detail.match(/"retryDelay":\s*"([\d.]+)s"/)?.[1] ?? 60));
      if (/PerDay/i.test(detail)) throw new ModelError("Today's AI quota is used up. Please come back tomorrow.");
      if (seconds > 20) throw new ModelError(`Too many messages at once. Please try again in ${seconds} seconds.`);
      await pause(seconds * 1000 + 500);
    } else if (response.status === 503) await pause(delay);
    else return response;
  }
  return fetch(url, init());
}

/** Accepts JSON wrapped in Markdown, extra words or a one-item list. */
function readJson(raw: string): unknown {
  let data: unknown;
  try { data = JSON.parse(raw); } catch (error) {
    const from = raw.indexOf("{"), to = raw.lastIndexOf("}");
    if (from < 0 || to < from) throw error;
    data = JSON.parse(raw.slice(from, to + 1));
  }
  return Array.isArray(data) && data.length === 1 ? data[0] : data;
}
const show = (value: unknown) => { const s = value === undefined ? "nothing" : typeof value === "string" ? `“${value}”` : JSON.stringify(value); return s.length > 160 ? `${s.slice(0, 160)}…` : s; };
/** Says which field failed, why, and what the model returned there. */
function explain(error: unknown, data: unknown, raw: string): string[] {
  if (error instanceof z.ZodError) return error.issues.slice(0, 4).map(i =>
    `Field “${i.path.join(".") || "reply"}”: ${i.message}. It returned ${show(i.path.reduce<unknown>((v, k) => (v as Record<string | number, unknown> | undefined)?.[k], data))}`);
  if (error instanceof FieldError) return [`Field “${error.field}”: ${error.message}. It returned ${show(error.returned)}`];
  return [`The whole reply: ${error instanceof SyntaxError ? "not valid JSON" : error instanceof Error ? error.message : "unusable"}. It returned ${show(raw)}`];
}

export async function generateJson<T>({ system, input, audio, schema, validate }: GenerateOptions<T>): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ModelError("Set GEMINI_API_KEY on the server.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new ModelError("Invalid GEMINI_MODEL configuration.");
  const first = { role: "user", parts: [{ text: JSON.stringify(input) }, ...(audio ? [{ inlineData: audio }] : [])] as object[] };
  let contents = [first];
  for (let attempt = 0; attempt < 2; attempt++) {
    let result: GeminiResponse;
    try {
      const response = await fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, () => ({
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 16384 }
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(45_000)
      }));
      if (response.status === 503) throw new ModelError("The AI service is busy right now. Please try again in a minute.");
      if (response.status === 429) throw new ModelError("Too many messages at once. Please try again in a minute.");
      if (!response.ok) throw new ModelError(`Gemini returned HTTP ${response.status}. Check your key, model availability and quota.`);
      result = await response.json() as GeminiResponse;
    } catch (error) {
      if (error instanceof ModelError) throw error;
      throw new ModelError("Gemini could not be reached. Please try again.");
    }
    const candidate = result.candidates?.[0];
    const raw = candidate?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? "").join("") ?? "";
    const cutOff = !!candidate?.finishReason && candidate.finishReason !== "STOP";
    let data: unknown;
    try {
      if (cutOff) throw new Error(`it stopped early (${candidate.finishReason}), so keep it shorter`);
      data = readJson(raw);
      const parsed = schema.parse(data);
      return validate?.(parsed) ?? parsed;
    } catch (error) {
      const problems = explain(error, data, raw);
      if (attempt === 1) throw new ModelError(`The AI’s reply failed a check twice. ${problems.join(". ")}. Please try again.`);
      // The second try sees its own reply and exactly what was wrong with it. Half a reply is not worth sending back.
      const fix = { text: retryJsonPrompt(problems) };
      contents = raw && !cutOff ? [first, { role: "model", parts: [{ text: raw }] }, { role: "user", parts: [fix] }] : [{ ...first, parts: [...first.parts, fix] }];
    }
  }
  throw new ModelError("Gemini did not return a valid response.");
}
