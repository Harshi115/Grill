import { query } from "./db";
import type { Application, AtsResult, Card, ChatContext, ChatMessage, Cv, Interview, Job, JobSummary, Requirement, Story, Workspace } from "./types";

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
  return (await query<Workspace>("SELECT cv_id,job_id,mode FROM workspaces WHERE owner_id=$1", [owner]))[0] ?? { cv_id: null, job_id: null, mode: null };
}
export const saveWorkspace = (owner: string, w: Workspace) => query(
  `INSERT INTO workspaces(owner_id,cv_id,job_id,mode) VALUES ($1,$2,$3,$4)
   ON CONFLICT (owner_id) DO UPDATE SET cv_id=$2,job_id=$3,mode=$4`, [owner, w.cv_id, w.job_id, w.mode]);
/** Starts a fresh conversation. The resume, saved jobs, stories and applications stay. */
export async function newChat(owner: string) {
  await query("DELETE FROM chat_messages WHERE owner_id=$1", [owner]);
  await query("UPDATE interviews SET active=false WHERE owner_id=$1", [owner]);
  await saveWorkspace(owner, { ...await getWorkspace(owner), job_id: null, mode: null });
}

export async function getContext(owner: string): Promise<ChatContext> {
  const w = await getWorkspace(owner);
  const [cv, job, due, interview] = await Promise.all([
    w.cv_id ? getCv(w.cv_id, owner) : null, w.job_id ? getJob(w.job_id, owner) : null,
    query<{ n: number }>("SELECT count(*)::int AS n FROM applications WHERE owner_id=$1 AND follow_up<=current_date", [owner]), getInterview(owner)]);
  return { resume: cv?.name ?? null, job: job ? `${job.title}, ${job.company}` : null, due: due[0].n, practicing: !!interview || w.mode === "salary" };
}
export async function listChat(owner: string, limit = 200) {
  return (await query<ChatMessage>(
    "SELECT id::int,role,content,follow_ups,card FROM chat_messages WHERE owner_id=$1 ORDER BY id DESC LIMIT $2", [owner, limit])).reverse();
}
export async function getInterview(owner: string) {
  return (await query<Interview>("SELECT * FROM interviews WHERE owner_id=$1 AND active ORDER BY created_at DESC LIMIT 1", [owner]))[0] ?? null;
}
export const listInterviews = (owner: string) => query<Interview>(
  "SELECT * FROM interviews WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 30", [owner]);
export const listStories = async (owner: string) => (await query<{ story: Story }>("SELECT story FROM stories WHERE owner_id=$1", [owner])).map(r => r.story);
export const listApplications = (owner: string) => query<Application>(
  `SELECT id,job_id,title,company,status,to_char(status_date,'YYYY-MM-DD') AS status_date,to_char(follow_up,'YYYY-MM-DD') AS follow_up,coalesce(follow_up<=current_date,false) AS due
   FROM applications WHERE owner_id=$1 ORDER BY due DESC, status_date DESC, title LIMIT 50`, [owner]);

// The functions below take job IDs that were already checked against the owner.
export const getRequirements = (jobId: string) => query<Requirement>(
  "SELECT * FROM requirements WHERE job_id=$1 ORDER BY position", [jobId]);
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
