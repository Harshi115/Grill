import { z } from "zod";
import { retryJsonPrompt } from "./prompts/retry-json";

export class ModelError extends Error {}

type GenerateOptions<T> = {
  system: string; input: unknown; schema: z.ZodType<T, z.ZodTypeDef, unknown>; validate?: (result: T) => void;
};
type Candidate = { content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string };
type GeminiResponse = { candidates?: Candidate[] };

// Overload errors are usually brief, so wait and try again before giving up.
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  for (const delay of [1500, 4000]) {
    const response = await fetch(url, init);
    if (response.status !== 503) return response;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  return fetch(url, init);
}

export async function generateJson<T>({ system, input, schema, validate }: GenerateOptions<T>): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ModelError("Set GEMINI_API_KEY on the server.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new ModelError("Invalid GEMINI_MODEL configuration.");
  for (let attempt = 0; attempt < 2; attempt++) {
    let result: GeminiResponse;
    try {
      const response = await fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [
            { text: JSON.stringify(input) },
            ...(attempt ? [{ text: retryJsonPrompt }] : [])
          ] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 16384 }
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(45_000)
      });
      if (response.status === 503) throw new ModelError("The AI service is busy right now. Please try again in a minute.");
      if (response.status === 429) throw new ModelError("The AI usage limit has been reached. Please try again later.");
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
