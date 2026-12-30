import { ApiError, handle, json, readBody } from "@/lib/api";
import { getCv } from "@/lib/data";
import { query, transaction } from "@/lib/db";
import { generateJson } from "@/lib/gemini";
import { verifyExtraction } from "@/lib/grounding";
import { extractRequirementsPrompt } from "@/lib/prompts/extract-requirements";
import { createJobSchema, extractionSchema } from "@/lib/schemas";
import type { Job, Requirement } from "@/lib/types";
import { requestOwner, spend } from "@/lib/owner";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    const { cvId, description } = await readBody(request, createJobSchema);
    if (!await getCv(cvId, owner)) throw new ApiError(404, "CV not found.");
    const tags = await query<{ skill_tag: string }>(
      "SELECT r.skill_tag FROM requirements r JOIN jobs j ON j.id=r.job_id WHERE j.owner_id=$1 GROUP BY r.skill_tag ORDER BY count(*) DESC, r.skill_tag LIMIT 200", [owner]);
    await spend(owner);
    const output = await generateJson({
      system: extractRequirementsPrompt,
      input: { job_description: description, known_skill_tags: tags.map(t => t.skill_tag) },
      schema: extractionSchema,
      validate: result => verifyExtraction(result, description)
    });
    const job = await transaction(async client => {
      const [job] = (await client.query<Job>(
        "INSERT INTO jobs(cv_id,title,company,description,owner_id) VALUES ($1,$2,$3,$4,$5) RETURNING *",
        [cvId, output.title, output.company, description, owner])).rows;
      const requirements: Requirement[] = [];
      for (const [i, r] of output.requirements.entries()) {
        const [row] = (await client.query<Requirement>(
          "INSERT INTO requirements(job_id,position,requirement,priority,skill_tag,source_quote) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
          [job.id, i + 1, r.requirement, r.priority, r.skill_tag, r.source_quote])).rows;
        requirements.push(row);
      }
      return { ...job, requirements };
    });
    return json(job, 201);
  });
}
