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

const range = z.object({ from: z.number().int(), to: z.number().int() }).nullish().catch(null);
export const ACTIONS = ["answer", "score", "tailor", "edit_resume", "build_resume", "interview", "answer_interview", "skip_question", "stop_interview", "write"] as const;
export const routeSchema = z.object({
  action: z.enum(ACTIONS).catch("answer"),
  resume_lines: range, job_lines: range,
  attachment: z.enum(["resume", "job", "other"]).nullish().catch(null),
  use_job: z.number().int().nullish().catch(null),
  adds_facts: z.boolean().catch(false)
});
export const transcriptSchema = z.object({ text: z.string().trim().max(12000) });

export const chatBodySchema = z.object({
  message: z.string().trim().max(40000).default(""),
  file: z.object({ name: text(200), text: text(40000) }).nullish(),
  voice: z.boolean().default(false)
}).refine(body => body.message || body.file, "Write a message or attach a file.");
export const deleteBodySchema = z.object({ confirm: z.literal("DELETE") });
