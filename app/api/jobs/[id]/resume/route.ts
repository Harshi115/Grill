import { ApiError, handle, json, requireId, requireSameOrigin } from "@/lib/api";
import { getCv, getJob } from "@/lib/data";
import { query } from "@/lib/db";
import { jobKeywords } from "@/lib/keywords";
import { requestOwner, spend } from "@/lib/owner";
import { optimizeResume } from "@/lib/resume";
import type { ResumeVersion } from "@/lib/types";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    requireSameOrigin(request);
    const owner = requestOwner(request);
    const id = requireId((await params).id);
    const job = await getJob(id, owner);
    if (!job) throw new ApiError(404, "Job not found.");
    const cv = await getCv(job.cv_id, owner);
    if (!cv) throw new ApiError(404, "CV not found.");
    await spend(owner, job.keywords ? 1 : 2);
    const keywords = await jobKeywords(job);
    const { content, notes } = await optimizeResume(cv.content, { title: job.title, description: job.description, keywords });
    const [saved] = await query<ResumeVersion>(
      "INSERT INTO resume_versions(job_id,cv_id,content,notes) VALUES ($1,$2,$3,$4::jsonb) RETURNING *",
      [id, cv.id, content, JSON.stringify(notes)]);
    return json(saved, 201);
  });
}
