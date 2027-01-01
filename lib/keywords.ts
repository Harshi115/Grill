import { cleanKeywords } from "./ats";
import { query } from "./db";
import { FieldError } from "./field-error";
import { generateJson } from "./gemini";
import { extractKeywordsPrompt } from "./prompts/ats";
import { keywordsSchema } from "./schemas";
import type { Job, Keyword } from "./types";

export async function extractKeywords(description: string): Promise<Keyword[]> {
  const output = await generateJson({
    system: extractKeywordsPrompt, input: { job_description: description }, schema: keywordsSchema,
    validate: result => { if (!cleanKeywords(result, description).length) throw new FieldError("keywords", "none of these terms appear in the job description", result.keywords.map(k => k.term)); }
  });
  return cleanKeywords(output, description);
}

/** Reads the job's saved keywords, or extracts and saves them the first time. */
export async function jobKeywords(job: Job): Promise<Keyword[]> {
  if (job.keywords) return job.keywords;
  const keywords = await extractKeywords(job.description);
  const [row] = await query<{ keywords: Keyword[] }>(
    "UPDATE jobs SET keywords=coalesce(keywords,$2::jsonb) WHERE id=$1 RETURNING keywords", [job.id, JSON.stringify(keywords)]);
  return row?.keywords ?? keywords;
}
