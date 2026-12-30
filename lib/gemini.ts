import { z } from "zod";
import { retryJsonPrompt } from "./prompts/retry-json";

export class ModelError extends Error {}

type GenerateOptions<T> = {
  system: string; input: unknown; audio?: { mimeType: string; data: string }; schema: z.ZodType<T, z.ZodTypeDef, unknown>; validate?: (result: T) => void;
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

export async function generateJson<T>({ system, input, audio, schema, validate }: GenerateOptions<T>): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ModelError("Set GEMINI_API_KEY on the server.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new ModelError("Invalid GEMINI_MODEL configuration.");
  for (let attempt = 0; attempt < 2; attempt++) {
    let result: GeminiResponse;
    try {
      const response = await fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, () => ({
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [
            { text: JSON.stringify(input) },
            ...(audio ? [{ inlineData: audio }] : []),
            ...(attempt ? [{ text: retryJsonPrompt }] : [])
          ] }],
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
    try {
      const candidate = result.candidates?.[0];
      if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new Error("Incomplete model response");
      const raw = candidate?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? "").join("") ?? "";
      const parsed = schema.parse(JSON.parse(raw));
      validate?.(parsed);
      return parsed;
    } catch {
      if (attempt === 1) throw new ModelError("Gemini returned invalid or unsupported JSON twice. Please try again.");
    }
  }
  throw new ModelError("Gemini did not return a valid response.");
}
