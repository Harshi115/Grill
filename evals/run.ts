import { hasTerm } from "../lib/ats";
import { ModelError } from "../lib/gemini";
import { extractKeywords } from "../lib/keywords";
import { extractJob, makeReport, matchRequirements } from "../lib/scoring";
import { namesOf } from "../lib/skill-names";
import type { AtsResult, Requirement } from "../lib/types";
import { cases, type EvalCase } from "./cases";

/** Compares a report with the known answers, and returns every mistake in plain words. */
export function check(report: AtsResult, { has, lacks }: Pick<EvalCase, "has" | "lacks">): string[] {
  const names = (text: string, skill: string) => namesOf(skill).some(n => hasTerm(text, n));
  const gaps = [...report.keywords.filter(k => k.status === "missing").map(k => `keyword “${k.term}”`), ...report.requirements.filter(r => r.status === "missing").map(r => `requirement “${r.requirement}”`)];
  const found = [...report.keywords.filter(k => k.status !== "missing").map(k => `keyword “${k.term}”`), ...report.requirements.filter(r => r.status !== "missing").map(r => `requirement “${r.requirement}” (${r.status})`)];
  return [
    ...has.flatMap(s => gaps.filter(g => names(g, s)).map(g => `invented a gap: ${s} is on the resume, but ${g} is missing`)),
    ...has.filter(s => !found.some(f => names(f, s))).map(s => `${s} was not recognized at all`),
    ...lacks.flatMap(s => found.filter(f => names(f, s)).map(f => `missed a gap: ${s} is not on the resume, but ${f} counts`)),
    ...lacks.filter(s => !gaps.some(g => names(g, s))).map(s => `${s} was not reported as missing`)
  ];
}

async function score({ job, resume }: EvalCase): Promise<AtsResult> {
  const [extracted, keywords] = await Promise.all([extractJob(job), extractKeywords(job)]);
  return makeReport(job, keywords, await matchRequirements(extracted.requirements as Requirement[], resume), resume);
}
/** The free Gemini plan has a limit per minute, which says nothing about quality, so wait and try again. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) try { return await work(); } catch (error) {
    const wait = error instanceof ModelError ? Number(error.message.match(/again in (\d+) seconds/)?.[1] ?? 0) : 0;
    if (!wait || tries === 2) throw error;
    console.log(`  (waiting ${wait}s for the Gemini limit)`);
    await new Promise(r => setTimeout(r, wait * 1000 + 1000));
  }
}

async function main() {
  // "npm run eval -- 3" runs only the third case.
  const only = Number(process.argv[2]);
  const chosen = only ? cases.slice(only - 1, only) : cases;
  if (!chosen.length) throw new Error(`There are only ${cases.length} cases.`);
  let passed = 0;
  for (const c of chosen) {
    const result = await patiently(() => score(c)).then(r => ({ score: r.score as number | null, problems: check(r, c) }), e => ({ score: null, problems: [e instanceof Error ? e.message : String(e)] }));
    if (!result.problems.length) passed++;
    console.log(`${result.problems.length ? "FAIL" : "PASS"}  ${c.name}${result.score === null ? "" : ` (score ${result.score})`}${result.problems.map(p => `\n      - ${p}`).join("")}`);
  }
  console.log(`\n${passed} of ${chosen.length} passed`);
  if (passed < chosen.length) process.exitCode = 1;
}
if (process.argv[1]?.replaceAll("\\", "/").endsWith("evals/run.ts")) void main();
