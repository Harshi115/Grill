import type { z } from "zod";
import type { keywordsSchema, matchSchema } from "./schemas";
import type { AtsResult, Keyword, KeywordResult, Requirement, RequirementMatch, ResumeCheck } from "./types";
import { cvLines } from "./grounding";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word search: "Java" does not match "JavaScript", and "C" does not match "C++". */
export function hasTerm(text: string, term: string): boolean {
  const words = term.trim().split(/[\s-]+/).filter(Boolean).map(escape);
  if (!words.length) return false;
  const short = term.trim().length <= 2; // "Go" and "R" are only skills when capitalized.
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join("[\\s-]+")}${short ? "" : "(?:s|es)?"}(?![\\p{L}\\p{N}+#&])`, short ? "u" : "iu").test(text);
}

/** Keep only keywords that really appear in the job description. */
export function cleanKeywords(output: z.infer<typeof keywordsSchema>, description: string): Keyword[] {
  const seen = new Set<string>();
  const result: Keyword[] = [];
  for (const { term, variants, priority } of output.keywords) {
    const key = term.toLowerCase();
    if (seen.has(key) || !hasTerm(description, term)) continue;
    seen.add(key);
    result.push({ term, priority, variants: [...new Set(variants)].filter(v => v.toLowerCase() !== key).slice(0, 5) });
  }
  return result.slice(0, 25);
}

export function matchKeywords(keywords: Keyword[], cv: string): KeywordResult[] {
  return keywords.map(k => {
    if (hasTerm(cv, k.term)) return { ...k, status: "exact", found: k.term };
    const found = k.variants.find(v => hasTerm(cv, v)) ?? null;
    return { ...k, status: found ? "variant" : "missing", found };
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
  const k = ratio(keywords, x => x.status === "exact" ? 1 : x.status === "variant" ? 0.75 : 0);
  const r = ratio(requirements, x => x.status === "matched" ? 1 : x.status === "partial" ? 0.5 : 0);
  const s = checks.filter(c => c.ok).length / checks.length;
  return {
    score: Math.round(k * 50 + r * 35 + s * 15),
    parts: { keywords: Math.round(k * 100), requirements: Math.round(r * 100), structure: Math.round(s * 100) },
    keywords, requirements, checks, fixes
  };
}
