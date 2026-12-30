import { handle, json, readBody } from "@/lib/api";
import { query } from "@/lib/db";
import { requestOwner } from "@/lib/owner";
import { chatClearSchema } from "@/lib/schemas";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    const { jobId = null } = await readBody(request, chatClearSchema);
    await query("DELETE FROM chat_messages WHERE owner_id=$1 AND job_id IS NOT DISTINCT FROM $2::uuid", [owner, jobId]);
    return json({ ok: true });
  });
}
