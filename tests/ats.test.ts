import assert from "node:assert/strict";
import test from "node:test";
import { buildReport, checkResume, cleanKeywords, hasTerm, matchKeywords, resolveMatches } from "../lib/ats";
import { groundResume } from "../lib/resume";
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
  assert.deepEqual(notes.omitted, ["Sam Sample", "Volunteer mentor"]);
});
