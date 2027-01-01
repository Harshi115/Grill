import type { z } from "zod";
import type { keywordsSchema, matchSchema } from "./schemas";
import type { AtsResult, Keyword, KeywordResult, KeywordStatus, Requirement, RequirementMatch, ResumeCheck } from "./types";
import { cvLines } from "./grounding";
import { coveredBy, namesOf, relatedTool, sameSkill, standardName } from "./skill-names";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function termPattern(term: string, flags = ""): RegExp | null {
  const words = term.trim().split(/[\s-]+/).filter(Boolean).map(escape);
  if (!words.length) return null;
  const short = term.trim().length <= 2; // "Go" and "R" are only skills when capitalized.
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join("[\\s-]+")}${short ? "" : "(?:s|es)?"}(?![\\p{L}\\p{N}+#&])`, (short ? "u" : "iu") + flags);
}
/** Whole-word search: "Java" does not match "JavaScript", and "C" does not match "C++". */
export const hasTerm = (text: string, term: string) => termPattern(term)?.test(text) ?? false;

/** Keep only keywords that really appear in the job description. */
export function cleanKeywords(output: z.infer<typeof keywordsSchema>, description: string): Keyword[] {
  const seen = new Set<string>();
  const result: Keyword[] = [];
  // The model sometimes returns "Jest or Vitest" as one term. Each is checked by itself, and matchKeywords joins them again.
  const keywords = output.keywords.flatMap(k => / or /i.test(k.term) ? k.term.split(/ or /i).map(term => ({ ...k, term: term.trim(), variants: [] })) : [k]);
  for (const { term, variants, priority } of keywords) {
    const key = term.toLowerCase();
    if (seen.has(key) || !hasTerm(description, term)) continue;
    seen.add(key);
    result.push({ term, priority, variants: [...new Set(variants)].filter(v => v.toLowerCase() !== key && sameSkill(term, v)).slice(0, 5) });
  }
  return result.slice(0, 25);
}

/** Groups keywords the job offers as alternatives: "Jest or Vitest", "AWS, Azure or GCP". */
function alternatives(keywords: Keyword[], description: string): Keyword[][] {
  const hits = keywords.flatMap(k => [...description.matchAll(termPattern(k.term, "g") ?? /$^/g)].map(m => ({ k, from: m.index, to: m.index + m[0].length })))
    .sort((a, b) => a.from - b.from || b.to - a.to).filter((h, i, all) => !all.some((o, j) => j !== i && o.from <= h.from && o.to >= h.to && (o.to - o.from > h.to - h.from || j < i)));
  const groups: Keyword[][] = [];
  let start = 0;
  hits.forEach((hit, i) => {
    if (i && !/^\s*(,|,?\s*(and\/)?or\b(\s+(an?|with|using))?)\s*$/i.test(description.slice(hits[i - 1].to, hit.from))) start = i;
    if (i && start < i && /\bor\b/i.test(description.slice(hits[i - 1].to, hit.from))) groups.push([...new Set(hits.slice(start, i + 1).map(h => h.k))]);
  });
  // The longest list wins, and each keyword belongs to one group.
  const taken = new Set<Keyword>();
  return groups.sort((a, b) => b.length - a.length).filter(g => g.length > 1 && !g.some(k => taken.has(k)) && g.every(k => taken.add(k)));
}

const RANK: KeywordStatus[] = ["exact", "covered", "variant", "similar", "missing"];
export function matchKeywords(keywords: Keyword[], cv: string, description = ""): KeywordResult[] {
  const match = (raw: Keyword): KeywordResult => {
    // A posting that says "Postgres SQL" means PostgreSQL, and a CV that spells it correctly is an exact match.
    const k = { ...raw, term: standardName(raw.term) };
    if (hasTerm(cv, k.term)) return { ...k, status: "exact", found: k.term };
    const found = [...namesOf(k.term), ...k.variants.filter(v => sameSkill(k.term, v))].find(v => hasTerm(cv, v));
    return found ? { ...k, status: "variant", found } : { ...k, status: "missing", found: null, ...coveredBy(k.term, cv) };
  };
  const groups = alternatives(keywords, description);
  return keywords.flatMap(k => {
    const group = groups.find(g => g.includes(k));
    if (!group) return [match(k)];
    if (group[0] !== k) return [];
    // Any one of the alternatives is enough, so the group counts once, as its best match.
    const best = group.map(match).sort((a, b) => RANK.indexOf(a.status) - RANK.indexOf(b.status))[0], options = group.map(g => standardName(g.term));
    return [{ ...best, term: best.status === "variant" ? best.term : options.join(" or "), options, priority: group.some(g => g.priority === "must-have") ? "must-have" : "nice-to-have" }];
  });
}

/** Attach real CV lines as evidence. A match without a valid line is not counted. */
export function resolveMatches(output: z.infer<typeof matchSchema>, requirements: Requirement[], cv: string): RequirementMatch[] {
  const lines = new Map(cvLines(cv).map(l => [l.line, l.text]));
  const byId = new Map(output.matches.map(m => [m.requirement_id, m]));
  return requirements.map(r => {
    const m = byId.get(r.id);
    const evidence = [...new Set(m?.lines ?? [])].map(n => lines.get(n)).filter((t): t is string => !!t).slice(0, 3);
    const status = !m || !evidence.length ? "missing" : m.status;
    const tool = status === "missing" ? relatedTool(r.requirement, cv) : null;
    if (tool) return { requirement: r.requirement, priority: r.priority, status: "partial", evidence: [...lines.values()].filter(l => hasTerm(l, tool)).slice(0, 1), advice: `Your ${tool} experience counts here. Say what you used it for.` };
    return { requirement: r.requirement, priority: r.priority, status, evidence: status === "missing" ? [] : evidence, advice: m?.advice ?? "" };
  });
}

export function checkResume(cv: string): ResumeCheck[] {
  const words = cv.split(/\s+/).filter(Boolean).length;
  const heading = (re: RegExp) => cv.split(/\r?\n/).some(l => l.trim().length <= 45 && re.test(l));
  return [
    { label: "Email address", ok: /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(cv), tip: "Add an email address near the top." },
    { label: "Phone number", ok: (cv.match(/\+?\d[\d\s().-]{7,}\d/g) ?? []).some(m => m.replace(/\D/g, "").length >= 9), tip: "Add a phone number near the top." },
    { label: "Experience section", ok: heading(/\b(experience|employment|work history|projects|internships?)\b/i), tip: "Add a heading named “Experience” or “Projects”." },
    { label: "Education section", ok: heading(/\b(education|academics?|qualifications?)\b/i), tip: "Add a heading named “Education”." },
    { label: "Skills section", ok: heading(/\b(skills|technologies|competencies)\b/i), tip: "Add a heading named “Skills” listing your tools by name." },
    { label: "Measurable results", ok: (cv.match(/\d+(?:\.\d+)?\s?(?:%|percent|x\b|k\b|ms\b)|[$€£₹]\s?\d|\b\d+\+?\s+(?:users|customers|clients|people|teams?|projects|engineers|members|requests|hours)/gi) ?? []).length >= 2, tip: "Use real numbers in at least two bullets, such as time saved or users served." },
    { label: "Suitable length", ok: words >= 150 && words <= 1100, tip: words < 150 ? `Only ${words} words. Add more detail about your work.` : `${words} words. Aim for one to two pages.` }
  ];
}

const weight = (p: string) => p === "must-have" ? 2 : 1;
function ratio<T extends { priority: string }>(items: T[], value: (item: T) => number): number {
  const total = items.reduce((n, i) => n + weight(i.priority), 0);
  return total ? items.reduce((n, i) => n + weight(i.priority) * value(i), 0) / total : 0;
}

/** The score is plain arithmetic: 50% keywords, 35% requirements, 15% structure. */
export function buildReport(keywords: KeywordResult[], requirements: RequirementMatch[], checks: ResumeCheck[], fixes: string[]): AtsResult {
  const k = ratio(keywords, x => x.status === "exact" || x.status === "covered" ? 1 : x.status === "missing" ? 0 : 0.75);
  const r = ratio(requirements, x => x.status === "matched" ? 1 : x.status === "partial" ? 0.5 : 0);
  const s = checks.filter(c => c.ok).length / checks.length;
  return {
    score: Math.round(k * 50 + r * 35 + s * 15),
    parts: { keywords: Math.round(k * 100), requirements: Math.round(r * 100), structure: Math.round(s * 100) },
    keywords, requirements, checks, fixes
  };
}
