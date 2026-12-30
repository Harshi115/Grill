import { query } from "./db";
import type { AtsReport, ChatMessage, Cv, Job, JobSummary, Requirement, DrillQuestion, ResumeVersion, VoiceSample, Draft, Gap } from "./types";

export const listCvs = (owner: string) => query<Pick<Cv, "id" | "name" | "created_at">>(
  "SELECT id, name, created_at FROM cvs WHERE owner_id=$1 ORDER BY created_at DESC", [owner]);
export async function getCv(id: string, owner: string) {
  return (await query<Cv>("SELECT * FROM cvs WHERE id=$1 AND owner_id=$2", [id, owner]))[0] ?? null;
}
export async function getJob(id: string, owner: string) {
  return (await query<Job>("SELECT * FROM jobs WHERE id=$1 AND owner_id=$2", [id, owner]))[0] ?? null;
}
export const listJobs = (owner: string) => query<JobSummary>(`
  SELECT j.*, count(DISTINCT r.id)::int AS requirement_count,
    count(DISTINCT r.id) FILTER (WHERE r.priority='must-have')::int AS must_count,
    count(DISTINCT q.id)::int AS question_count,
    count(DISTINCT a.question_id)::int AS practiced_count,
    (SELECT score FROM ats_reports t WHERE t.job_id=j.id ORDER BY t.created_at DESC LIMIT 1) AS ats_score
  FROM jobs j LEFT JOIN requirements r ON r.job_id=j.id
  LEFT JOIN questions q ON q.requirement_id=r.id
  LEFT JOIN answers a ON a.question_id=q.id
  WHERE j.owner_id=$1
  GROUP BY j.id ORDER BY j.created_at DESC`, [owner]);
export const getRequirements = (id: string) => query<Requirement>(
  "SELECT * FROM requirements WHERE job_id=$1 ORDER BY position", [id]);
export const getDrillQuestions = (id: string) => query<DrillQuestion>(`
  SELECT r.*, q.id AS question_id, q.question, q.rubric,
         CASE WHEN a.id IS NULL THEN NULL ELSE to_jsonb(a) END AS latest_answer
  FROM requirements r JOIN questions q ON q.requirement_id=r.id
  LEFT JOIN LATERAL (
    SELECT * FROM answers WHERE question_id=q.id ORDER BY created_at DESC, id DESC LIMIT 1
  ) a ON true
  WHERE r.job_id=$1 ORDER BY r.position`, [id]);
export const listVoiceSamples = (owner: string) => query<VoiceSample>(
  "SELECT * FROM voice_samples WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 10", [owner]);
export const listDrafts = (id: string) => query<Draft>(
  "SELECT * FROM drafts WHERE job_id=$1 ORDER BY created_at DESC", [id]);
export const getGaps = (owner: string) => query<Gap>(
  "SELECT skill_tag,jobs_count,assessed_jobs,gap_jobs FROM skill_gaps WHERE owner_id=$1 ORDER BY gap_jobs DESC, jobs_count DESC, skill_tag ASC", [owner]);
export const listFullCvs = (owner: string) => query<Cv>(
  "SELECT * FROM cvs WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 20", [owner]);
// The functions below take a job ID that the caller has already checked with getJob.
export const listAtsReports = (jobId: string) => query<AtsReport>(
  "SELECT t.*, c.name AS cv_name FROM ats_reports t JOIN cvs c ON c.id=t.cv_id WHERE t.job_id=$1 ORDER BY t.created_at DESC LIMIT 10", [jobId]);
export async function getResumeVersion(jobId: string) {
  return (await query<ResumeVersion>("SELECT * FROM resume_versions WHERE job_id=$1 ORDER BY created_at DESC LIMIT 1", [jobId]))[0] ?? null;
}
export async function listChat(owner: string, jobId: string | null, limit = 60) {
  return (await query<ChatMessage>(
    "SELECT id::int,role,content,follow_ups FROM chat_messages WHERE owner_id=$1 AND job_id IS NOT DISTINCT FROM $2::uuid ORDER BY id DESC LIMIT $3",
    [owner, jobId, limit])).reverse();
}
