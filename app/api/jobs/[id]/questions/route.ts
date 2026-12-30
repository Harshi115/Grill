import { ApiError, handle, json, requireId, requireSameOrigin } from "@/lib/api";
import { getDrillQuestions, getJob, getRequirements } from "@/lib/data";
import { transaction } from "@/lib/db";
import { generateJson } from "@/lib/gemini";
import { verifyQuestions } from "@/lib/grounding";
import { generateQuestionsPrompt } from "@/lib/prompts/generate-questions";
import { questionsSchema } from "@/lib/schemas";
import { requestOwner, spend } from "@/lib/owner";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const owner = requestOwner(_request);
    requireSameOrigin(_request);
    const id = requireId((await params).id);
    const job = await getJob(id, owner);
    if (!job) throw new ApiError(404, "Job not found.");
    const requirements = await getRequirements(id);
    if (!requirements.length) throw new ApiError(409, "This job has no requirements.");
    const existing = await getDrillQuestions(id);
    if (existing.length === requirements.length) return json({ questions: existing });
    await spend(owner);
    const output = await generateJson({
      system: generateQuestionsPrompt,
      input: { job_title: job.title, company: job.company, requirements },
      schema: questionsSchema,
      validate: result => verifyQuestions(result, requirements.map(r => r.id))
    });
    await transaction(async client => {
      await client.query("SELECT id FROM jobs WHERE id=$1 FOR UPDATE", [id]);
      for (const q of output.questions) {
        await client.query(
          "INSERT INTO questions(requirement_id,question,rubric) VALUES ($1,$2,$3::jsonb) ON CONFLICT(requirement_id) DO NOTHING",
          [q.requirement_id, q.question, JSON.stringify(q.rubric)]);
      }
    });
    return json({ questions: await getDrillQuestions(id) }, 201);
  });
}
