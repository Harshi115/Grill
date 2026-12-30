import { buildReport, checkResume, matchKeywords, resolveMatches } from "./ats";
import { getCv, getJob, getRequirements, getWorkspace, latestReport, latestVersion, listChat, listJobs, listQuestions, saveWorkspace, type NewMessage, type PracticeQuestion } from "./data";
import { query, transaction } from "./db";
import { generateJson } from "./gemini";
import { cvLines, verifyDraft, verifyExtraction, verifyQuestions } from "./grounding";
import { jobKeywords } from "./keywords";
import { spend } from "./owner";
import { matchRequirementsPrompt } from "./prompts/ats";
import { coachPrompt } from "./prompts/coach";
import { draftApplicationPrompt } from "./prompts/draft-application";
import { extractRequirementsPrompt } from "./prompts/extract-requirements";
import { generateQuestionsPrompt } from "./prompts/generate-questions";
import { routePrompt } from "./prompts/route";
import { scoreAnswerPrompt } from "./prompts/score-answer";
import { optimizeResume } from "./resume";
import { ACTIONS, chatSchema, draftSchema, extractionSchema, matchSchema, questionsSchema, routeSchema, scoreSchema } from "./schemas";
import type { AtsResult, ChatMessage, Cv, Job, ResumeNotes } from "./types";

type Reply = Omit<NewMessage, "role">;
export interface Incoming { message: string; file?: { name: string; text: string } | null; voice: boolean }

// ---- Saving what the person shares ----

async function createCv(owner: string, name: string, content: string): Promise<Cv> {
  return (await query<Cv>("INSERT INTO cvs(name,content,owner_id) VALUES ($1,$2,$3) RETURNING *", [name.slice(0, 120), content.slice(0, 40000), owner]))[0];
}
async function createJob(owner: string, cvId: string, description: string): Promise<Job> {
  const tags = await query<{ skill_tag: string }>(
    "SELECT r.skill_tag FROM requirements r JOIN jobs j ON j.id=r.job_id WHERE j.owner_id=$1 GROUP BY r.skill_tag ORDER BY count(*) DESC, r.skill_tag LIMIT 200", [owner]);
  await spend(owner);
  const output = await generateJson({
    system: extractRequirementsPrompt, input: { job_description: description, known_skill_tags: tags.map(t => t.skill_tag) },
    schema: extractionSchema, validate: result => verifyExtraction(result, description)
  });
  return transaction(async client => {
    const [job] = (await client.query<Job>("INSERT INTO jobs(cv_id,title,company,description,owner_id) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [cvId, output.title, output.company, description, owner])).rows;
    for (const [i, r] of output.requirements.entries()) {
      await client.query("INSERT INTO requirements(job_id,position,requirement,priority,skill_tag,source_quote) VALUES ($1,$2,$3,$4,$5,$6)",
        [job.id, i + 1, r.requirement, r.priority, r.skill_tag, r.source_quote]);
    }
    return job;
  });
}

// ---- Skills ----

async function scoreResume(owner: string, job: Job, cvId: string, content: string): Promise<AtsResult> {
  const requirements = await getRequirements(job.id);
  await spend(owner, job.keywords ? 1 : 2);
  const [keywords, output] = await Promise.all([jobKeywords(job), generateJson({
    system: matchRequirementsPrompt,
    input: { requirements: requirements.map(r => ({ id: r.id, requirement: r.requirement, priority: r.priority })), cv_lines: cvLines(content) },
    schema: matchSchema,
    validate: result => {
      const ids = new Set(result.matches.map(m => m.requirement_id));
      if (requirements.some(r => !ids.has(r.id))) throw new Error("Missing requirement");
    }
  })]);
  job.keywords = keywords;
  const report = buildReport(matchKeywords(keywords, content), resolveMatches(output, requirements, content), checkResume(content), output.fixes);
  await query("INSERT INTO ats_reports(job_id,cv_id,score,report) VALUES ($1,$2,$3,$4::jsonb)", [job.id, cvId, report.score, JSON.stringify(report)]);
  return report;
}
function scoreReply(job: Job, report: AtsResult): Reply {
  const missing = report.keywords.filter(k => k.status === "missing").sort((a, b) => a.priority.localeCompare(b.priority)).slice(0, 4).map(k => k.term);
  return {
    content: `Your resume scores **${report.score} out of 100** for ${job.title} at ${job.company}.${missing.length ? ` The biggest missing keywords are ${missing.join(", ")}.` : " It covers every keyword I found in the posting."}`,
    card: { type: "score", report }, follow_ups: ["Tailor my resume to this job", "Start interview practice", "Write a cover letter"]
  };
}
const saveVersion = (jobId: string | null, cvId: string, content: string, notes: ResumeNotes) => query(
  "INSERT INTO resume_versions(job_id,cv_id,content,notes) VALUES ($1,$2,$3,$4::jsonb)", [jobId, cvId, content, JSON.stringify(notes)]);

async function rewriteResume(owner: string, cv: Cv, job: Job | null, edit?: string): Promise<Reply> {
  // Edits build on the latest version. A fresh rewrite always starts from the original resume.
  const base = edit ? await latestVersion(job?.id ?? null, cv.id) ?? cv.content : cv.content;
  const before = job ? (await latestReport(job.id, cv.id))?.score ?? null : null;
  await spend(owner, job && !job.keywords ? 2 : 1);
  if (job) job.keywords = await jobKeywords(job);
  const { content, notes } = await optimizeResume(base, job && { title: job.title, description: job.description, keywords: job.keywords ?? [] }, cv.facts, edit);
  await saveVersion(job?.id ?? null, cv.id, content, notes);
  // The new resume is already saved, so a scoring problem must not hide it.
  const after = job ? await scoreResume(owner, job, cv.id, content).then(r => r.score, () => null) : null;
  return {
    content: edit ? "I’ve updated your resume. Check the change below." : job ? `Here’s your resume tailored to ${job.title} at ${job.company}. Read every line before you send it.` : "Here’s an improved version of your resume. Read every line before you send it.",
    card: { type: "resume", content, notes, before, after },
    follow_ups: job ? ["What is still missing?", "Write a cover letter", "Start interview practice"] : ["Make the summary shorter", "What should I improve next?"]
  };
}

const ask = (q: PracticeQuestion, all: PracticeQuestion[]): Reply => ({
  content: q.question, card: { type: "question", number: all.findIndex(x => x.id === q.id) + 1, total: all.length, requirement: q.requirement },
  follow_ups: ["Give me a hint", "Skip this question", "Stop practice"]
});
async function questionsFor(owner: string, job: Job): Promise<PracticeQuestion[]> {
  const requirements = await getRequirements(job.id);
  const existing = await listQuestions(job.id);
  if (existing.length === requirements.length) return existing;
  await spend(owner);
  const output = await generateJson({
    system: generateQuestionsPrompt, input: { job_title: job.title, company: job.company, requirements },
    schema: questionsSchema, validate: result => verifyQuestions(result, requirements.map(r => r.id))
  });
  for (const q of output.questions) {
    await query("INSERT INTO questions(requirement_id,question,rubric) VALUES ($1,$2,$3::jsonb) ON CONFLICT(requirement_id) DO NOTHING", [q.requirement_id, q.question, JSON.stringify(q.rubric)]);
  }
  return listQuestions(job.id);
}
async function scoreAnswer(owner: string, q: PracticeQuestion, answer: string): Promise<Reply> {
  await spend(owner);
  const result = await generateJson({
    system: scoreAnswerPrompt,
    input: { question: q.question, rubric: q.rubric, requirement: q.requirement, priority: q.priority, skill_tag: q.skill_tag, candidate_answer: answer },
    schema: scoreSchema, validate: r => { if (r.score < 70 && !r.missing.length) throw new Error("Missing gap feedback"); }
  });
  await query("INSERT INTO answers(question_id,response,score,strengths,missing,feedback) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6)",
    [q.id, answer, result.score, JSON.stringify(result.strengths), JSON.stringify(result.missing), result.feedback]);
  return { content: result.feedback, card: { type: "feedback", score: result.score, strengths: result.strengths, missing: result.missing, rubric: q.rubric } };
}
async function write(owner: string, cv: Cv, job: Job | null, request: string): Promise<Reply> {
  const lines = cvLines(await latestVersion(job?.id ?? null, cv.id) ?? cv.content);
  await spend(owner);
  const output = await generateJson({
    system: draftApplicationPrompt,
    // Named "quote" to match the evidence schema; Gemini copies the input key into its citations.
    input: { job_description: job?.description ?? null, application_question: request, cv_lines: lines.map(l => ({ line: l.line, quote: l.text })), voice_samples: [] },
    schema: draftSchema, validate: result => verifyDraft(result, lines)
  });
  const gaps = output.segments.some(s => s.kind === "gap");
  return {
    content: gaps ? "Here’s a draft. Replace the highlighted parts with your own details before you send it." : "Here’s a draft based on your resume.",
    card: { type: "draft", segments: output.segments }, follow_ups: ["Start interview practice", "What should I improve in my resume?"]
  };
}

// ---- The agent ----

// Suggested replies always mean the same thing, so they skip the routing request.
const KNOWN: Record<string, typeof ACTIONS[number]> = {
  "Check my resume against a job": "score", "Tailor my resume to this job": "tailor", "Start interview practice": "interview", "Continue practice": "interview",
  "Run a mock interview": "interview", "Skip this question": "skip_question", "Stop practice": "stop_interview", "Give me a hint": "answer", "Write a cover letter": "write",
  "What is still missing?": "answer", "What should I improve next?": "answer", "What should I practice most?": "answer", "What should I improve in my resume?": "answer", "What is missing from it?": "answer",
  "I don’t have a resume yet": "answer", "Build a resume with me": "answer", "How do I answer “Tell me about yourself”?": "answer"
};

/** True for "I built the order service with Node.js", false for "can you explain this" or "tell me more". */
export function isStatement(s: string): boolean {
  return !s.includes("?") && s.trim().split(/\s+/).length >= 8 &&
    !/^(ok(ay)?[, ]+|so[, ]+|please[, ]+)*(can|could|would|will|do|does|is|are|should|what|why|how|when|which|who|tell|explain|show|give|help|write|make|add|change|update|remove|let'?s|i (want|need|don'?t understand))\b/i.test(s.trim());
}

const short = (s: string, n: number) => s.length > n ? `${s.slice(0, n)}…` : s;
function describe(m: ChatMessage): string {
  const c = m.card;
  if (c?.type === "resume") return `${m.content}\n[Resume shown]\n${short(c.content, 1500)}`;
  if (c?.type === "draft") return `${m.content}\n[Draft shown]\n${c.segments.map(s => s.text).join(" ")}`;
  if (c?.type === "feedback") return `[Answer scored ${c.score}/100] ${m.content}`;
  return short(m.content, 1500);
}

export async function runAgent(owner: string, { message, file, voice }: Incoming): Promise<ChatMessage[]> {
  const ws = await getWorkspace(owner);
  let [cv, job] = await Promise.all([ws.cv_id ? getCv(ws.cv_id, owner) : null, ws.job_id ? getJob(ws.job_id, owner) : null]);
  const [history, jobs] = await Promise.all([listChat(owner, 40), listJobs(owner)]);
  let questions = ws.question_id && job ? await listQuestions(job.id) : [];
  const current = questions.find(q => q.id === ws.question_id) ?? null;

  const lines = message.split(/\r?\n/);
  const known = file ? undefined : KNOWN[message];
  if (!known) await spend(owner);
  const route = known ? routeSchema.parse({ action: known }) : await generateJson({
    system: routePrompt,
    input: {
      message_lines: lines.map((text, i) => ({ line: i + 1, text })), attachment: file ? { name: file.name, beginning: file.text.slice(0, 2500) } : null,
      has_resume: !!cv, has_job: !!job, current_job: job && `${job.title}, ${job.company}`,
      jobs: jobs.map((j, i) => ({ number: i + 1, title: j.title, company: j.company })), interview_question: current?.question ?? null,
      recent: history.slice(-6).map(m => ({ role: m.role, content: short(describe(m), 400) }))
    },
    schema: routeSchema
  });

  const pasted = (r?: { from: number; to: number } | null) => {
    const text = r ? lines.slice(Math.max(0, r.from - 1), r.to).join("\n").trim() : "";
    return text.length >= 60 ? text : null;
  };
  const resumeText = file && route.attachment === "resume" ? file.text : pasted(route.resume_lines);
  const jobText = file && route.attachment === "job" ? file.text : pasted(route.job_lines);

  const picked = route.use_job ? jobs[route.use_job - 1] : undefined;
  if (picked) { job = await getJob(picked.id, owner); if (job) { ws.job_id = job.id; ws.question_id = null; if (cv) await query("UPDATE jobs SET cv_id=$2 WHERE id=$1", [job.id, cv.id]); } }
  if (resumeText) {
    cv = await createCv(owner, file && route.attachment === "resume" ? file.name : "Pasted resume", resumeText);
    ws.cv_id = cv.id;
    if (job) await query("UPDATE jobs SET cv_id=$2 WHERE id=$1", [job.id, cv.id]);
    await saveWorkspace(owner, ws);
  }
  if (jobText) { ws.pending_job = jobText; job = null; ws.job_id = null; ws.question_id = null; await saveWorkspace(owner, ws); }
  if (ws.pending_job && cv) {
    job = await createJob(owner, cv.id, ws.pending_job);
    ws.job_id = job.id; ws.pending_job = null; ws.question_id = null;
    await saveWorkspace(owner, ws);
  }

  const shared = !!(resumeText || jobText || picked);
  let action = route.action;
  // Sharing a resume or a job is a request for a score unless the person asked for something specific.
  if (shared && cv && job && ["answer", "answer_interview", "build_resume", "edit_resume"].includes(action)) action = "score";
  // During practice, a statement is an answer. Only questions and requests go to the coach.
  if (current && !shared && !known && action === "answer" && isStatement(message)) action = "answer_interview";
  if (action === "build_resume" && cv) action = "tailor";
  const needsResume: Reply = { content: ws.pending_job ? "I’ve read the job. Now attach your resume or paste it here, and I’ll score it and show what’s missing." : "I need your resume for that. Attach a PDF or DOCX, or paste the text here. If you don’t have one yet, tell me about your work and education and I’ll build it.", follow_ups: ["I don’t have a resume yet"] };
  const needsJob = (what: string): Reply => ({ content: `Paste the job description here and I’ll ${what}.` });

  const coach = async (question: string): Promise<Reply> => {
    const report = job && cv ? await latestReport(job.id, cv.id) : null;
    await spend(owner);
    const output = await generateJson({
      system: coachPrompt,
      input: {
        cv: cv ? await latestVersion(job?.id ?? null, cv.id) ?? cv.content : null,
        job: job ? { title: job.title, company: job.company, description: job.description } : ws.pending_job,
        match_report: report && {
          score: report.score, parts: report.report.parts, missing_keywords: report.report.keywords.filter(k => k.status === "missing").map(k => k.term),
          requirements: report.report.requirements.map(r => ({ requirement: r.requirement, status: r.status })),
          failed_checks: report.report.checks.filter(c => !c.ok).map(c => c.label), fixes: report.report.fixes
        },
        other_jobs: jobs.filter(j => j.id !== job?.id).map(j => ({ title: j.title, company: j.company, score: j.ats_score })),
        interview_question: current?.question ?? null, attachment: file && route.attachment === "other" ? file.text.slice(0, 20000) : null,
        conversation: history.slice(-12).map(m => ({ role: m.role, content: describe(m) })), question
      },
      schema: chatSchema
    });
    return { content: output.answer, follow_ups: output.follow_ups };
  };

  const replies: Reply[] = [];
  const say = (r: Reply) => { replies.push(r); };
  switch (action) {
    case "score":
      if (!cv) say(needsResume); else if (!job) say(needsJob("score your resume against it"));
      else say(scoreReply(job, await scoreResume(owner, job, cv.id, await latestVersion(job.id, cv.id) ?? cv.content)));
      break;
    case "tailor":
      say(cv ? await rewriteResume(owner, cv, job) : needsResume); break;
    case "edit_resume":
      if (cv && route.adds_facts) {
        cv.facts = [cv.facts, message.replace(/\s*\n\s*/g, " ")].filter(Boolean).join("\n").slice(-8000);
        await query("UPDATE cvs SET facts=$2 WHERE id=$1", [cv.id, cv.facts]);
      }
      say(cv ? await rewriteResume(owner, cv, job, message) : needsResume); break;
    case "build_resume": {
      const source = [...history.filter(m => m.role === "user").map(m => m.content), message].join("\n").slice(-30000);
      if (source.length < 120) { say(await coach(message)); break; }
      await spend(owner);
      const { content, notes } = await optimizeResume(source);
      cv = await createCv(owner, "Resume built in chat", content);
      ws.cv_id = cv.id;
      say({ content: "I built this from what you told me. Tell me anything to add or change.", card: { type: "resume", content, notes: { ...notes, omitted: [] }, before: null, after: null }, follow_ups: ["What is missing from it?", "Score it against a job"] });
      break;
    }
    case "interview": case "skip_question": case "answer_interview": {
      if (!job) { say(cv ? needsJob("ask you questions based on it") : needsResume); break; }
      if (action === "answer_interview") {
        if (!current) { say(await coach(message)); break; }
        say(await scoreAnswer(owner, current, message));
      }
      questions = await questionsFor(owner, job);
      const at = questions.findIndex(q => q.id === ws.question_id);
      const later = [...questions.slice(at + 1), ...questions.slice(0, Math.max(at, 0))];
      const next = later.find(q => !q.answered && q.id !== ws.question_id) ?? (action === "interview" ? questions[0] : undefined);
      ws.question_id = next?.id ?? null;
      say(next ? ask(next, questions) : { content: "That was the last question for this job. Nice work.", follow_ups: ["What should I practice most?", "Practice again from the start", "Write a cover letter"] });
      break;
    }
    case "stop_interview":
      ws.question_id = null;
      say({ content: "Practice stopped. Say “continue practice” whenever you want the next question.", follow_ups: ["What should I practice most?", "Continue practice"] }); break;
    case "write":
      say(cv ? await write(owner, cv, job, message) : needsResume); break;
    default:
      if (jobText && !cv) say(needsResume);
      else say(await coach(message || (resumeText ? "Review my resume. What works, and what should I fix first?" : "What do you think of this file?")));
  }

  const rows: NewMessage[] = [
    { role: "user", content: message, card: file || voice ? { type: "sent", ...(file && { file: file.name }), ...(voice && { voice }) } : null },
    ...replies.map(r => ({ role: "coach" as const, ...r }))
  ];
  await saveWorkspace(owner, ws);
  return transaction(async client => {
    const saved: ChatMessage[] = [];
    for (const m of rows) {
      saved.push((await client.query<ChatMessage>(
        "INSERT INTO chat_messages(owner_id,role,content,follow_ups,card) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb) RETURNING id::int,role,content,follow_ups,card",
        [owner, m.role, m.content, JSON.stringify(m.follow_ups ?? []), m.card ? JSON.stringify(m.card) : null])).rows[0]);
    }
    return saved;
  });
}

/** Starts a fresh conversation. The resume stays, so it does not have to be uploaded again. */
export async function newChat(owner: string) {
  const ws = await getWorkspace(owner);
  await query("DELETE FROM chat_messages WHERE owner_id=$1", [owner]);
  await saveWorkspace(owner, { ...ws, job_id: null, question_id: null, pending_job: null });
}
