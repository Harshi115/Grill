import { ApiError, handle, json, readBody, requireId } from "@/lib/api";
import { query } from "@/lib/db";
import { generateJson } from "@/lib/gemini";
import { scoreAnswerPrompt } from "@/lib/prompts/score-answer";
import { answerBodySchema, scoreSchema } from "@/lib/schemas";
import type { Answer, Priority } from "@/lib/types";
import { requestOwner, spend } from "@/lib/owner";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const owner = requestOwner(request);
    const id = requireId((await params).id);
    const { answer } = await readBody(request, answerBodySchema);
    const [question] = await query<{ question: string; rubric: string[]; requirement: string; priority: Priority; skill_tag: string }>(
      "SELECT q.question,q.rubric,r.requirement,r.priority,r.skill_tag FROM questions q JOIN requirements r ON r.id=q.requirement_id JOIN jobs j ON j.id=r.job_id WHERE q.id=$1 AND j.owner_id=$2",
      [id, owner]);
    if (!question) throw new ApiError(404, "Question not found.");
    await spend(owner);
    const score = await generateJson({
      system: scoreAnswerPrompt,
      input: { ...question, candidate_answer: answer },
      schema: scoreSchema,
      validate: result => { if (result.score < 70 && !result.missing.length) throw new Error("Missing gap feedback"); }
    });
    const [saved] = await query<Answer>(
      "INSERT INTO answers(question_id,response,score,strengths,missing,feedback) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6) RETURNING *",
      [id, answer, score.score, JSON.stringify(score.strengths), JSON.stringify(score.missing), score.feedback]);
    return json(saved, 201);
  });
}
