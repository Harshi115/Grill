import type { z } from "zod";
import { hasTerm } from "./ats";
import { generateJson } from "./gemini";
import { cvLines } from "./grounding";
import { optimizeResumePrompt } from "./prompts/optimize-resume";
import { resumeSchema } from "./schemas";
import type { Keyword, ResumeNotes } from "./types";

const stripBullet = (s: string) => s.replace(/^[\s•●▪◦*–—-]+/, "").trim();
const numbers = (s: string) => s.match(/\d+(?:[.,]\d+)*/g) ?? [];

/** Returns why a rewritten line is not supported by the original CV, or null when it is fine. */
export function unsupported(text: string, source: string, cv: string, keywords: Keyword[]): string | null {
  const known = new Set(numbers(source));
  const number = numbers(text).find(n => !known.has(n));
  if (number) return `number “${number}”`;
  const keyword = keywords.find(k => [k.term, ...k.variants].some(t => hasTerm(text, t)) && ![k.term, ...k.variants].some(t => hasTerm(cv, t)));
  if (keyword) return `“${keyword.term}”`;
  // Names of tools, companies and products: capitalized words that are not at the start of a sentence.
  // Other spellings of a skill the CV does show are fine (Postgres and PostgreSQL).
  const shown = keywords.map(k => [k.term, ...k.variants]).filter(terms => terms.some(t => hasTerm(cv, t)));
  const lower = [cv, ...shown.flat()].join("\n").toLowerCase();
  const name = [...text.matchAll(/(?<=[\p{L}\p{N},;:&/)]\s?)\b\p{Lu}[\p{L}\p{N}+#.]*/gu)]
    .map(m => m[0].replace(/\.+$/, "")).find(w => w.length > 1 && !lower.includes(w.toLowerCase()));
  return name ? `“${name}”` : null;
}

/** Checks every generated line against the CV lines it cites, and restores the original wording when it goes too far. */
export function groundResume(output: z.infer<typeof resumeSchema>, cv: string, keywords: Keyword[]): { content: string; notes: ResumeNotes } {
  const lines = cvLines(cv);
  const map = new Map(lines.map(l => [l.line, l.text]));
  const used = new Set<number>();
  const restored = new Set<number>();
  const reverted: string[] = [];
  const blocks: string[] = [];
  for (const section of output.sections) {
    const rows: string[] = [];
    for (const item of section.items) {
      const cited = [...new Set(item.lines)].filter(n => map.has(n));
      if (!cited.length) continue; // Nothing in the CV supports this line.
      const bullet = item.type === "bullet" ? "- " : "";
      const reason = unsupported(item.text, cited.map(n => map.get(n)).join("\n"), cv, keywords);
      cited.forEach(n => used.add(n));
      if (!reason) { rows.push(bullet + stripBullet(item.text).replace(/\s*\n\s*/g, " ")); continue; }
      reverted.push(`${item.text} (added ${reason})`);
      for (const n of cited) {
        if (restored.has(n)) continue;
        restored.add(n);
        rows.push(bullet + stripBullet(map.get(n)!));
      }
    }
    if (!rows.length) continue;
    const header = /^(header|contact|contact information)$/i.test(section.heading.trim());
    blocks.push((header ? [] : [section.heading.trim().toUpperCase()]).concat(rows).join("\n"));
  }
  const headings = /^(summary|profile|objective|(work |professional )?experience|employment|education|(technical |key )?skills|projects|certifications?|achievements|awards|languages|interests|contact)[\s:]*$/i;
  const omitted = lines.filter(l => !used.has(l.line) && !headings.test(l.text) && /[\p{L}\p{N}]/u.test(l.text)).map(l => l.text);
  return { content: blocks.join("\n\n"), notes: { changes: output.changes, reverted, omitted } };
}

export async function optimizeResume(cv: string, job?: { title: string; description: string; keywords: Keyword[] }) {
  const keywords = job?.keywords ?? [];
  const lines = cvLines(cv);
  const output = await generateJson({
    system: optimizeResumePrompt,
    input: {
      cv_lines: lines, target_role: job?.title ?? null, job_description: job?.description ?? null,
      job_keywords: keywords.map(k => ({ term: k.term, also_known_as: k.variants }))
    },
    schema: resumeSchema,
    validate: result => { if (!groundResume(result, cv, keywords).content) throw new Error("Empty resume"); }
  });
  return groundResume(output, cv, keywords);
}
