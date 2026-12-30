import { ApiError, handle, json, requireSameOrigin } from "@/lib/api";
import { requestOwner } from "@/lib/owner";
import { transcribe } from "@/lib/voice";
export const runtime = "nodejs";
export const maxDuration = 120;
const MAX_BYTES = 4 * 1024 * 1024; // About two minutes of 16 kHz mono WAV.

export async function POST(request: Request) {
  return handle(async () => {
    requireSameOrigin(request);
    const owner = await requestOwner(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 10_000) throw new ApiError(413, "Keep voice messages under two minutes.");
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "No recording received.");
    if (file.size > MAX_BYTES) throw new ApiError(413, "Keep voice messages under two minutes.");
    const audio = Buffer.from(await file.arrayBuffer());
    if (audio.toString("latin1", 0, 4) !== "RIFF" || audio.toString("latin1", 8, 12) !== "WAVE") throw new ApiError(415, "The recording must be a WAV file.");
    return json(await transcribe(owner, audio, "audio/wav", Math.max(0, audio.length - 44) / 32000));
  });
}
