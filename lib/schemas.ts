import { z } from "zod";

/** For what people send. Too long is an error. */
const sent = (max: number) => z.string().trim().min(1).max(max);
// For what the model returns. Anything that can be repaired is repaired: long text and lists are cut, and blanks are dropped.
const text = (max: number) => z.string().trim().min(1).transform(s => s.slice(0, max).trim());
const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && !v.trim());
const list = <S extends z.ZodTypeAny>(item: S, max: number, min = 0) =>
  z.preprocess(v => isBlank(v) ? [] : [v].flat().filter(x => !isBlank(x)).slice(0, max), z.array(item).min(min));
/** Line numbers, also when written as "3" or "line 3". */
const lineNumbers = (max: number) => list(z.unknown(), 200).transform(v => v.map(n => typeof n === "number" ? n : parseInt(String(n).replace(/^\D+/, ""), 10)).filter(Number.isInteger).slice(0, max));
const priority = z.preprocess(v => /must|requir|essential|mandatory/i.test(String(v)) ? "must-have" : "nice-to-have", z.enum(["must-have", "nice-to-have"]));
/** "Node.js" becomes "node-js", "CI/CD" becomes "ci-cd" and "C#" becomes "csharp". */
export const slug = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\+\+/g, "pp").replace(/#/g, "sharp")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 48).replace(/-$/, "") || "general";

export const extractionSchema = z.object({
  title: text(160).catch("Untitled role"), company: text(160).catch("Unknown company"),
  requirements: list(z.object({
    requirement: text(500), priority, skill_tag: z.unknown().transform(v => slug(isBlank(v) ? "" : String(v))),
    source_quote: text(1500).catch("") // verifyExtraction finds the real line when this is missing or reworded
  }), 30, 1)
});

export const questionsSchema = z.object({
  questions: z.array(z.object({
    requirement_id: z.string().uuid(), question: text(700),
    rubric: z.array(text(350)).min(2).max(6)
  }).strict()).min(1).max(30)
}).strict();

export const scoreSchema = z.object({
  score: z.number().int().min(0).max(100),
  strengths: z.array(text(500)).max(8),
  missing: z.array(text(500)).max(8),
  feedback: text(1500)
}).strict();

const evidence = z.object({ line: z.number().int().positive(), quote: text(40000) }).strict();
export const draftSchema = z.object({
  segments: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("claim"), text: text(1000), evidence: z.array(evidence).min(1).max(5) }).strict(),
    z.object({ kind: z.literal("framing"), text: text(500), evidence: z.tuple([]) }).strict(),
    z.object({ kind: z.literal("gap"), text: z.string().trim().regex(/^\[needs your input: [^\]\r\n]+\]$/).max(500), evidence: z.tuple([]) }).strict()
  ])).min(1).max(20)
}).strict();

// Newer, more forgiving model schemas: unknown keys are dropped and facts are checked in code afterwards.
export const keywordsSchema = z.object({
  keywords: list(z.object({ term: text(60), variants: list(text(60), 8), priority }), 40, 1)
});
export const matchSchema = z.object({
  matches: list(z.object({
    requirement_id: z.coerce.string(), status: z.preprocess(v => typeof v === "string" ? v.trim().toLowerCase() : v, z.enum(["matched", "partial", "missing"])),
    lines: lineNumbers(20), advice: text(600).catch("")
  }), 40, 1),
  fixes: list(text(400), 8)
});
export const resumeSchema = z.object({
  sections: list(z.object({
    heading: text(60),
    items: z.preprocess(v => Array.isArray(v) ? v.filter(i => !isBlank(i?.text)) : v, list(z.object({
      type: z.enum(["text", "entry", "bullet"]).catch("text"), text: text(1500), lines: lineNumbers(60)
    }), 80))
  }), 15, 1)
});
export const chatSchema = z.object({ answer: text(8000), follow_ups: list(text(200), 4) });
export const jobSearchSchema = z.object({
  queries: list(text(60), 3, 1), level: z.enum(["entry", "mid", "senior"]).catch("mid"), skills: list(text(40), 15),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).nullable().catch(null), city: z.string().trim().min(1).max(60).nullable().catch(null)
});

const range = z.object({ from: z.number().int(), to: z.number().int() });
export const ACTIONS = ["answer", "help", "score", "compare", "tailor", "edit_resume", "build_resume", "interview", "answer_interview", "skip_question", "stop", "write",
  "salary_practice", "stories", "track", "applications", "progress", "create_group", "join_group", "leave_group", "group_report",
  "learning_plan", "job_check", "recruiter_view", "improve_bullets", "career_paths", "project_ideas", "linkedin",
  "prep_sheet", "tough_questions", "compare_offers", "quiz", "find_jobs"] as const;
export const INTERVIEW_KINDS = ["job", "hr", "technical", "behavioral", "manager", "coding"] as const;
export const LEVELS = ["easy", "medium", "hard"] as const;
export const STATUSES = ["saved", "applied", "interview", "offer", "rejected", "withdrawn"] as const;
export const routeSchema = z.object({
  action: z.enum(ACTIONS).catch("answer"),
  resume_lines: range.nullish().catch(null), job_lines: z.array(range).max(5).nullish().catch(null),
  attachment: z.enum(["resume", "job", "other"]).nullish().catch(null),
  reads_job_link: z.boolean().catch(false), use_job: z.number().int().nullish().catch(null), adds_facts: z.boolean().catch(false),
  interview_kind: z.enum(INTERVIEW_KINDS).nullish().catch(null), interview_level: z.enum(LEVELS).nullish().catch(null),
  status: z.enum(STATUSES).nullish().catch(null), company: z.string().trim().max(160).nullish().catch(null), role: z.string().trim().max(160).nullish().catch(null),
  name: z.string().trim().max(80).nullish().catch(null)
});
export const interviewSchema = z.object({
  questions: list(z.object({ question: text(3000), tests: text(500), rubric: list(text(350), 6, 2) }), 8, 3)
});
export const reportSchema = z.object({
  summary: text(1500),
  sections: list(z.object({ heading: text(120), items: list(text(900), 12, 1) }), 10, 1),
  follow_ups: list(text(200), 4)
});
export const storiesSchema = z.object({
  stories: z.array(z.object({
    title: text(120), situation: text(600), task: text(600), action: text(900), result: text(600),
    fits: list(text(200), 5, 1), lines: lineNumbers(30)
  })).max(8)
});
export const quizSchema = z.object({
  topic: text(120),
  questions: z.array(z.object({
    question: text(600), options: z.array(text(300)).length(4).refine(o => new Set(o.map(x => x.toLowerCase())).size === 4, "Options must differ"),
    answer: z.number().int().min(0).max(3), why: text(500)
  })).min(3).max(8)
});
export const transcriptSchema = z.object({
  text: z.string().trim().max(12000),
  fillers: z.array(z.object({ word: text(30), count: z.number().int().min(0).max(500) })).max(20).default([]).catch([])
});
const speech = z.object({ seconds: z.number().min(0).max(600), words: z.number().int().min(0).max(5000), fillers: z.array(z.object({ word: sent(30), count: z.number().int() })).max(20) });

export const chatBodySchema = z.object({
  message: z.string().trim().max(40000).default(""),
  file: z.object({ name: sent(200), text: sent(40000) }).nullish(),
  voice: z.boolean().default(false), speech: speech.nullish()
}).refine(body => body.message || body.file, "Write a message or attach a file.");
export const authBodySchema = z.discriminatedUnion("action", [
  ...(["signup", "signin"] as const).map(action => z.object({
    action: z.literal(action), email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
    password: z.string().min(action === "signup" ? 10 : 1, "Use at least 10 characters for your password.").max(200)
  })) as [z.ZodObject<{ action: z.ZodLiteral<"signup">; email: z.ZodString; password: z.ZodString }>, z.ZodObject<{ action: z.ZodLiteral<"signin">; email: z.ZodString; password: z.ZodString }>],
  z.object({ action: z.literal("signout") })
]);
export const docxBodySchema = z.object({ content: sent(40000), style: z.enum(["classic", "modern", "compact"]), kind: z.enum(["resume", "letter"]).default("resume") });
export const resumeBodySchema = z.object({ content: z.string().trim().min(30, "Your resume is too short to save.").max(40000) });
export const deleteBodySchema = z.object({ confirm: z.literal("DELETE") });
