import type { z } from "zod";
import type { draftSchema, extractionSchema, questionsSchema } from "./schemas";

export function cvLines(cv: string): Array<{ line: number; text: string }> {
  return cv.split(/\r?\n/).map((text, i) => ({ line: i + 1, text: text.trim() })).filter(l => l.text);
}
const normalizeWhitespace = (s: string) => s.replace(/\s+/g, " ").trim();

export function verifyExtraction(result: z.infer<typeof extractionSchema>, description: string) {
  const source = normalizeWhitespace(description);
  for (const requirement of result.requirements) {
    if (!source.includes(normalizeWhitespace(requirement.source_quote))) {
      throw new Error("Requirement quote does not appear in the job description");
    }
  }
}
export function verifyQuestions(result: z.infer<typeof questionsSchema>, ids: string[]) {
  const returned = result.questions.map(q => q.requirement_id);
  if (returned.length !== ids.length || new Set(returned).size !== ids.length || ids.some(id => !returned.includes(id))) {
    throw new Error("Expected exactly one question per requirement");
  }
}
export function verifyDraft(result: z.infer<typeof draftSchema>, lines: ReturnType<typeof cvLines>) {
  const map = new Map(lines.map(l => [l.line, l.text]));
  for (const segment of result.segments) {
    if (segment.kind !== "claim") continue;
    for (const { line, quote } of segment.evidence) {
      // Exact non-empty source substring on the cited physical line.
      const source = map.get(line);
      if (!source || !source.includes(quote) || !quote.trim()) throw new Error("Invalid CV evidence");
    }
  }
}
