export type Priority = "must-have" | "nice-to-have";

export interface Cv { id: string; name: string; content: string; facts: string; created_at: string }
export interface Job {
  id: string; cv_id: string | null; title: string; company: string; description: string; created_at: string;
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
/** covered: a tool in the CV proves it (GitHub Actions for CI). similar: the CV has a tool that does the same job (Jest for Vitest). */
export type KeywordStatus = "exact" | "covered" | "variant" | "similar" | "missing";
/** `options` is set when the job accepts any one of several skills. */
export interface KeywordResult extends Keyword { status: KeywordStatus; found: string | null; options?: string[] }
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
/** `diff` is computed by resumeDiff. `unchanged` says why when a rewrite altered nothing. Cards saved before these existed have neither. */
export interface ResumeNotes { diff?: string[]; unchanged?: string; reverted: string[]; omitted: string[] }

export interface Workspace { cv_id: string | null; job_id: string | null; mode: string | null }
export interface Speech { seconds: number; words: number; fillers: { word: string; count: number }[] }
export interface InterviewItem {
  question: string; tests: string; rubric: string[];
  answer?: string; score?: number; strengths?: string[]; missing?: string[]; skipped?: boolean; speech?: Speech | null
}
export interface Interview { id: string; job_id: string | null; kind: string; level: string; items: InterviewItem[]; active: boolean; created_at: string }
export interface Story { title: string; situation: string; task: string; action: string; result: string; fits: string[] }
export interface QuizQuestion { question: string; options: string[]; answer: number; why: string }
export interface Application { id: string; job_id: string | null; title: string; company: string; status: string; status_date: string; follow_up: string | null; due: boolean }
/** `matches` are resume skills that the posting mentions. `text` is the posting, kept so it can be scored later. */
export interface JobListing { title: string; company: string; location: string; posted: string; url: string; matches: string[]; text: string }
export type Card =
  | { type: "sent"; file?: string; voice?: boolean }
  | { type: "score"; report: AtsResult }
  | { type: "resume"; content: string; notes: ResumeNotes; before: number | null; after: number | null }
  | { type: "question"; number: number; total: number; requirement: string; kind: string; level: string }
  | { type: "feedback"; score: number; strengths: string[]; missing: string[]; rubric: string[]; speech: Speech | null }
  | { type: "interview_report"; average: number; answered: number; total: number; weakest: { question: string; score: number; missing: string[] }[]; strongest: string | null; speech: Speech | null }
  | { type: "draft"; segments: DraftSegment[] }
  | { type: "report"; sections: { heading: string; items: string[] }[] }
  | { type: "table"; columns: string[]; rows: string[][]; reminders?: { title: string; date: string }[] }
  | { type: "quiz"; topic: string; questions: QuizQuestion[] }
  | { type: "jobs"; jobs: JobListing[]; searches: { site: string; url: string }[] }
  | { type: "stories"; stories: Story[] };
export interface ChatMessage { id: number; role: "user" | "coach"; content: string; follow_ups: string[]; card: Card | null }
/** Shown above the message box so people know what the coach is working from. */
export interface ChatContext { resume: string | null; job: string | null; due: number; practicing: boolean }
