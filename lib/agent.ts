import { randomInt } from "node:crypto";
import { ApiError } from "./api";
import { buildReport, checkResume, hasTerm, matchKeywords, resolveMatches } from "./ats";
import { cardToText } from "./card-text";
import { getCv, getInterview, getJob, getRequirements, getWorkspace, latestReport, latestVersion, listApplications, listChat, listInterviews, listJobs, listStories, saveWorkspace, type NewMessage } from "./data";
import { query, transaction } from "./db";
import { FieldError } from "./field-error";
import { generateJson, ModelError } from "./gemini";
import { cvLines, verifyDraft, verifyExtraction } from "./grounding";
import { statedFacts, unprovenSkills } from "./facts";
import { readJobLink } from "./job-link";
import { findJobs, searchLinks } from "./job-search";
import { jobKeywords } from "./keywords";
import { spend } from "./owner";
import { matchRequirementsPrompt } from "./prompts/ats";
import { coachPrompt } from "./prompts/coach";
import { draftApplicationPrompt } from "./prompts/draft-application";
import { extractRequirementsPrompt } from "./prompts/extract-requirements";
import { findJobsPrompt } from "./prompts/find-jobs";
import { routePrompt } from "./prompts/route";
import { scoreAnswerPrompt } from "./prompts/score-answer";
import { interviewPrompt, quizPrompt, reportSkills, salaryPrompt, storiesPrompt, type ReportSkill } from "./prompts/skills";
import { optimizeResume, unsupported } from "./resume";
import { ACTIONS, chatSchema, draftSchema, extractionSchema, interviewSchema, jobSearchSchema, matchSchema, quizSchema, reportSchema, routeSchema, scoreSchema, storiesSchema } from "./schemas";
import type { AtsResult, ChatMessage, Cv, Interview, Job, ResumeNotes, Speech, Story } from "./types";

type Reply = Omit<NewMessage, "role">;
type Action = typeof ACTIONS[number];
export interface Incoming { message: string; file?: { name: string; text: string } | null; voice: boolean; speech?: Speech | null }

// ---- Saving what the person shares ----

async function createCv(owner: string, name: string, content: string): Promise<Cv> {
  return (await query<Cv>("INSERT INTO cvs(name,content,owner_id) VALUES ($1,$2,$3) RETURNING *", [name.slice(0, 120), content.slice(0, 40000), owner]))[0];
}
async function createJob(owner: string, cvId: string | null, description: string): Promise<Job> {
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

// ---- Resume skills ----

async function scoreResume(owner: string, job: Job, cvId: string, content: string): Promise<AtsResult> {
  // Short numbers, because the model can miscopy a long ID.
  const requirements = (await getRequirements(job.id)).map((r, i) => ({ ...r, id: String(i + 1) }));
  await spend(owner, job.keywords ? 1 : 2);
  const [keywords, output] = await Promise.all([jobKeywords(job), generateJson({
    system: matchRequirementsPrompt,
    input: { requirements: requirements.map(r => ({ id: r.id, requirement: r.requirement, priority: r.priority })), cv_lines: cvLines(content) },
    schema: matchSchema,
    validate: result => {
      const ids = new Set(result.matches.map(m => m.requirement_id));
      const left = requirements.filter(r => !ids.has(r.id)).map(r => r.id);
      if (left.length) throw new FieldError("matches", `there is no match for requirement_id ${left.join(", ")}`, [...ids]);
    }
  })]);
  job.keywords = keywords;
  const report = buildReport(matchKeywords(keywords, content, job.description), resolveMatches(output, requirements, content), checkResume(content), output.fixes);
  await query("INSERT INTO ats_reports(job_id,cv_id,score,report) VALUES ($1,$2,$3,$4::jsonb)", [job.id, cvId, report.score, JSON.stringify(report)]);
  return report;
}
function scoreReply(job: Job, report: AtsResult): Reply {
  const missing = report.keywords.filter(k => k.status === "missing").sort((a, b) => a.priority.localeCompare(b.priority)).slice(0, 4).map(k => k.term);
  return {
    content: `Your resume scores **${report.score} out of 100** for ${job.title} at ${job.company}.${missing.length ? ` The biggest missing keywords are ${missing.join(", ")}.` : " It covers every keyword I found in the posting."}`,
    card: { type: "score", report }, follow_ups: ["Tailor my resume to this job", "Start interview practice", "Find jobs that fit my resume", "Write a cover letter"]
  };
}
const saveVersion = (jobId: string | null, cvId: string, content: string, notes: ResumeNotes) => query(
  "INSERT INTO resume_versions(job_id,cv_id,content,notes) VALUES ($1,$2,$3,$4::jsonb)", [jobId, cvId, content, JSON.stringify(notes)]);

// Older chats may have saved requests such as "add Kubernetes experience" here, so facts are checked again when used.
const provenFacts = (cv: Cv) => cv.facts.split("\n").map(statedFacts).filter(Boolean).join("\n");

async function rewriteResume(owner: string, cv: Cv, job: Job | null, edit?: string): Promise<Reply> {
  // Edits build on the latest version. A fresh rewrite always starts from the original resume.
  const base = edit ? await latestVersion(job?.id ?? null, cv.id) ?? cv.content : cv.content;
  const before = job ? (await latestReport(job.id, cv.id))?.score ?? null : null;
  await spend(owner, job && !job.keywords ? 2 : 1);
  if (job) job.keywords = await jobKeywords(job);
  const { content, notes } = await optimizeResume(base, job && { title: job.title, description: job.description, keywords: job.keywords ?? [] }, provenFacts(cv), edit);
  await saveVersion(job?.id ?? null, cv.id, content, notes);
  // The new resume is already saved, so a scoring problem must not hide it.
  const after = job ? await scoreResume(owner, job, cv.id, content).then(r => r.score, () => null) : null;
  return {
    content: notes.unchanged ? "No changes were made to your resume. The reason is below." : edit ? "I’ve updated your resume. Check the change below." : job ? `Here’s your resume tailored to ${job.title} at ${job.company}. Read every line before you send it.` : "Here’s an improved version of your resume. Read every line before you send it.",
    card: { type: "resume", content, notes, before, after },
    follow_ups: job ? ["What is still missing?", "Write a cover letter", "Start interview practice"] : ["Make the summary shorter", "What should I improve next?"]
  };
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

async function compareJobs(owner: string, cv: Cv, ids: string[]): Promise<Reply> {
  const results: { job: Job; report: AtsResult | null }[] = [];
  for (const id of ids) {
    const job = await getJob(id, owner);
    if (!job) continue;
    const saved = await latestReport(id, cv.id);
    // One busy moment should not lose the comparison, so an unscored job is shown as such.
    const report = saved?.report ?? await scoreResume(owner, job, cv.id, cv.content).catch(e => { if (e instanceof ModelError || e instanceof ApiError) return null; throw e; });
    results.push({ job, report });
  }
  results.sort((a, b) => (b.report?.score ?? -1) - (a.report?.score ?? -1));
  const best = results[0];
  return {
    content: best?.report ? `**${best.job.title} at ${best.job.company}** fits your resume best, with ${best.report.score} out of 100.` : "I couldn’t score these just now. Please ask again in a minute.",
    card: { type: "table", columns: ["Job", "Match", "Missing required keywords"], rows: results.map(({ job, report }) => [
      `${job.title}, ${job.company}`, report ? `${report.score}/100` : "Not scored yet",
      report ? report.keywords.filter(k => k.status === "missing" && k.priority === "must-have").slice(0, 6).map(k => k.term).join(", ") || "None" : "–"]) },
    follow_ups: results.some(r => !r.report) ? ["Compare my jobs"] : ["What should I learn to fit all of them?", "Show my applications"]
  };
}

const OWNERSHIP = /\b(led|leading|built|designed|architected|managed|managing|owned|spearheaded|headed|directed)\b/gi;
/** Advice must never push someone to claim a skill or a role their resume doesn't show, so a reminder is added when it does. */
export function honestAdvice(item: string, cv: string, missing: string[]): string {
  if (/\bif you\b|\bonly if\b/i.test(item)) return item;
  const skills = /\b(add|include|list|mention|insert|put)\b/i.test(item) ? missing.filter(k => hasTerm(item, k) && !hasTerm(cv, k)) : [];
  const roles = [...new Set((item.match(OWNERSHIP) ?? []).map(w => w.toLowerCase()))].filter(w => !hasTerm(cv, w));
  const claims = [...skills, ...roles.map(w => `“${w}”`)];
  return claims.length ? `${item} (Use ${claims.join(" and ")} only if it’s true for you.)` : item;
}

// ---- Interview practice ----

const KIND_NAMES: Record<string, string> = { job: "job", hr: "HR", technical: "technical", behavioral: "behavioral", manager: "manager", coding: "coding" };
const currentIndex = (i: Interview) => i.items.findIndex(q => q.score === undefined && !q.skipped);
const saveInterview = (i: Interview) => query("UPDATE interviews SET items=$2::jsonb,active=$3 WHERE id=$1", [i.id, JSON.stringify(i.items), i.active]);

function askNext(i: Interview): Reply {
  const at = currentIndex(i), q = i.items[at];
  return { content: q.question, card: { type: "question", number: at + 1, total: i.items.length, requirement: q.tests, kind: i.kind, level: i.level }, follow_ups: ["Give me a hint", "Skip this question", "Stop practice"] };
}
async function startInterview(owner: string, cv: Cv | null, job: Job | null, kind: string, level: string, request: string): Promise<Reply[]> {
  const asked = (await listInterviews(owner)).filter(i => i.kind === kind).flatMap(i => i.items.map(q => q.question)).slice(0, 25);
  await spend(owner);
  const { questions } = await generateJson({
    system: interviewPrompt, schema: interviewSchema,
    input: { kind, level, request, job: job && { title: job.title, company: job.company, description: job.description }, cv: cv?.content ?? null, already_asked: asked }
  });
  await query("UPDATE interviews SET active=false WHERE owner_id=$1", [owner]);
  const [i] = await query<Interview>("INSERT INTO interviews(owner_id,job_id,kind,level,items) VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING *",
    [owner, job?.id ?? null, kind, level, JSON.stringify(questions.slice(0, 5))]);
  return [{ content: `Let’s start ${level === "easy" ? "an" : "a"} ${level} ${kind === "job" ? "" : `${KIND_NAMES[kind]} `}interview${job ? ` for ${job.title}` : ""}. I’ll ask ${i.items.length} questions and score each answer.${kind === "coding" ? " Type your code as a message. I read it but don’t run it." : ""}` }, askNext(i)];
}
async function scoreInterviewAnswer(owner: string, i: Interview, answer: string, speech: Speech | null): Promise<Reply> {
  const q = i.items[currentIndex(i)];
  await spend(owner);
  const r = await generateJson({
    system: scoreAnswerPrompt, input: { question: q.question, rubric: q.rubric, requirement: q.tests, candidate_answer: answer.slice(0, 12000) },
    schema: scoreSchema, validate: x => { if (x.score < 70 && !x.missing.length) throw new Error("Missing gap feedback"); }
  });
  Object.assign(q, { answer: answer.slice(0, 12000), score: r.score, strengths: r.strengths, missing: r.missing, speech });
  await saveInterview(i);
  return { content: r.feedback, card: { type: "feedback", score: r.score, strengths: r.strengths, missing: r.missing, rubric: q.rubric, speech } };
}
/** The final report is arithmetic over the scored answers. */
export function interviewReport(i: Interview): Reply {
  const done = i.items.filter(q => q.score !== undefined);
  if (!done.length) return { content: "Practice stopped. Tell me whenever you want to try again.", follow_ups: ["Start interview practice"] };
  const average = Math.round(done.reduce((n, q) => n + q.score!, 0) / done.length);
  const sorted = [...done].sort((a, b) => a.score! - b.score!);
  const spoken = done.flatMap(q => q.speech ?? []);
  const fillers = new Map<string, number>();
  spoken.forEach(s => s.fillers.forEach(f => fillers.set(f.word, (fillers.get(f.word) ?? 0) + f.count)));
  return {
    content: `That’s the end of the interview. Your average is **${average} out of 100** over ${done.length} answer${done.length === 1 ? "" : "s"}. ${average >= 80 ? "You’re ready for this one." : average >= 60 ? "A good base. Work on the points below." : "Practice the points below, then try again."}`,
    card: {
      type: "interview_report", average, answered: done.length, total: i.items.length,
      weakest: sorted.filter(q => q.score! < 80).slice(0, 3).map(q => ({ question: q.question, score: q.score!, missing: q.missing ?? [] })),
      strongest: sorted.at(-1)!.score! >= 60 ? sorted.at(-1)!.question : null,
      speech: spoken.length ? { seconds: Math.round(spoken.reduce((n, s) => n + s.seconds, 0) / spoken.length), words: Math.round(spoken.reduce((n, s) => n + s.words, 0) / spoken.length), fillers: [...fillers].map(([word, count]) => ({ word, count })) } : null
    },
    follow_ups: ["Practice again with new questions", "Collect my best stories", "Show my progress"]
  };
}
async function finishInterview(i: Interview) { i.active = false; await saveInterview(i); return interviewReport(i); }

async function collectStories(owner: string, cv: Cv | null, history: ChatMessage[]): Promise<Reply> {
  const said = [...(await listInterviews(owner)).flatMap(i => i.items.flatMap(q => q.answer ?? [])), ...history.filter(m => m.role === "user" && m.content.length > 60 && m.content.length < 3000).map(m => m.content)];
  const source = [cv?.content, cv?.facts, ...new Set(said)].filter(Boolean).join("\n").slice(0, 30000);
  if (source.length < 120) return { content: "Tell me about two or three things you’re proud of at work, in college or in a project, or attach your resume. I’ll turn them into interview stories." };
  const lines = cvLines(source), map = new Map(lines.map(l => [l.line, l.text]));
  await spend(owner);
  const output = await generateJson({ system: storiesPrompt, input: { source_lines: lines }, schema: storiesSchema });
  const stories: Story[] = output.stories.filter(s => {
    const cited = s.lines.flatMap(n => map.get(n) ?? []).join("\n");
    // Bracketed prompts are for the person to fill in. Everything else must be supported.
    return cited && ![s.situation, s.task, s.action, s.result].some(t => unsupported(t.replace(/\[[^\]]*\]/g, ""), cited, source, []));
  }).map(({ title, situation, task, action, result, fits }) => ({ title, situation, task, action, result, fits }));
  if (!stories.length) return { content: "I couldn’t build a story from solid facts yet. Tell me about one real situation: what happened, what you did and how it ended." };
  await transaction(async client => {
    await client.query("DELETE FROM stories WHERE owner_id=$1", [owner]);
    for (const s of stories) await client.query("INSERT INTO stories(owner_id,story) VALUES ($1,$2::jsonb)", [owner, JSON.stringify(s)]);
  });
  return { content: `I saved ${stories.length} stor${stories.length === 1 ? "y" : "ies"} from your own experience. Fill in the parts in [brackets], and I’ll suggest the right one when you practice.`, card: { type: "stories", stories }, follow_ups: ["Start a behavioral interview", "What questions should I prepare for?"] };
}

async function makeQuiz(owner: string, cv: Cv | null, job: Job | null, request: string): Promise<Reply> {
  const match = job && cv ? await latestReport(job.id, cv.id) : null;
  await spend(owner);
  const { topic, questions } = await generateJson({
    system: quizPrompt, schema: quizSchema,
    input: { quiz_topic: request, missing_keywords: match?.report.keywords.filter(k => k.status === "missing").map(k => k.term) ?? null, job: job && { title: job.title, description: job.description }, cv: cv?.content ?? null }
  });
  // Models favor the same positions for the right answer, so the options are shuffled here.
  const shuffled = questions.slice(0, 5).map(q => {
    const options = [...q.options];
    for (let i = options.length - 1; i > 0; i--) { const j = randomInt(i + 1); [options[i], options[j]] = [options[j], options[i]]; }
    return { ...q, options, answer: options.indexOf(q.options[q.answer]) };
  });
  return { content: `Quick quiz: **${topic}**. Pick an answer to see if it’s right.`, card: { type: "quiz", topic, questions: shuffled }, follow_ups: ["Quiz me on something else", "Start interview practice"] };
}

async function searchJobs(owner: string, cv: string, request: string): Promise<Reply> {
  await spend(owner);
  const search = await generateJson({ system: findJobsPrompt, input: { request, cv: cv.slice(0, 20000) }, schema: jobSearchSchema });
  search.skills = search.skills.filter(s => hasTerm(cv, s));
  const { jobs, reached } = await findJobs(search), searches = searchLinks(search), roles = search.queries.join(", ");
  return {
    content: jobs.length ? `I searched for **${roles}** and found ${jobs.length} open remote job${jobs.length === 1 ? "" : "s"}. They come from Himalayas, which lists remote work only. For office jobs, use the searches at the end.`
      : `${reached ? `I found no open remote jobs for **${roles}** right now.` : "The job site I search isn’t answering right now."} Try these ready-made searches instead.`,
    card: { type: "jobs", jobs, searches }, follow_ups: [...(search.country ? [] : ["Find jobs in India"]), "Find jobs in another role", "Which careers suit me?"]
  };
}

/** Saves a resume the person edited by hand. It is their own text, so it becomes the new original. */
export async function saveEditedResume(owner: string, content: string): Promise<ChatMessage[]> {
  const ws = await getWorkspace(owner), old = ws.cv_id ? await getCv(ws.cv_id, owner) : null;
  const cv = await createCv(owner, old?.name ?? "My resume", content);
  if (old?.facts) await query("UPDATE cvs SET facts=$2 WHERE id=$1", [cv.id, old.facts]);
  await saveWorkspace(owner, { ...ws, cv_id: cv.id });
  return query<ChatMessage>("INSERT INTO chat_messages(owner_id,role,content,follow_ups,card) VALUES ($1,'coach',$2,$3::jsonb,$4::jsonb) RETURNING id::int,role,content,follow_ups,card",
    [owner, "Saved. This is now your main resume, and I’ll use it from here on.", JSON.stringify([ws.job_id ? "Score my resume again" : "Check my resume against a job", "What would a recruiter think of it?"]),
      JSON.stringify({ type: "resume", content, notes: { omitted: [], reverted: [] }, before: null, after: null })]);
}

// ---- Tracking ----

const FOLLOW_UP_DAYS: Record<string, number> = { applied: 7, interview: 2 };
async function track(owner: string, job: Job | null, status: string, company: string | null, role: string | null): Promise<Reply> {
  // A named company wins over the current job, so "I applied to Acme" never marks another job.
  const target = company && !(job && job.company.toLowerCase().includes(company.toLowerCase()))
    ? (await query<Job>("SELECT * FROM jobs WHERE owner_id=$1 AND strpos(lower(company),lower($2))>0 ORDER BY created_at DESC LIMIT 1", [owner, company]))[0] ?? null : job;
  if (!target && !company) return { content: "Which job is that? Tell me the company, for example “I applied to Acme as a data analyst”." };
  const title = target?.title ?? (role || "Role not named"), at = target?.company ?? company!;
  const days = FOLLOW_UP_DAYS[status] ?? null;
  const { length } = await query(
    "UPDATE applications SET status=$3,status_date=current_date,follow_up=current_date+$4::int WHERE owner_id=$1 AND (job_id=$2::uuid OR ($2::uuid IS NULL AND lower(company)=lower($5))) RETURNING id", [owner, target?.id ?? null, status, days, at]);
  if (!length) await query("INSERT INTO applications(owner_id,job_id,title,company,status,follow_up) VALUES ($1,$2,$3,$4,$5,current_date+$6::int)", [owner, target?.id ?? null, title, at, status, days]);
  const next: Record<string, string> = {
    saved: "Saved. Tell me when you apply.", applied: "Good luck! I’ll remind you here to follow up in 7 days.", interview: "Congratulations! Let’s practice for it. I’ll remind you here in 2 days to send a thank-you note.",
    offer: "Congratulations! Before you accept, we can practice negotiating.", rejected: "Sorry about that one. It happens to everyone. Want to look at what to improve?", withdrawn: "Noted."
  };
  const follow: Record<string, string[]> = { interview: ["Make me a prep sheet", "Start interview practice", "Show my applications"], offer: ["Practice salary negotiation", "Show my applications"], rejected: ["What should I improve next?", "Show my applications"] };
  return { content: `**${title}${target || role ? ` at ${at}` : `, ${at}`}**: ${status}. ${next[status]}`, follow_ups: follow[status] ?? ["Show my applications", "Write a follow-up email"] };
}
async function showApplications(owner: string): Promise<Reply> {
  const list = await listApplications(owner);
  if (!list.length) return { content: "You’re not tracking any applications yet. Tell me things like “I applied to Acme as a data analyst” and I’ll keep the list." };
  const due = list.filter(a => a.due);
  // A reminder that has been shown should not repeat forever.
  await query("UPDATE applications SET follow_up=NULL WHERE owner_id=$1 AND follow_up<=current_date", [owner]);
  return {
    content: due.length ? `Time to follow up with ${due.map(a => a.company).join(", ")}.` : `You’re tracking ${list.length} application${list.length === 1 ? "" : "s"}. Nothing needs a follow-up today.`,
    card: { type: "table", columns: ["Job", "Status", "Since", "Follow up"], rows: list.map(a => [`${a.title}, ${a.company}`, a.status, a.status_date, a.due ? "Today" : a.follow_up ?? "–"]),
      reminders: list.flatMap(a => a.follow_up && !a.due ? [{ title: `Follow up: ${a.title}, ${a.company}`, date: a.follow_up }] : []) },
    follow_ups: due.length ? ["Write a follow-up email", "Compare my jobs"] : ["Compare my jobs", "Show my progress"]
  };
}
async function showProgress(owner: string): Promise<Reply> {
  const scores = await query<{ title: string; company: string; first: number; last: number; day: string }>(
    `SELECT j.title,j.company,(array_agg(t.score ORDER BY t.created_at))[1] AS first,(array_agg(t.score ORDER BY t.created_at DESC))[1] AS last,to_char(max(t.created_at),'YYYY-MM-DD') AS day
     FROM ats_reports t JOIN jobs j ON j.id=t.job_id WHERE j.owner_id=$1 GROUP BY j.id ORDER BY max(t.created_at) DESC LIMIT 15`, [owner]);
  const interviews = (await listInterviews(owner)).flatMap(i => {
    const done = i.items.filter(q => q.score !== undefined);
    return done.length ? [{ kind: `${KIND_NAMES[i.kind] ?? i.kind} interview (${i.level})`, average: Math.round(done.reduce((n, q) => n + q.score!, 0) / done.length), day: new Date(i.created_at).toISOString().slice(0, 10) }] : [];
  });
  if (!scores.length && !interviews.length) return { content: "Nothing to compare yet. Score your resume against a job or do a mock interview, and I’ll track how you improve.", follow_ups: ["Check my resume against a job", "Start interview practice"] };
  const [newest, ...older] = interviews;
  return {
    content: [scores.length && (scores.some(s => s.last > s.first) ? `Your score improved for ${scores.filter(s => s.last > s.first).length} of ${scores.length} jobs.` : `You’ve scored your resume for ${scores.length} job${scores.length === 1 ? "" : "s"}. Tailor it to raise a score.`),
      newest && (older.length ? `Your latest interview averaged ${newest.average}. Your first one averaged ${older.at(-1)!.average}.` : `Your first interview averaged ${newest.average}. Do another one to see your progress.`)].filter(Boolean).join(" "),
    card: { type: "table", columns: ["What", "First", "Latest", "Date"], rows: [
      ...scores.map(s => [`Resume for ${s.title}, ${s.company}`, String(s.first), String(s.last), s.day]), ...interviews.map(i => [`Mock ${i.kind}`, "–", String(i.average), i.day])] },
    follow_ups: ["What should I practice most?", "Start interview practice"]
  };
}

// ---- Groups for teachers and coaches ----

async function createGroup(owner: string, name: string | null): Promise<Reply> {
  if (!(await query("SELECT 1 FROM accounts WHERE owner_id=$1", [owner])).length) return { content: "Sign in first (top right), so you don’t lose your group. Then tell me the group’s name." };
  if (!name) return { content: "What should the group be called? For example: “Create a group called BCA Final Year”." };
  if ((await query("SELECT 1 FROM groups WHERE owner_id=$1", [owner])).length >= 20) return { content: "You already have 20 groups, which is the limit." };
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const code = Array.from({ length: 8 }, () => letters[randomInt(letters.length)]).join("");
  await query("INSERT INTO groups(owner_id,name,code) VALUES ($1,$2,$3)", [owner, name, code]);
  return { content: `Group **${name}** is ready. Ask members to send this message to Grill, with their own name:\n“Join group ${code} as Priya”\nYou’ll see their name, latest resume score, interview average and last active day. You won’t see their resumes or chats.`, follow_ups: ["Show my group"] };
}
async function joinGroup(owner: string, message: string, name: string | null): Promise<Reply> {
  const code = message.toUpperCase().match(/\b(?=[A-Z0-9]*[A-Z])[A-HJKMNP-Z2-9]{8}\b/g)?.slice(0, 5) ?? [];
  // Wrong guesses cost a request each, so codes cannot be tried in bulk.
  const [group] = await query<{ id: string; name: string; code: string }>("SELECT id,name,code FROM groups WHERE code=ANY($1::text[])", [code]);
  if (!group) return { content: "I couldn’t find that group. Check the 8-character code and send it like this: “Join group ABCD2345 as Priya”." };
  if (!name) return { content: `What name should **${group.name}** see? Send: “Join group ${group.code} as Your Name”.` };
  await query("INSERT INTO group_members(group_id,owner_id,name) VALUES ($1,$2,$3) ON CONFLICT (group_id,owner_id) DO UPDATE SET name=$3", [group.id, owner, name]);
  return { content: `You joined **${group.name}** as ${name}. The group’s owner can see your name, latest resume score, interview average and last active day, but not your resume or chats. Say “leave the group” to stop sharing.` };
}
async function groupReport(owner: string): Promise<Reply> {
  const rows = await query<{ group_name: string; code: string; name: string | null; score: number | null; interview: number | null; last_day: string | null }>(
    `SELECT g.name AS group_name,g.code,m.name,
       (SELECT t.score FROM ats_reports t JOIN jobs j ON j.id=t.job_id WHERE j.owner_id=m.owner_id ORDER BY t.created_at DESC LIMIT 1) AS score,
       (SELECT round(avg((q->>'score')::int))::int FROM interviews i, jsonb_array_elements(i.items) q WHERE i.owner_id=m.owner_id AND q ? 'score') AS interview,
       (SELECT to_char(max(c.created_at),'YYYY-MM-DD') FROM chat_messages c WHERE c.owner_id=m.owner_id) AS last_day
     FROM groups g LEFT JOIN group_members m ON m.group_id=g.id WHERE g.owner_id=$1 ORDER BY g.name,m.name LIMIT 300`, [owner]);
  if (!rows.length) return { content: "You don’t have a group yet. Say “Create a group called …” to start one." };
  const members = rows.filter(r => r.name);
  const codes = [...new Map(rows.map(r => [r.code, r.group_name]))].map(([code, name]) => `${name}: ${code}`).join("\n");
  return { content: `${members.length} member${members.length === 1 ? "" : "s"}. Join codes:\n${codes}`, card: members.length ? { type: "table", columns: ["Name", "Group", "Resume score", "Interview average", "Last active"], rows: members.map(r => [r.name!, r.group_name, r.score?.toString() ?? "–", r.interview?.toString() ?? "–", r.last_day ?? "–"]) } : null };
}

// ---- The agent ----

// Suggested replies always mean the same thing, so they skip the routing request.
const KNOWN: Record<string, Partial<ReturnType<typeof routeSchema.parse>> & { action: Action }> = {
  "What can you do?": { action: "help" }, "Check my resume against a job": { action: "score" }, "Tailor my resume to this job": { action: "tailor" }, "Compare my jobs": { action: "compare" },
  "Start interview practice": { action: "interview" }, "Continue practice": { action: "interview" }, "Run a mock interview": { action: "interview" }, "Practice again with new questions": { action: "interview" },
  "Start a behavioral interview": { action: "interview", interview_kind: "behavioral" }, "Skip this question": { action: "skip_question" }, "Stop practice": { action: "stop" },
  "Practice salary negotiation": { action: "salary_practice" }, "Collect my best stories": { action: "stories" }, "Make me a learning plan": { action: "learning_plan" },
  "Show my applications": { action: "applications" }, "Show my progress": { action: "progress" }, "Show my group": { action: "group_report" }, "Which careers suit me?": { action: "career_paths" }, "Is this job real?": { action: "job_check" },
  "Score my resume again": { action: "score" }, "What would a recruiter think of it?": { action: "recruiter_view" }, "Make me a prep sheet": { action: "prep_sheet" }, "Quiz me": { action: "quiz" }, "Find jobs that fit my resume": { action: "find_jobs" },
  "Write a cover letter": { action: "write" }, "Write a follow-up email": { action: "write" },
  ...Object.fromEntries(["Give me a hint", "What is still missing?", "What should I improve next?", "What should I practice most?", "What should I improve in my resume?", "What is missing from it?", "I don’t have a resume yet", "Build a resume with me", "How do I answer “Tell me about yourself”?", "What questions should I prepare for?", "What should I learn to fit all of them?"].map(q => [q, { action: "answer" as const }]))
};
const HELP: Reply = {
  content: "I do everything here in the chat. Type, speak, attach a file or paste a link.",
  card: { type: "report", sections: [
    { heading: "Resume", items: ["Score it against a job and list missing keywords", "Tailor it, change it, or build one from scratch, then save it as PDF or Word", "Show it through a recruiter’s eyes, or strengthen weak bullet points", "Review your LinkedIn profile"] },
    { heading: "Jobs", items: ["Find open jobs that fit your resume, with links", "Read a job from a link", "Compare several jobs", "Check a posting for scam signs", "Write cover letters, emails and form answers", "Track applications and remind you to follow up", "Compare job offers"] },
    { heading: "Interviews", items: ["HR, technical, behavioral, manager or coding rounds, at easy, medium or hard level", "Live voice interviews with feedback on how you speak", "Salary negotiation role play", "Save your best stories", "A prep sheet before the day, and quizzes on any topic", "Honest answers about gaps, layoffs or low marks"] },
    { heading: "Growing", items: ["Learning plans, project ideas and career paths", "Your progress over time", "Groups for teachers and coaches: “Create a group called …”"] }] },
  follow_ups: ["Check my resume against a job", "Run a mock interview", "Which careers suit me?"]
};

/** True for "I built the order service with Node.js", false for "can you explain this" or "tell me more". */
export function isStatement(s: string): boolean {
  return !s.includes("?") && s.trim().split(/\s+/).length >= 8 &&
    !/^(ok(ay)?[, ]+|so[, ]+|please[, ]+)*(can|could|would|will|do|does|is|are|should|what|why|how|when|which|who|tell|explain|show|give|help|write|make|add|change|update|remove|let'?s|i (want|need|don'?t understand))\b/i.test(s.trim());
}


/** Contact details plus the usual resume headings, without the phrases job posts use. */
export const looksLikeResume = (text: string) => /[\w.+-]+@[\w-]+\.\w+|\+?\d[\d ()-]{8,}\d/.test(text)
  && new Set([...text.matchAll(/^\W*(?:(?:work|professional|technical|key) )?(experience|employment|education|skills|projects|summary|certifications)\W*$/gim)].map(m => m[1].toLowerCase())).size >= 2
  && !/\b(we are (looking|hiring|seeking)|responsibilities:|requirements:|about the role|you will|apply now)\b/i.test(text);
const JOB_SIGNS = [/\b(job )?(requirements|responsibilities|qualifications)\b/i, /\bwhat (you(['’]ll| will)|we(['’]re| are)|you bring)\b/i, /\bnice[ -]to[ -]haves?\b|\bpreferred\b|\ba plus\b/i, /\babout (us|the (role|job|company|team))\b/i,
  /\d\+?\s*(-\s*\d+\s*)?years?\b.{0,40}\bexperience\b|\bexperience (with|in)\b/i, /\bwe(['’]re| are) (looking|hiring|seeking|building)\b|\bwe offer\b|\bbenefits\b|\bsalary\b/i, /\b(full[ -]time|part[ -]time|hybrid|on-?site|remote)\b/i];
/** A long message with the usual parts of a job posting, and not a resume. */
export const looksLikeJob = (text: string) => text.length >= 300 && text.split(/\r?\n/).filter(l => l.trim()).length >= 5 && !looksLikeResume(text) && JOB_SIGNS.filter(r => r.test(text)).length >= 3;
/** What the person wants done with a pasted job is in the first or last line, if they said anything. */
const ASKS = /\b(tailor|rewrite|optimi[sz]e|customi[sz]e|cover letter|write|compare|interview|practi[cs]e|quiz|prep|real|fake|scam|legit|plan|projects?|applied)\b/i;
const short = (s: string, n: number) => s.length > n ? `${s.slice(0, n)}…` : s;
const describe = (m: ChatMessage) => short([m.content, m.card && cardToText(m.card)].filter(Boolean).join("\n"), 1800);
const LINK = /https?:\/\/[^\s<>"')\]]+/i;

export async function runAgent(owner: string, { message, file, voice, speech = null }: Incoming): Promise<ChatMessage[]> {
  const ws = await getWorkspace(owner);
  let [cv, job, interview] = await Promise.all([ws.cv_id ? getCv(ws.cv_id, owner) : null, ws.job_id ? getJob(ws.job_id, owner) : null, getInterview(owner)]);
  const [history, jobs, stories] = await Promise.all([listChat(owner, 40), listJobs(owner), listStories(owner)]);
  const question = interview ? interview.items[currentIndex(interview)] ?? null : null;
  const lines = message.split(/\r?\n/);

  // Inside a role play every message belongs to it until the person stops.
  // A job found here comes with its full text, because the job site doesn't let servers read its pages.
  const link = message.match(LINK)?.[0], listed = history.flatMap(m => m.card?.type === "jobs" ? m.card.jobs : []).find(j => j.url === link);
  const known = file ? undefined : listed && message === `Score my resume against this job: ${link}` ? { action: "score" as const } : KNOWN[message];
  const inRolePlay = ws.mode === "salary" && !file && !known;
  let route = routeSchema.parse(known ?? { action: "answer" });
  if (inRolePlay) route.action = /^\W*(stop|end|quit|exit|finish|feedback|enough|i('| a)?m done|bas)\b/i.test(message) ? "stop" : "salary_practice";
  else if (!known) {
    await spend(owner);
    route = await generateJson({
      system: routePrompt,
      input: {
        message_lines: lines.map((text, i) => ({ line: i + 1, text })), attachment: file ? { name: file.name, beginning: file.text.slice(0, 2500) } : null,
        has_resume: !!cv, current_job: job && `${job.title}, ${job.company}`,
        jobs: jobs.map((j, i) => ({ number: i + 1, title: j.title, company: j.company })), interview_question: question?.question ?? null,
        recent: history.slice(-6).map(m => ({ role: m.role, content: short(describe(m), 400) }))
      },
      schema: routeSchema
    });
  }

  // The model sometimes leaves the attachment out, and a missed resume is confusing, so the text itself decides.
  if (file) route.attachment = looksLikeResume(file.text) ? "resume" : route.attachment ?? "other";

  // The same goes for a pasted job: missing it would answer about the wrong thing.
  if (!route.job_lines?.length && !route.resume_lines && looksLikeJob(message)) {
    route.job_lines = [{ from: 1, to: lines.length }];
    const said = lines.filter(l => l.trim());
    if (![said[0], said.at(-1)!].some(l => l.length < 160 && ASKS.test(l))) route.action = "score";
  }

  const pasted = (r: { from: number; to: number }) => { const text = lines.slice(Math.max(0, r.from - 1), r.to).join("\n").trim(); return text.length >= 60 ? [text] : []; };
  const resumeText = file && route.attachment === "resume" ? file.text : route.resume_lines ? pasted(route.resume_lines)[0] : undefined;
  const jobTexts = file && route.attachment === "job" ? [file.text] : (route.job_lines ?? []).flatMap(pasted);
  if (listed && !jobTexts.length && (known || route.reads_job_link)) jobTexts.push(listed.text);
  else if (link && route.reads_job_link && !jobTexts.length) jobTexts.push(await readJobLink(link));

  const picked = route.use_job ? jobs[route.use_job - 1] : undefined;
  if (picked) { job = await getJob(picked.id, owner); ws.job_id = job?.id ?? null; }
  if (resumeText) { cv = await createCv(owner, file && route.attachment === "resume" ? file.name : "Pasted resume", resumeText); ws.cv_id = cv.id; await saveWorkspace(owner, ws); }
  const added: Job[] = [];
  for (const text of jobTexts) { job = await createJob(owner, cv?.id ?? null, text); added.push(job); ws.job_id = job.id; await saveWorkspace(owner, ws); }

  let action: Action = route.action;
  // Sharing a resume or a job is a request for a score unless the person asked for something specific.
  const shared = !!(resumeText || added.length || picked);
  if (shared && job && ["answer", "answer_interview", "build_resume", "edit_resume", "help"].includes(action) && !(picked && !added.length && action === "answer")) action = "score";
  if (added.length > 1 && action === "score") action = "compare";
  // During practice, a statement is an answer. Only questions and requests go to the coach.
  if (question && !shared && !known && action === "answer" && isStatement(message)) action = "answer_interview";
  if (action === "answer_interview" && !question) action = "answer";
  if (action === "build_resume" && cv) action = "tailor";
  if (ws.mode && action !== "salary_practice" && action !== "stop") ws.mode = null;

  const needsResume: Reply = {
    content: added.length ? `I’ve read the job: ${job!.title} at ${job!.company}. Now attach your resume or paste it here, and I’ll score it and show what’s missing.` : "I need your resume for that. Attach a PDF or DOCX, or paste the text here. If you don’t have one yet, tell me about your work and education and I’ll build it.",
    follow_ups: added.length ? ["Is this job real?", "I don’t have a resume yet"] : ["I don’t have a resume yet"]
  };
  const needsJob = (what: string): Reply => ({ content: `Paste the job description here, or send its link, and I’ll ${what}.` });
  const resumeNow = async () => cv ? await latestVersion(job?.id ?? null, cv.id) ?? cv.content : null;
  const conversation = (n: number) => history.slice(-n).map(m => ({ role: m.role, content: describe(m) }));

  const coach = async (text: string): Promise<Reply> => {
    const report = job && cv ? await latestReport(job.id, cv.id) : null;
    await spend(owner);
    const output = await generateJson({
      system: coachPrompt,
      input: {
        cv: await resumeNow(), job: job && { title: job.title, company: job.company, description: job.description },
        match_report: report && {
          score: report.score, parts: report.report.parts, missing_keywords: report.report.keywords.filter(k => k.status === "missing").map(k => k.term),
          requirements: report.report.requirements.map(r => ({ requirement: r.requirement, status: r.status })),
          failed_checks: report.report.checks.filter(c => !c.ok).map(c => c.label), fixes: report.report.fixes
        },
        other_jobs: jobs.filter(j => j.id !== job?.id).map(j => ({ title: j.title, company: j.company, score: j.ats_score })),
        stories, interview_question: question?.question ?? null, attachment: file && route.attachment === "other" ? file.text.slice(0, 20000) : null,
        conversation: conversation(12), question: text
      },
      schema: chatSchema
    });
    return { content: output.answer, follow_ups: output.follow_ups };
  };
  const report = async (skill: ReportSkill): Promise<Reply> => {
    const { needs, prompt } = reportSkills[skill];
    if (needs === "cv" && !cv) return needsResume;
    if (needs === "job" && !job) return needsJob("check it");
    const match = job && cv ? await latestReport(job.id, cv.id) : null;
    await spend(owner);
    const output = await generateJson({
      system: prompt, schema: reportSchema,
      input: {
        request: message, today: new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), cv: await resumeNow(), job: job && { title: job.title, company: job.company, description: job.description },
        missing_keywords: match?.report.keywords.filter(k => k.status === "missing").map(k => ({ term: k.term, priority: k.priority })) ?? null,
        attachment: file && route.attachment === "other" ? file.text.slice(0, 20000) : null, stories,
        // Earlier reports are left out, because the model tends to repeat them.
        conversation: skill === "salary_feedback" ? conversation(24) : history.slice(-6).map(m => ({ role: m.role, content: short(m.content, 1800) }))
      }
    });
    if (cv && ["recruiter_view", "improve_bullets", "linkedin", "prep_sheet", "tough_questions"].includes(skill)) {
      const known = `${cv.content}\n${provenFacts(cv)}`, missing = match?.report.keywords.filter(k => k.status === "missing").flatMap(k => k.options ?? [k.term]) ?? [];
      output.sections.forEach(s => { s.items = s.items.map(i => honestAdvice(i, known, missing)); });
    }
    return { content: output.summary, card: { type: "report", sections: output.sections }, follow_ups: output.follow_ups };
  };

  const replies: Reply[] = [];
  const say = (...r: Reply[]) => { replies.push(...r); };
  switch (action) {
    case "help": say(HELP); break;
    case "score":
      if (!cv) say(needsResume); else if (!job) say(needsJob("score your resume against it"));
      else say(scoreReply(job, await scoreResume(owner, job, cv.id, await latestVersion(job.id, cv.id) ?? cv.content)));
      break;
    case "compare": {
      const ids = added.length > 1 ? added.map(j => j.id) : [...new Set([...added.map(j => j.id), ...jobs.map(j => j.id)])].slice(0, 5);
      if (!cv) say(needsResume);
      else if (ids.length < 2) say({ content: "Paste two or more job descriptions, in one message or one by one, and I’ll compare them." });
      else say(await compareJobs(owner, cv, ids));
      break;
    }
    case "tailor": say(cv ? await rewriteResume(owner, cv, job) : needsResume); break;
    case "edit_resume": {
      // Only what the person says they did counts as evidence. Asking for a skill is not having it.
      const facts = route.adds_facts ? statedFacts(message) : "";
      const unproven = cv ? unprovenSkills(message, `${cv.content}\n${provenFacts(cv)}\n${facts}`, job?.keywords ?? []) : [];
      if (unproven.length) {
        const skills = unproven.join(" and ");
        say({ content: `I haven’t added ${skills}, because nothing in your resume shows it. If you have used ${unproven.length > 1 ? "them" : "it"}, tell me where and what you did, for example: “I used ${unproven[0]} at … to …”. Then I’ll add it.`, follow_ups: ["Make me a learning plan"] });
        break;
      }
      if (cv && facts) {
        cv.facts = [cv.facts, facts].filter(Boolean).join("\n").slice(-8000);
        await query("UPDATE cvs SET facts=$2 WHERE id=$1", [cv.id, cv.facts]);
      }
      say(cv ? await rewriteResume(owner, cv, job, message) : needsResume); break;
    }
    case "build_resume": {
      const source = [...history.filter(m => m.role === "user").map(m => m.content), message].join("\n").slice(-30000);
      if (source.length < 120) { say(await coach(message)); break; }
      await spend(owner);
      const { content, notes } = await optimizeResume(source);
      cv = await createCv(owner, "Resume built in chat", content);
      ws.cv_id = cv.id;
      say({ content: "I built this from what you told me. Tell me anything to add or change.", card: { type: "resume", content, notes: { reverted: notes.reverted, omitted: [] }, before: null, after: null }, follow_ups: ["What is missing from it?", "Check my resume against a job"] });
      break;
    }
    case "interview":
      if (question && !route.interview_kind && !route.interview_level && !shared) say(askNext(interview!));
      else {
        const kind = route.interview_kind ?? (job ? "job" : "hr");
        say(...await startInterview(owner, cv, job, kind, route.interview_level ?? "medium", message));
      }
      break;
    case "answer_interview": case "skip_question":
      if (!interview || !question) { say({ content: "There’s no interview running. Want to start one?", follow_ups: ["Start interview practice"] }); break; }
      if (action === "answer_interview") say(await scoreInterviewAnswer(owner, interview, message, voice ? speech : null));
      else { question.skipped = true; await saveInterview(interview); }
      say(currentIndex(interview) >= 0 ? askNext(interview) : await finishInterview(interview));
      break;
    case "stop":
      if (ws.mode === "salary") { ws.mode = null; say(history.at(-1)?.role === "coach" && history.length > 2 ? await report("salary_feedback") : { content: "Okay, role play over." }); }
      else if (interview) say(await finishInterview(interview));
      else say({ content: "Nothing is running right now. What would you like to do next?", follow_ups: ["Start interview practice", "What can you do?"] });
      break;
    case "salary_practice": {
      const starting = ws.mode !== "salary";
      if (interview) { interview.active = false; await saveInterview(interview); }
      ws.mode = "salary";
      await spend(owner);
      const output = await generateJson({
        system: salaryPrompt, schema: chatSchema,
        input: { job: job && { title: job.title, company: job.company }, cv: cv?.content.slice(0, 6000) ?? null, conversation: starting ? [] : conversation(16), last_message: message }
      });
      if (starting) say({ content: "I’ll play the HR manager. The numbers are made up for practice. Say “stop” any time and I’ll give you feedback." });
      say({ content: output.answer, follow_ups: starting ? [] : ["Stop and give me feedback"] });
      break;
    }
    case "find_jobs": say(cv ? await searchJobs(owner, (await resumeNow())!, message) : needsResume); break;
    case "quiz": say(await makeQuiz(owner, cv, job, message)); break;
    case "stories": say(await collectStories(owner, cv, history)); break;
    case "write": say(cv ? await write(owner, cv, job, message) : needsResume); break;
    case "track": say(await track(owner, job, route.status ?? "applied", route.company || null, route.role || null)); break;
    case "applications": say(await showApplications(owner)); break;
    case "progress": say(await showProgress(owner)); break;
    case "create_group": say(await createGroup(owner, route.name || null)); break;
    case "join_group": say(await joinGroup(owner, message, route.name || null)); break;
    case "group_report": say(await groupReport(owner)); break;
    case "leave_group": {
      const left = await query("DELETE FROM group_members WHERE owner_id=$1 RETURNING group_id", [owner]);
      say({ content: left.length ? "Done. You left your groups and they can no longer see your scores." : "You’re not in any group." }); break;
    }
    case "learning_plan": case "job_check": case "recruiter_view": case "improve_bullets": case "career_paths": case "project_ideas": case "linkedin": case "prep_sheet": case "tough_questions": case "compare_offers": say(await report(action)); break;
    default: say(await coach(message || (resumeText ? "Review my resume. What works, and what should I fix first?" : "What do you think of this file?")));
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
