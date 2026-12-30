import { ApiError, handle, json, readBody, requireId } from "@/lib/api";
import { getJob } from "@/lib/data";
import { transaction } from "@/lib/db";
import { requestOwner } from "@/lib/owner";
import { createCvSchema } from "@/lib/schemas";
import type { Cv } from "@/lib/types";
export const runtime = "nodejs";

/** Saves a new CV version and links it to this job. Earlier versions are kept. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const owner = requestOwner(request);
    const id = requireId((await params).id);
    const { name, content } = await readBody(request, createCvSchema);
    if (!await getJob(id, owner)) throw new ApiError(404, "Job not found.");
    const cv = await transaction(async client => {
      const [row] = (await client.query<Cv>("INSERT INTO cvs(name,content,owner_id) VALUES ($1,$2,$3) RETURNING *", [name, content, owner])).rows;
      await client.query("UPDATE jobs SET cv_id=$2 WHERE id=$1", [id, row.id]);
      return row;
    });
    return json(cv, 201);
  });
}
