import { query } from "./db";
import type { AtsResult, Card, ChatContext, ChatMessage, Cv, Job, JobSummary, Question, Requirement, Workspace } from "./types";

export async function getCv(id: string, owner: string) {
  return (await query<Cv>("SELECT * FROM cvs WHERE id=$1 AND owner_id=$2", [id, owner]))[0] ?? null;
}
export async function getJob(id: string, owner: string) {
  return (await query<Job>("SELECT * FROM jobs WHERE id=$1 AND owner_id=$2", [id, owner]))[0] ?? null;
}
export const listJobs = (owner: string) => query<JobSummary>(`
  SELECT j.id, j.title, j.company,
    (SELECT score FROM ats_reports t WHERE t.job_id=j.id ORDER BY t.created_at DESC LIMIT 1) AS ats_score
  FROM jobs j WHERE j.owner_id=$1 ORDER BY j.created_at DESC LIMIT 20`, [owner]);

export async function getWorkspace(owner: string): Promise<Workspace> {
  return (await query<Workspace>("SELECT cv_id,job_id,question_id,pending_job FROM workspaces WHERE owner_id=$1", [owner]))[0]
    ?? { cv_id: null, job_id: null, question_id: null, pending_job: null };
}
export const saveWorkspace = (owner: string, w: Workspace) => query(
  `INSERT INTO workspaces(owner_id,cv_id,job_id,question_id,pending_job) VALUES ($1,$2,$3,$4,$5)
   ON CONFLICT (owner_id) DO UPDATE SET cv_id=$2,job_id=$3,question_id=$4,pending_job=$5`,
  [owner, w.cv_id, w.job_id, w.question_id, w.pending_job]);

export async function getContext(owner: string): Promise<ChatContext> {
  const w = await getWorkspace(owner);
  const [cv, job] = await Promise.all([w.cv_id ? getCv(w.cv_id, owner) : null, w.job_id ? getJob(w.job_id, owner) : null]);
  return { resume: cv?.name ?? null, job: job ? `${job.title}, ${job.company}` : null };
}
export async function listChat(owner: string, limit = 200) {
  return (await query<ChatMessage>(
    "SELECT id::int,role,content,follow_ups,card FROM chat_messages WHERE owner_id=$1 ORDER BY id DESC LIMIT $2", [owner, limit])).reverse();
}

// The functions below take job and question IDs that were already checked against the owner.
export const getRequirements = (jobId: string) => query<Requirement>(
  "SELECT * FROM requirements WHERE job_id=$1 ORDER BY position", [jobId]);
export type PracticeQuestion = Question & { position: number; requirement: string; priority: string; skill_tag: string; answered: boolean };
export const listQuestions = (jobId: string) => query<PracticeQuestion>(`
  SELECT q.*, r.position, r.requirement, r.priority, r.skill_tag,
    EXISTS (SELECT 1 FROM answers a WHERE a.question_id=q.id) AS answered
  FROM questions q JOIN requirements r ON r.id=q.requirement_id WHERE r.job_id=$1 ORDER BY r.position`, [jobId]);
export async function latestReport(jobId: string, cvId: string) {
  return (await query<{ score: number; report: AtsResult }>(
    "SELECT score,report FROM ats_reports WHERE job_id=$1 AND cv_id=$2 ORDER BY created_at DESC LIMIT 1", [jobId, cvId]))[0] ?? null;
}
/** The newest rewritten version of this resume for this job (or for no job). */
export async function latestVersion(jobId: string | null, cvId: string) {
  return (await query<{ content: string }>(
    "SELECT content FROM resume_versions WHERE job_id IS NOT DISTINCT FROM $1::uuid AND cv_id=$2 ORDER BY created_at DESC LIMIT 1", [jobId, cvId]))[0]?.content ?? null;
}
export interface NewMessage { role: "user" | "coach"; content: string; follow_ups?: string[]; card?: Card | null }
