import { ApiError, handle, json, requireId, requireSameOrigin } from "@/lib/api";
import { buildReport, checkResume, matchKeywords, resolveMatches } from "@/lib/ats";
import { getCv, getJob, getRequirements } from "@/lib/data";
import { query } from "@/lib/db";
import { generateJson } from "@/lib/gemini";
import { cvLines } from "@/lib/grounding";
import { jobKeywords } from "@/lib/keywords";
import { requestOwner, spend } from "@/lib/owner";
import { matchRequirementsPrompt } from "@/lib/prompts/ats";
import { matchSchema } from "@/lib/schemas";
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
    const requirements = await getRequirements(id);
    await spend(owner, job.keywords ? 1 : 2);
    const [keywords, output] = await Promise.all([
      jobKeywords(job),
      generateJson({
        system: matchRequirementsPrompt,
        input: { requirements: requirements.map(r => ({ id: r.id, requirement: r.requirement, priority: r.priority })), cv_lines: cvLines(cv.content) },
        schema: matchSchema,
        validate: result => {
          const ids = new Set(result.matches.map(m => m.requirement_id));
          if (requirements.some(r => !ids.has(r.id))) throw new Error("Missing requirement");
        }
      })
    ]);
    const report = buildReport(matchKeywords(keywords, cv.content), resolveMatches(output, requirements, cv.content), checkResume(cv.content), output.fixes);
    const [saved] = await query(
      "INSERT INTO ats_reports(job_id,cv_id,score,report) VALUES ($1,$2,$3,$4::jsonb) RETURNING *",
      [id, cv.id, report.score, JSON.stringify(report)]);
    return json({ ...saved, cv_name: cv.name }, 201);
  });
}
