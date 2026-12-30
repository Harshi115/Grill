import { randomUUID } from "node:crypto";
import { handle, json, readBody } from "@/lib/api";
import { workspaceCookie } from "@/lib/cookie";
import { transaction } from "@/lib/db";
import { requestOwner } from "@/lib/owner";
import { deleteBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";

/** Permanently deletes everything this visitor has saved. Usage counts stay so limits can't be reset. */
export async function POST(request: Request) {
  return handle(async () => {
    const owner = await requestOwner(request);
    await readBody(request, deleteBodySchema);
    await transaction(async client => {
      for (const table of ["workspaces", "chat_messages", "interviews", "stories", "applications", "group_members", "groups", "telegram_chats", "jobs", "cvs", "voice_samples", "accounts"]) {
        await client.query(`DELETE FROM ${table} WHERE owner_id=$1`, [owner]);
      }
    });
    // A fresh cookie, because the old one may have been a sign-in that no longer exists.
    const response = json({ ok: true });
    response.headers.set("Set-Cookie", workspaceCookie(request, randomUUID()));
    return response;
  });
}
