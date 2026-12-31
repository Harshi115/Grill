import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const tag = z.string().max(48).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const extractionSchema = z.object({
  title: text(160), company: text(160),
  requirements: z.array(z.object({
    requirement: text(500), priority: z.enum(["must-have", "nice-to-have"]),
    skill_tag: tag, source_quote: text(1500)
  }).strict()).min(1).max(30)
}).strict();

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
  keywords: z.array(z.object({
    term: text(60), variants: z.array(text(60)).max(8).default([]), priority: z.enum(["must-have", "nice-to-have"])
  })).min(1).max(40)
});
export const matchSchema = z.object({
  matches: z.array(z.object({
    requirement_id: z.string(), status: z.enum(["matched", "partial", "missing"]),
    lines: z.array(z.number().int()).max(20).default([]), advice: z.string().trim().max(600).default("")
  })).min(1).max(30),
  fixes: z.array(text(400)).max(8).default([])
});
export const resumeSchema = z.object({
  sections: z.array(z.object({
    heading: text(60),
    items: z.array(z.object({
      type: z.enum(["text", "entry", "bullet"]), text: text(1500), lines: z.array(z.number().int()).max(60).default([])
    })).max(80)
  })).min(1).max(15),
  changes: z.array(text(400)).max(10).default([])
});
export const chatSchema = z.object({ answer: text(8000), follow_ups: z.array(text(200)).max(4).default([]) });

const range = z.object({ from: z.number().int(), to: z.number().int() });
export const ACTIONS = ["answer", "help", "score", "compare", "tailor", "edit_resume", "build_resume", "interview", "answer_interview", "skip_question", "stop", "write",
  "salary_practice", "stories", "track", "applications", "progress", "create_group", "join_group", "leave_group", "group_report",
  "learning_plan", "job_check", "recruiter_view", "improve_bullets", "career_paths", "project_ideas", "linkedin",
  "prep_sheet", "tough_questions", "compare_offers", "quiz"] as const;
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
  questions: z.array(z.object({ question: text(3000), tests: text(500), rubric: z.array(text(350)).min(2).max(6) })).min(3).max(8)
});
export const reportSchema = z.object({
  summary: text(1500),
  sections: z.array(z.object({ heading: text(120), items: z.array(text(900)).min(1).max(12) })).min(1).max(10),
  follow_ups: z.array(text(200)).max(4).default([])
});
export const storiesSchema = z.object({
  stories: z.array(z.object({
    title: text(120), situation: text(600), task: text(600), action: text(900), result: text(600),
    fits: z.array(text(200)).min(1).max(5), lines: z.array(z.number().int()).max(30)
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
const speech = z.object({ seconds: z.number().min(0).max(600), words: z.number().int().min(0).max(5000), fillers: z.array(z.object({ word: text(30), count: z.number().int() })).max(20) });

export const chatBodySchema = z.object({
  message: z.string().trim().max(40000).default(""),
  file: z.object({ name: text(200), text: text(40000) }).nullish(),
  voice: z.boolean().default(false), speech: speech.nullish()
}).refine(body => body.message || body.file, "Write a message or attach a file.");
export const authBodySchema = z.discriminatedUnion("action", [
  ...(["signup", "signin"] as const).map(action => z.object({
    action: z.literal(action), email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
    password: z.string().min(action === "signup" ? 10 : 1, "Use at least 10 characters for your password.").max(200)
  })) as [z.ZodObject<{ action: z.ZodLiteral<"signup">; email: z.ZodString; password: z.ZodString }>, z.ZodObject<{ action: z.ZodLiteral<"signin">; email: z.ZodString; password: z.ZodString }>],
  z.object({ action: z.literal("signout") })
]);
export const docxBodySchema = z.object({ content: text(40000), style: z.enum(["classic", "modern", "compact"]), kind: z.enum(["resume", "letter"]).default("resume") });
export const resumeBodySchema = z.object({ content: z.string().trim().min(30, "Your resume is too short to save.").max(40000) });
export const deleteBodySchema = z.object({ confirm: z.literal("DELETE") });
