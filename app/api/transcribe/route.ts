import { ApiError, handle, json, requireSameOrigin } from "@/lib/api";
import { generateJson } from "@/lib/gemini";
import { requestOwner, spend } from "@/lib/owner";
import { transcribePrompt } from "@/lib/prompts/route";
import { transcriptSchema } from "@/lib/schemas";
export const runtime = "nodejs";
export const maxDuration = 120;
const MAX_BYTES = 4 * 1024 * 1024; // About two minutes of 16 kHz mono WAV.

/** Turns a recorded voice message into text. The recording is not stored. */
export async function POST(request: Request) {
  return handle(async () => {
    requireSameOrigin(request);
    const owner = requestOwner(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 10_000) throw new ApiError(413, "Keep voice messages under two minutes.");
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "No recording received.");
    if (file.size > MAX_BYTES) throw new ApiError(413, "Keep voice messages under two minutes.");
    const audio = Buffer.from(await file.arrayBuffer());
    if (audio.toString("latin1", 0, 4) !== "RIFF" || audio.toString("latin1", 8, 12) !== "WAVE") throw new ApiError(415, "The recording must be a WAV file.");
    await spend(owner);
    const { text } = await generateJson({ system: transcribePrompt, input: { task: "transcribe" }, audio: { mimeType: "audio/wav", data: audio.toString("base64") }, schema: transcriptSchema });
    if (!text) throw new ApiError(422, "I couldn't hear any words. Check your microphone and try again.");
    return json({ text });
  });
}
