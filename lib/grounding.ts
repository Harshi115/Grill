import type { z } from "zod";
import { FieldError } from "./field-error";
import type { draftSchema, extractionSchema, questionsSchema } from "./schemas";

export function cvLines(cv: string): Array<{ line: number; text: string }> {
  return cv.split(/\r?\n/).map((text, i) => ({ line: i + 1, text: text.trim() })).filter(l => l.text);
}
const normalizeWhitespace = (s: string) => s.replace(/\s+/g, " ").trim();

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu) ?? []);
/** The line of the posting that a reworded quote came from, or null when nothing in the posting is close. */
function realLine(quote: string, lines: string[], least: number): string | null {
  const wanted = words(quote);
  const best = lines.map(line => { const has = words(line); return { line, share: [...wanted].filter(w => has.has(w)).length / (wanted.size || 1), size: has.size }; })
    .sort((a, b) => b.share - a.share || a.size - b.size)[0];
  return best && wanted.size && best.share >= least ? best.line : null;
}
/** Replaces reworded quotes with the posting's own line, and drops requirements the posting does not support. */
export function verifyExtraction(result: z.infer<typeof extractionSchema>, description: string) {
  const source = normalizeWhitespace(description);
  const lines = description.split(/\r?\n|(?<=[.;!?])\s+/).map(l => l.trim()).filter(Boolean);
  const requirements = result.requirements.flatMap(r => {
    const quote = normalizeWhitespace(r.source_quote);
    if (quote && source.includes(quote)) return [r];
    const line = realLine(r.source_quote, lines, 0.6) ?? realLine(r.requirement, lines, 0.6);
    return line ? [{ ...r, source_quote: line.slice(0, 1500) }] : [];
  });
  if (!requirements.length) throw new FieldError("requirements", "none of these appear in the job description", result.requirements.map(r => r.requirement));
  return { ...result, requirements };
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
      if (!source || !source.includes(quote) || !quote.trim()) throw new FieldError("segments.evidence.quote", `this is not an exact quote from line ${line} of the resume`, quote);
    }
  }
}
