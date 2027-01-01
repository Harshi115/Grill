// The whole scoring path without the database, so the chat and the evals run exactly the same code.
import type { z } from "zod";
import { buildReport, checkResume, matchKeywords, resolveMatches } from "./ats";
import { FieldError } from "./field-error";
import { generateJson } from "./gemini";
import { cvLines, verifyExtraction } from "./grounding";
import { matchRequirementsPrompt } from "./prompts/ats";
import { extractRequirementsPrompt } from "./prompts/extract-requirements";
import { extractionSchema, matchSchema } from "./schemas";
import type { AtsResult, Keyword, Requirement } from "./types";

export const extractJob = (description: string, knownTags: string[] = []) => generateJson({
  system: extractRequirementsPrompt, input: { job_description: description, known_skill_tags: knownTags },
  schema: extractionSchema, validate: result => verifyExtraction(result, description)
});

export function matchRequirements(saved: Requirement[], content: string) {
  // Short numbers, because the model can miscopy a long ID.
  const requirements = saved.map((r, i) => ({ ...r, id: String(i + 1) }));
  return generateJson({
    system: matchRequirementsPrompt,
    input: { requirements: requirements.map(r => ({ id: r.id, requirement: r.requirement, priority: r.priority })), cv_lines: cvLines(content) },
    schema: matchSchema,
    validate: result => {
      const ids = new Set(result.matches.map(m => m.requirement_id));
      const left = requirements.filter(r => !ids.has(r.id)).map(r => r.id);
      if (left.length) throw new FieldError("matches", `there is no match for requirement_id ${left.join(", ")}`, [...ids]);
    }
  }).then(output => ({ output, requirements }));
}

export const makeReport = (description: string, keywords: Keyword[], { output, requirements }: { output: z.infer<typeof matchSchema>; requirements: Requirement[] }, content: string): AtsResult =>
  buildReport(matchKeywords(keywords, content, description), resolveMatches(output, requirements, content), checkResume(content), output.fixes);
