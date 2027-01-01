import type { z } from "zod";
import { hasTerm } from "./ats";
import { FieldError } from "./field-error";
import { generateJson } from "./gemini";
import { cvLines } from "./grounding";
import { optimizeResumePrompt } from "./prompts/optimize-resume";
import { resumeDiff } from "./resume-diff";
import { resumeSchema } from "./schemas";
import { standardName } from "./skill-names";
import type { Keyword, ResumeNotes } from "./types";

const stripBullet = (s: string) => s.replace(/^[\s•●▪◦*–—-]+/, "").trim();
const numbers = (s: string) => s.match(/\d+(?:[.,]\d+)*/g) ?? [];

// Words that claim leadership or ownership, with the word stems that would support them.
const LEADERSHIP: [RegExp, RegExp][] = [[/\b(led|leading)\b/i, /\b(led|lead)/i], [/\bmanag(ed|ing)\b/i, /\bmanag/i], [/\bown(ed|ing)\b/i, /\bown/i], [/\bdesign(ed|ing)\b/i, /\bdesign/i],
  [/\barchitect(ed|ing)\b/i, /\barchitect/i], [/\bspearhead(ed|ing)\b/i, /\bspearhead/i], [/\bdirected\b/i, /\bdirect(ed|or)/i], [/\bheaded\b/i, /\bhead/i]];
// Verbs that say who did the work, or that it got better. Each needs a word in the source that says the same.
const MADE = /\b(buil[dt]|creat(e[ds]?|ing)|develop(ed|s|ing)|implement|configur|engineer(ed|ing)|establish|launch|introduc|automat(ed|es|ing)|deploy|integrat|migrat|set(ting)? up|wr(ote|itten|iting)|ma(de|king)|cod(ed|ing)|program(med|ming)|design(ed|ing)|architected|add(ed|ing))/i;
const ACTIONS: [RegExp, RegExp][] = [
  [/^(buil[dt]|building|creat(ed|ing)|develop(ed|ing)|implement(ed|ing)|configur(ed|ing)|engineer(ed|ing)|establish(ed|ing)|launch(ed|ing)|introduc(ed|ing)|automat(ed|ing)|deploy(ed|ing)|integrat(ed|ing)|set(ting)? up|cod(ed|ing)|produc(ed|ing)|deliver(ed|ing))\b/i, MADE],
  [/^(maintain(ed|ing)|operat(ed|ing)|oversaw|supervis(ed|ing)|coordinat(ed|ing)|administer(ed|ing))\b/i, /\b(maint|responsib|support|operat|administ|ran\b|run(ning)?\b|manag|on-call|own(ed|s|ing)|coordinat|supervis|overs)/i],
  [/^(reduc|improv|increas|optimi[sz]|boost|streamlin|enhanc|accelerat)(e?d|ing)\b/i, /\b(reduc|improv|increas|optimi|boost|streamlin|enhanc|accelerat|cut|grew|rais|lower|fast|speed|drop|sav(ed|ing))|\bfrom\b.*\d.*\bto\b/i]
];
const HELPED = /\b(help(ed|ing)?|assist(ed|ing)?|contribut(ed|ing)|participat(ed|ing)|support(ed|ing))\b/i;
const ONLY_HELPED = /^\W*(?:i\s+)?(?:also\s+)?(helped|helping|assisted|assisting|contributed|contributing|participated|participating|supported|supporting)\b/i;
/** The cited lines that a clause is about, so a verb in one line can't excuse a claim about another. */
function linesAbout(clause: string, source: string): string[] {
  const words = [...new Set(clause.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
  const lines = source.split("\n").map(line => ({ line, shared: words.filter(w => line.toLowerCase().includes(w)).length }));
  const most = Math.max(...lines.map(l => l.shared));
  return lines.filter(l => l.shared === most).map(l => l.line);
}
/** Returns an action the line claims but its source doesn't, such as "Configured" for a line that never says who did it. */
export function unsupportedAction(text: string, source: string, ownProject = false): string | null {
  // Only verbs that start a clause are claims: "Configured X", "..., improving Y", "and deployed Z".
  const clauses = text.split(/,\s*|;\s*|\s+(?:and|by|while|then)\s+/).map(c => c.replace(/^(?:successfully|also|then)\s+/i, "").trim());
  for (const [i, clause] of clauses.entries()) for (const [claim, support] of ACTIONS) {
    const word = clause.match(claim)?.[0];
    if (!word) continue;
    if (ownProject && /^(built|created|developed)$/i.test(word)) continue; // Listing a project as your own already says you made it.
    const about = linesAbout(clause, source);
    if (!about.some(line => support.test(line))) return `“${word}”`;
    if (!i && support === MADE && about.every(line => ONLY_HELPED.test(line)) && !HELPED.test(text)) return `“${word}” for something you helped with`;
  }
  return null;
}
/** Returns why a rewritten line is not supported by the original CV, or null when it is fine. */
export function unsupported(text: string, source: string, cv: string, keywords: Keyword[]): string | null {
  for (const [claim, support] of LEADERSHIP) { const word = text.match(claim)?.[0]; if (word && !support.test(source)) return `“${word}”`; }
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

/** Removes a project's name from the start of its description, and returns "" when nothing new is left. */
export function withoutName(entry: string, text: string): string {
  if (!entry) return text;
  let rest = text;
  for (const name of [entry, entry.split(/\s*[|,(:–—]|\s-\s/)[0].trim()]) {
    if (name.length < 2 || !text.toLowerCase().startsWith(name.toLowerCase())) continue;
    const after = text.slice(name.length);
    if (!after.trim()) return "";
    const described = after.match(/^\s*(?:\([^)]*\)\s*)?[:|,–—-]+\s+(\S[\s\S]*)$/)?.[1];
    if (described) { rest = described[0].toUpperCase() + described.slice(1); break; }
  }
  return rest !== text && entry.toLowerCase().includes(rest.toLowerCase()) ? "" : rest;
}

/**
 * Checks every generated line against the CV lines it cites, and restores the original wording when it goes too far.
 * Lines after `ownLines` are chat messages: they count as evidence but are never copied into the resume.
 */
export function groundResume(output: z.infer<typeof resumeSchema>, cv: string, keywords: Keyword[], ownLines = Infinity): { content: string; notes: ResumeNotes } {
  const lines = cvLines(cv);
  const map = new Map(lines.map(l => [l.line, l.text]));
  const used = new Set<number>();
  const restored = new Set<number>();
  const reverted: string[] = [];
  const blocks: string[] = [];
  for (const section of output.sections) {
    const rows: string[] = [];
    let entry = "";
    const add = (type: string, line: string) => {
      const body = stripBullet(line).replace(/\s*\n\s*/g, " "), own = type === "entry" ? body : withoutName(entry, body);
      if (type === "entry") entry = body;
      if (own) rows.push((type === "bullet" ? "- " : "") + own);
    };
    for (const item of section.items) {
      const cited = [...new Set(item.lines)].filter(n => map.has(n));
      if (!cited.length) continue; // Nothing in the CV supports this line.
      const source = cited.map(n => map.get(n)).join("\n");
      const action = item.type === "entry" ? null : unsupportedAction(stripBullet(item.text), source, /project/i.test(section.heading));
      const reason = action ?? unsupported(item.text, source, cv, keywords);
      cited.forEach(n => used.add(n));
      if (!reason) { add(item.type, item.text); continue; }
      // In a list such as skills, remove only the entries that are not supported.
      const parts = item.text.split(/,\s+/);
      const kept = parts.filter(p => !unsupported(p, source, cv, keywords));
      if (!action && parts.length >= 3 && kept.length >= parts.length / 2 && !unsupported(kept.join(", "), source, cv, keywords)) {
        reverted.push(`${parts.filter(p => !kept.includes(p)).join(", ")} (not in your resume)`);
        add(item.type, kept.join(", ")); continue;
      }
      reverted.push(`${item.text} (added ${reason})`);
      for (const n of cited) {
        if (restored.has(n) || n > ownLines) continue;
        restored.add(n);
        add(item.type, map.get(n)!);
      }
    }
    if (!rows.length) continue;
    const header = /^(header|contact|contact information)$/i.test(section.heading.trim());
    blocks.push((header ? [] : [section.heading.trim().toUpperCase()]).concat(rows).join("\n"));
  }
  const headings = /^(summary|profile|objective|(work |professional )?experience|employment|education|(technical |key )?skills|projects|certifications?|achievements|awards|languages|interests|contact)[\s:]*$/i;
  const omitted = lines.filter(l => !used.has(l.line) && !headings.test(l.text) && /[\p{L}\p{N}]/u.test(l.text)).map(l => l.text);
  return { content: blocks.join("\n\n"), notes: { reverted, omitted } };
}

const whyUnchanged = (reverted: string[]) => reverted.length
  ? `${reverted.length === 1 ? "One rewrite was" : `${reverted.length} rewrites were`} rejected for adding something your resume doesn’t say, so your own wording was kept: ${reverted.join("; ")}.`
  : "The rewrite came back with the same wording as your resume. Facts you haven’t stated are never added.";

export async function optimizeResume(original: string, job?: { title: string; description: string; keywords: Keyword[] } | null, facts = "", instruction?: string) {
  const keywords = job?.keywords ?? [];
  // Facts the person states in the chat count as source material, just like the resume itself.
  const cv = facts ? `${original}\n${facts}` : original;
  const lines = cvLines(cv);
  const ownLines = original.split(/\r?\n/).length;
  const output = await generateJson({
    system: optimizeResumePrompt,
    input: {
      cv_lines: lines, instruction: instruction ?? null, target_role: job?.title ?? null, job_description: job?.description ?? null,
      job_keywords: keywords.map(k => ({ term: standardName(k.term), also_known_as: k.variants }))
    },
    schema: resumeSchema,
    validate: result => { if (!groundResume(result, cv, keywords, ownLines).content) throw new FieldError("sections", "no line has text together with valid line numbers", result.sections.map(s => s.heading)); }
  });
  const result = groundResume(output, cv, keywords, ownLines);
  const own = new Set(cvLines(original).map(l => l.text));
  result.notes.omitted = result.notes.omitted.filter(l => own.has(l));
  result.notes.diff = resumeDiff(original, result.content);
  if (!result.notes.diff.length) result.notes.unchanged = whyUnchanged(result.notes.reverted);
  return result;
}
