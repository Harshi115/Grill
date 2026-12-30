import { ApiError } from "./api";
import { generateJson } from "./gemini";
import { spend } from "./owner";
import { transcribePrompt } from "./prompts/route";
import { transcriptSchema } from "./schemas";
import type { Speech } from "./types";

/** Turns a recording into text, and measures pace and filler words. The recording is not stored. */
export async function transcribe(owner: string, audio: Buffer, mimeType: string, seconds: number): Promise<{ text: string; speech: Speech }> {
  await spend(owner);
  const { text, fillers } = await generateJson({ system: transcribePrompt, input: { task: "transcribe" }, audio: { mimeType, data: audio.toString("base64") }, schema: transcriptSchema });
  if (!text) throw new ApiError(422, "I couldn't hear any words. Check your microphone and try again.");
  return { text, speech: { seconds: Math.round(seconds), words: text.split(/\s+/).length, fillers: fillers.filter(f => f.count > 0) } };
}
