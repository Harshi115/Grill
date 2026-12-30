import { ApiError, handle, json, readBody, requireId } from "@/lib/api";
import { getCv, getJob, listVoiceSamples } from "@/lib/data";
import { query } from "@/lib/db";
import { generateJson } from "@/lib/gemini";
import { cvLines, verifyDraft } from "@/lib/grounding";
import { draftApplicationPrompt } from "@/lib/prompts/draft-application";
import { draftBodySchema, draftSchema } from "@/lib/schemas";
import type { Draft } from "@/lib/types";
import { requestOwner, spend } from "@/lib/owner";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const owner = requestOwner(request);
    const id = requireId((await params).id);
    const { question } = await readBody(request, draftBodySchema);
    const job = await getJob(id, owner);
    if (!job) throw new ApiError(404, "Job not found.");
    const cv = await getCv(job.cv_id, owner);
    if (!cv) throw new ApiError(404, "CV not found.");
    const lines = cvLines(cv.content);
    const samples = await listVoiceSamples(owner);
    await spend(owner);
    const output = await generateJson({
      system: draftApplicationPrompt,
      // Named "quote" to match the evidence schema; Gemini copies the input key into its citations.
      input: { job_description: job.description, application_question: question, cv_lines: lines.map(l => ({ line: l.line, quote: l.text })), voice_samples: samples.map(s => s.content) },
      schema: draftSchema,
      validate: result => verifyDraft(result, lines)
    });
    const answer = output.segments.map(s => s.text).join(" ");
    const [draft] = await query<Draft>(
      "INSERT INTO drafts(job_id,question,answer,segments) VALUES ($1,$2,$3,$4::jsonb) RETURNING *",
      [id, question, answer, JSON.stringify(output.segments)]);
    return json(draft, 201);
  });
}
