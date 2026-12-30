export type Priority = "must-have" | "nice-to-have";

export interface Cv { id: string; name: string; content: string; facts: string; created_at: string }
export interface Job {
  id: string; cv_id: string; title: string; company: string; description: string; created_at: string;
  keywords: Keyword[] | null
}
export interface JobSummary { id: string; title: string; company: string; ats_score: number | null }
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
export interface Evidence { line: number; quote: string }
export type DraftSegment =
  | { kind: "claim"; text: string; evidence: Evidence[] }
  | { kind: "framing"; text: string; evidence: [] }
  | { kind: "gap"; text: string; evidence: [] };
export interface Draft {
  id: string; job_id: string; question: string; answer: string; segments: DraftSegment[]; created_at: string
}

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
export interface ResumeNotes { changes: string[]; reverted: string[]; omitted: string[] }

export interface Workspace { cv_id: string | null; job_id: string | null; question_id: string | null; pending_job: string | null }
export type Card =
  | { type: "sent"; file?: string; voice?: boolean }
  | { type: "score"; report: AtsResult }
  | { type: "resume"; content: string; notes: ResumeNotes; before: number | null; after: number | null }
  | { type: "question"; number: number; total: number; requirement: string }
  | { type: "feedback"; score: number; strengths: string[]; missing: string[]; rubric: string[] }
  | { type: "draft"; segments: DraftSegment[] };
export interface ChatMessage { id: number; role: "user" | "coach"; content: string; follow_ups: string[]; card: Card | null }
/** Shown above the message box so people know what the coach is working from. */
export interface ChatContext { resume: string | null; job: string | null }
