export type Priority = "must-have" | "nice-to-have";

export interface Cv { id: string; name: string; content: string; created_at: string }
export interface Job {
  id: string; cv_id: string; title: string; company: string; description: string; created_at: string;
  keywords: Keyword[] | null
}
export interface JobSummary extends Job {
  requirement_count: number; must_count: number; question_count: number; practiced_count: number; ats_score: number | null
}
export interface Requirement {
  id: string; job_id: string; position: number; requirement: string; priority: Priority;
  skill_tag: string; source_quote: string
}
export interface Question {
  id: string; requirement_id: string; question: string; rubric: string[];
}
export interface Answer {
  id: string; question_id: string; response: string; score: number; strengths: string[];
  missing: string[]; feedback: string; created_at: string
}
export type DrillQuestion = Requirement & {
  question_id: string; question: string; rubric: string[]; latest_answer: Answer | null
}
export interface VoiceSample { id: string; content: string; created_at: string }
export interface Evidence { line: number; quote: string }
export type DraftSegment =
  | { kind: "claim"; text: string; evidence: Evidence[] }
  | { kind: "framing"; text: string; evidence: [] }
  | { kind: "gap"; text: string; evidence: [] };
export interface Draft {
  id: string; job_id: string; question: string; answer: string; segments: DraftSegment[]; created_at: string
}
export interface Gap { skill_tag: string; jobs_count: number; assessed_jobs: number; gap_jobs: number }

export interface Keyword { term: string; variants: string[]; priority: Priority }
export type KeywordStatus = "exact" | "variant" | "missing";
export interface KeywordResult extends Keyword { status: KeywordStatus; found: string | null }
export interface RequirementMatch {
  requirement: string; priority: Priority; status: "matched" | "partial" | "missing";
  evidence: string[]; advice: string
}
export interface ResumeCheck { label: string; ok: boolean; tip: string }
export interface AtsResult {
  score: number;
  parts: { keywords: number; requirements: number; structure: number };
  keywords: KeywordResult[]; requirements: RequirementMatch[]; checks: ResumeCheck[]; fixes: string[]
}
export interface AtsReport {
  id: string; job_id: string; cv_id: string; cv_name: string; score: number; report: AtsResult; created_at: string
}
export interface ResumeNotes { changes: string[]; reverted: string[]; omitted: string[] }
export interface ResumeVersion { id: string; job_id: string; cv_id: string; content: string; notes: ResumeNotes; created_at: string }
export interface ChatMessage { id: number; role: "user" | "coach"; content: string; follow_ups: string[] }
