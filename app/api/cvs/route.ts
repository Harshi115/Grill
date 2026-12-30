import { handle, json, readBody } from "@/lib/api";
import { query } from "@/lib/db";
import { createCvSchema } from "@/lib/schemas";
import type { Cv } from "@/lib/types";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    const { name, content } = await readBody(request, createCvSchema);
    const [cv] = await query<Cv>(
      "INSERT INTO cvs(name, content, owner_id) VALUES ($1, $2, $3) RETURNING *", [name, content, owner]);
    return json(cv, 201);
  });
}
