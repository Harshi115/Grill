import { handle, json, readBody } from "@/lib/api";
import { transaction } from "@/lib/db";
import { requestOwner } from "@/lib/owner";
import { deleteBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";

/** Permanently deletes everything this visitor has saved. Usage counts stay so limits can't be reset. */
export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    await readBody(request, deleteBodySchema);
    await transaction(async client => {
      for (const table of ["workspaces", "chat_messages", "jobs", "cvs", "voice_samples"]) {
        await client.query(`DELETE FROM ${table} WHERE owner_id=$1`, [owner]);
      }
    });
    return json({ ok: true });
  });
}
