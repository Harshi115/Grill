import { handle, json, readBody } from "@/lib/api";
import { query } from "@/lib/db";
import { voiceSampleSchema } from "@/lib/schemas";
import type { VoiceSample } from "@/lib/types";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    const { content } = await readBody(request, voiceSampleSchema);
    const [sample] = await query<VoiceSample>(
      "INSERT INTO voice_samples(content, owner_id) VALUES ($1, $2) RETURNING *", [content, owner]);
    return json(sample, 201);
  });
}
