import { ApiError, handle, json, readBody } from "@/lib/api";
import { getCv, getJob, listAtsReports, listChat, listFullCvs } from "@/lib/data";
import { query } from "@/lib/db";
import { generateJson } from "@/lib/gemini";
import { requestOwner, spend } from "@/lib/owner";
import { coachPrompt } from "@/lib/prompts/coach";
import { chatBodySchema, chatSchema } from "@/lib/schemas";
import type { ChatMessage } from "@/lib/types";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    const { message, jobId = null } = await readBody(request, chatBodySchema);
    const job = jobId ? await getJob(jobId, owner) : null;
    if (jobId && !job) throw new ApiError(404, "Job not found.");
    const cv = job ? await getCv(job.cv_id, owner) : (await listFullCvs(owner))[0] ?? null;
    const latest = job ? (await listAtsReports(job.id)).find(r => r.cv_id === job.cv_id) : undefined;
    const conversation = (await listChat(owner, jobId, 12)).map(m => ({ role: m.role, content: m.content }));
    await spend(owner);
    const output = await generateJson({
      system: coachPrompt,
      input: {
        cv: cv?.content ?? null,
        job: job && { title: job.title, company: job.company, description: job.description },
        match_report: latest ? {
          score: latest.score, parts: latest.report.parts,
          missing_keywords: latest.report.keywords.filter(k => k.status === "missing").map(k => k.term),
          requirements: latest.report.requirements.map(r => ({ requirement: r.requirement, status: r.status })),
          failed_checks: latest.report.checks.filter(c => !c.ok).map(c => c.label), fixes: latest.report.fixes
        } : null,
        conversation, question: message
      },
      schema: chatSchema
    });
    const rows = await query<ChatMessage>(
      `INSERT INTO chat_messages(owner_id,job_id,role,content,follow_ups)
       VALUES ($1,$2,'user',$3,'[]'),($1,$2,'coach',$4,$5::jsonb) RETURNING id::int,role,content,follow_ups`,
      [owner, jobId, message, output.answer, JSON.stringify(output.follow_ups)]);
    return json({ messages: rows.sort((a, b) => a.id - b.id) }, 201);
  });
}
