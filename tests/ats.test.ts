import assert from "node:assert/strict";
import test from "node:test";
import { buildReport, checkResume, cleanKeywords, hasTerm, matchKeywords, resolveMatches } from "../lib/ats";
import { honestAdvice, isStatement, looksLikeResume } from "../lib/agent";
import { groundResume, unsupported } from "../lib/resume";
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
  const { content, notes } = groundResume({ changes: [], sections: [{ heading: "Experience", items: [
    item("Helped build a PostgreSQL (Postgres) database at Demo Ltd", [2]), item("Wrote 500 unit tests", [3]),
    item("Wrote unit tests with Docker", [3]), item("Wrote unit tests for Google", [3]), item("Managed a team", [])] }] }, cv,
    [{ term: "PostgreSQL", variants: ["Postgres"], priority: "must-have" }, { term: "Docker", variants: [], priority: "must-have" }]);
  assert.equal(content, "EXPERIENCE\n- Helped build a PostgreSQL (Postgres) database at Demo Ltd\n- Wrote unit tests");
  assert.equal(notes.reverted.length, 3);
  // Lists lose only the unsupported entry, and a chat message is evidence but is never pasted in.
  const edited = groundResume({ changes: [], sections: [{ heading: "Skills", items: [
    { type: "text", text: "Git, Jest, SQL, Docker", lines: [1, 2] }, { type: "text", text: "Docker expert at Google", lines: [2] }] }] }, "Git, Jest\ni also used docker, add that",
    [{ term: "SQL", variants: [], priority: "must-have" }], 1);
  assert.equal(edited.content, "SKILLS\nGit, Jest, Docker");
  assert.deepEqual(notes.omitted, ["Sam Sample", "Volunteer mentor"]);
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
