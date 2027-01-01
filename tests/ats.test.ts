import assert from "node:assert/strict";
import test from "node:test";
import { buildReport, checkResume, cleanKeywords, hasTerm, matchKeywords, resolveMatches } from "../lib/ats";
import { honestAdvice, isStatement, looksLikeJob, looksLikeResume } from "../lib/agent";
import { groundResume, unsupported, unsupportedAction } from "../lib/resume";
import { betterName } from "../lib/skill-names";
import { resumeDiff } from "../lib/resume-diff";
import type { Requirement } from "../lib/types";

test("keyword search matches whole terms only", () => {
  assert.ok(!hasTerm("Built JavaScript apps", "Java"));
  assert.ok(!hasTerm("Wrote C++ and C#", "C"));
  assert.ok(hasTerm("Wrote C++ code", "C++"));
  assert.ok(hasTerm("Built with node.js.", "Node.js"));
  assert.ok(hasTerm("Designed REST API layers", "REST API"));
  assert.ok(hasTerm("Strong problem solving", "problem-solving"));
  assert.ok(hasTerm("Built REST APIs", "REST API"));
  assert.ok(!hasTerm("I go to work", "Go"));
});
test("keywords must be in the job, and synonyms score lower than exact words", () => {
  const keywords = cleanKeywords({ keywords: [
    { term: "PostgreSQL", variants: ["Postgres"], priority: "must-have" }, { term: "postgresql", variants: [], priority: "must-have" },
    { term: "Rust", variants: [], priority: "must-have" }, { term: "Docker", variants: [], priority: "nice-to-have" }] }, "PostgreSQL required. Docker is a plus.");
  assert.deepEqual(keywords.map(k => k.term), ["PostgreSQL", "Docker"]);
  const found = matchKeywords(keywords, "Ran Postgres");
  assert.deepEqual(found.map(k => k.status), ["variant", "missing"]);
  assert.equal(buildReport(found, [], [{ label: "x", ok: true, tip: "" }], []).parts.keywords, 50);
});
test("requirement matches without a real CV line do not count", () => {
  const r = [{ id: "a", requirement: "A", priority: "must-have" }, { id: "b", requirement: "B", priority: "must-have" }] as Requirement[];
  const out = resolveMatches({ matches: [{ requirement_id: "a", status: "matched", lines: [2], advice: "" }, { requirement_id: "b", status: "matched", lines: [99], advice: "" }], fixes: [] }, r, "One\nTwo");
  assert.deepEqual(out.map(m => [m.status, m.evidence]), [["matched", ["Two"]], ["missing", []]]);
});
test("structure checks need real contact details and sections", () => {
  const ok = (cv: string) => checkResume(cv).filter(c => c.ok).map(c => c.label);
  assert.deepEqual(ok("Sam"), []);
  assert.deepEqual(ok("sam@example.com\n+91 98765 43210\nEXPERIENCE\n- Cut costs 20% for 300 users\nEDUCATION\nSKILLS"), ["Email address", "Phone number", "Experience section", "Education section", "Skills section", "Measurable results"]);
  assert.ok(!ok("Worked 2019 - 2023").includes("Phone number"));
});
test("tailored resume cannot add numbers, skills or names", () => {
  const cv = "Sam Sample\nHelped build a Postgres database at Demo Ltd\nWrote unit tests\nVolunteer mentor";
  const item = (text: string, lines: number[]) => ({ type: "bullet" as const, text, lines });
  const { content, notes } = groundResume({ sections: [{ heading: "Experience", items: [
    item("Helped build a PostgreSQL (Postgres) database at Demo Ltd", [2]), item("Wrote 500 unit tests", [3]),
    item("Wrote unit tests with Docker", [3]), item("Wrote unit tests for Google", [3]), item("Managed a team", [])] }] }, cv,
    [{ term: "PostgreSQL", variants: ["Postgres"], priority: "must-have" }, { term: "Docker", variants: [], priority: "must-have" }]);
  assert.equal(content, "EXPERIENCE\n- Helped build a PostgreSQL (Postgres) database at Demo Ltd\n- Wrote unit tests");
  assert.equal(notes.reverted.length, 3);
  // Lists lose only the unsupported entry, and a chat message is evidence but is never pasted in.
  const edited = groundResume({ sections: [{ heading: "Skills", items: [
    { type: "text", text: "Git, Jest, SQL, Docker", lines: [1, 2] }, { type: "text", text: "Docker expert at Google", lines: [2] }] }] }, "Git, Jest\ni also used docker, add that",
    [{ term: "SQL", variants: [], priority: "must-have" }], 1);
  assert.equal(edited.content, "SKILLS\nGit, Jest, Docker");
  assert.deepEqual(notes.omitted, ["Sam Sample", "Volunteer mentor"]);
});
test("the change list is the real difference between the two resumes", () => {
  const cv = "Sam Sample\nSkills:\nReact, Git\nExperience\n• Built a shop dashboard in\nReact for 300 users\n* Wrote unit tests";
  const same = "Sam Sample\n\nSKILLS\nReact, Git\n\nEXPERIENCE\n- Built a shop dashboard in React for 300 users\n- Wrote unit tests";
  assert.deepEqual(resumeDiff(cv, same), []);
  assert.deepEqual(resumeDiff(cv, same.replace("Wrote unit tests", "Wrote React unit tests")), ["“Wrote unit tests” → “Wrote React unit tests”"]);
  assert.deepEqual(resumeDiff("A one\nB two\nC three", "A one\nC three\nD four"), ["Added: “D four”", "Removed: “B two”"]);
  assert.deepEqual(resumeDiff("A one\nB two\nC three", "C three\nA one\nB two"), ["Moved: “C three”"]);
});
test("alternatives and equivalent tools are not gaps", () => {
  const k = (term: string, variants: string[] = [], priority: "must-have" | "nice-to-have" = "must-have") => ({ term, variants, priority });
  const show = (list: ReturnType<typeof k>[], cv: string, job = "") => matchKeywords(list, cv, job).map(r => [r.term, r.status, r.found]);
  const job = "Unit and integration testing (Jest or Vitest). AWS, Azure, or GCP. Docker and Helm.";
  const list = ["Jest", "Vitest", "AWS", "Azure", "GCP", "Docker", "Helm"].map(t => k(t));
  assert.deepEqual(show(list, "Jest, Azure, Docker", job), [["Jest or Vitest", "exact", "Jest"], ["AWS or Azure or GCP", "exact", "Azure"], ["Docker", "exact", "Docker"], ["Helm", "missing", null]]);
  assert.deepEqual(matchKeywords(list, "Docker, Helm", job)[0], { ...k("Jest or Vitest"), status: "missing", found: null, options: ["Jest", "Vitest"] });
  assert.deepEqual(cleanKeywords({ keywords: [k("Jest or Vitest")] }, job).map(x => x.term), ["Jest", "Vitest"]);
  assert.deepEqual(show([k("CI/CD"), k("CI pipelines"), k("Vitest"), k("Jenkins")], "GitHub Actions pipeline, Jest"), [["CI/CD", "covered", "GitHub Actions"], ["CI pipelines", "covered", "GitHub Actions"], ["Vitest", "similar", "Jest"], ["Jenkins", "similar", "GitHub Actions"]]);
  assert.equal(show([k("integration testing")], "Wrote unit and integration tests")[0][1], "covered");
  // Java is not JavaScript, even if the model calls one a variant of the other. Frameworks and clouds are real gaps.
  assert.deepEqual(show([k("Java", ["JavaScript", "JS"]), k("Angular"), k("AWS")], "JavaScript, JS, React, Azure").map(r => r[1]), ["missing", "missing", "missing"]);
  const r = [{ id: "a", requirement: "Experience with CI", priority: "must-have" }, { id: "b", requirement: "Java", priority: "must-have" }] as Requirement[];
  assert.deepEqual(resolveMatches({ matches: [], fixes: [] }, r, "JavaScript\nGitHub Actions pipeline").map(m => [m.status, m.evidence]), [["partial", ["GitHub Actions pipeline"]], ["missing", []]]);
  // Having Jest must still never let a rewrite claim Vitest.
  assert.equal(unsupported("Wrote tests with Vitest", "Wrote tests", "Jest", [k("Jest"), k("Vitest")]), "“Vitest”");
});
test("a correct spelling is never corrected to match the posting", () => {
  const match = (term: string, cv: string, variants: string[] = []) => matchKeywords([{ term, variants, priority: "must-have" }], cv)[0];
  const hint = (term: string, cv: string, variants: string[] = []) => { const r = match(term, cv, variants); return betterName(r.term, r.found); };
  assert.deepEqual([match("Postgres SQL", "PostgreSQL").term, match("Postgres SQL", "PostgreSQL").status], ["PostgreSQL", "exact"]);
  assert.equal(hint("Postgres SQL", "PostgreSQL", ["PostgreSQL"]), null);
  assert.equal(hint("Postgres SQL", "Postgres"), "PostgreSQL");
  assert.equal(hint("React.js", "React"), null);
  assert.equal(hint("Kubernetes", "K8s"), "Kubernetes");
  assert.equal(hint("Vitest", "Jest"), null);
  assert.equal(hint("REST APIs", "web services", ["web services"]), null);
  // Score cards saved before this fix hold the posting's spelling, and must not show the old advice either.
  assert.equal(betterName("Postgres SQL", "PostgreSQL"), null);
});
test("statements during practice are answers, questions and requests are not", () => {
  assert.ok(isStatement("I used Node.js and TypeScript for four years at Demo Ltd"));
  for (const s of ["can you explain what they want to hear here", "What would a strong answer to this look like?", "ok tell me more about what this question is testing", "I used it"]) assert.ok(!isStatement(s), s);
});

test("a resume file is recognized from its own text", () => {
  assert.equal(looksLikeResume("Sam\nsam@example.com\nSkills\nReact\nWork Experience\nDeveloper"), true);
  assert.equal(looksLikeResume("Developer\nSkills\nReact\nExperience\n3 years\nWe are hiring. jobs@example.com"), false);
  assert.equal(looksLikeResume("Notes from my call"), false);
});

test("a pasted job is recognized from its own text", () => {
  const job = "Backend Engineer, Demo Ltd (Hybrid)\nAbout us\nWe make tools for shops, and our small team ships new features to customers every single day.\nWhat we’re looking for\n- 3+ years of professional experience with Node.js\n- Strong SQL skills\n- Good written English\nNice to have\n- Docker and Kubernetes\nBenefits: health insurance and a learning budget";
  assert.ok(looksLikeJob(job));
  assert.ok(!looksLikeJob("sam@example.com\nSkills\nReact\nExperience\n" + job));
  assert.ok(!looksLikeJob("I have 3 years of experience with Node.js and I want a remote job. ".repeat(8)));
  assert.ok(!looksLikeJob("What are the requirements for a remote job?"));
});
test("advice never pushes a skill or role the resume does not show", () => {
  const cv = "Helped with REST APIs in Node.js. Managed releases.";
  assert.match(honestAdvice("Add Docker and change 'helped with' to 'Designed'.", cv, ["Docker"]), /Use Docker and “designed” only if it’s true/);
  for (const ok of ["If you have used Docker, add it.", "Managed releases for [number] teams.", "Say Node.js earlier."]) assert.equal(honestAdvice(ok, cv, ["Docker"]), ok);
});

test("rewrites cannot claim leadership the resume does not show", () => {
  const line = "responsible for order service in Node.js";
  assert.equal(unsupported("Managed the order service in Node.js.", line, line, []), "“Managed”");
  assert.equal(unsupported("Worked on the order service in Node.js.", line, line, []), null);
  assert.equal(unsupported("Managed releases.", "Release manager", "Release manager", []), null);
});
test("rewrites cannot claim an action or result the resume does not state", () => {
  const pipeline = "GitHub Actions pipeline for every push";
  for (const verb of ["Configured", "Built", "Set up", "Maintained", "Improved"]) assert.equal(unsupportedAction(`${verb} GitHub Actions pipeline for every push`, pipeline), `“${verb}”`);
  assert.equal(unsupportedAction("Wrote unit tests, improving reliability", "wrote unit tests"), "“improving”");
  assert.match(unsupportedAction("Built the order API", "Helped build the order API")!, /helped with/);
  assert.equal(unsupportedAction("Configured a pipeline", "Software Developer, Demo Ltd\nPipeline for every push"), "“Configured”");
  for (const [text, source] of [["Implemented a GitHub Actions pipeline", "Set up a GitHub Actions pipeline"], ["Reduced query time from 9s to 1s by adding indexes", "query time went from 9s to 1s by adding indexes"],
    ["Wrote tests with Jest, increasing coverage from 40% to 78%", "wrote tests with Jest, coverage from 40% to 78%"], ["Maintained the order service", "responsible for order service"], ["Helped build the order API", "helped with the order API"], ["Worked on automated tests", "automated tests"]] as const) assert.equal(unsupportedAction(text, source), null, text);
  assert.equal(unsupportedAction("Built an online store", "Shop - Online store", true), null);
  assert.equal(unsupportedAction("Configured a GitHub Actions pipeline", pipeline, true), "“Configured”");
  assert.equal(unsupportedAction("Wrote unit tests with Jest and configured GitHub Actions pipeline", `wrote unit tests with Jest\n${pipeline}`), "“configured”");
  assert.equal(unsupportedAction("Built an API for 300 shops", "Built an API supporting 300 shops"), null);
  const out = groundResume({ sections: [{ heading: "Experience", items: [{ type: "bullet", text: "Configured GitHub Actions pipeline, tests, and alerts", lines: [1] }] }] }, "GitHub Actions pipeline, tests, and alerts", []);
  assert.equal(out.content, "EXPERIENCE\n- GitHub Actions pipeline, tests, and alerts");
  assert.deepEqual(out.notes.reverted, ["Configured GitHub Actions pipeline, tests, and alerts (added “Configured”)"]);
});
