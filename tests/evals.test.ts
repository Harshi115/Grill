import assert from "node:assert/strict";
import test from "node:test";
import { check } from "../evals/run";
import type { AtsResult } from "../lib/types";

const report = (keywords: [string, string][], requirements: [string, string][] = []) => ({
  keywords: keywords.map(([term, status]) => ({ term, status })), requirements: requirements.map(([requirement, status]) => ({ requirement, status }))
}) as unknown as AtsResult;

test("the eval check fails on invented gaps, missed gaps and skills left out", () => {
  const known = { has: ["Jest"], lacks: ["Docker"] };
  assert.deepEqual(check(report([["Jest", "exact"], ["Docker", "missing"]]), known), []);
  assert.match(check(report([["Jest", "missing"], ["Docker", "missing"]]), known).join(), /invented a gap: Jest/);
  assert.match(check(report([["Jest", "exact"], ["Docker", "exact"]]), known).join(), /missed a gap: Docker/);
  assert.match(check(report([["Jest", "exact"], ["Docker", "missing"]], [["Experience with Docker", "strong"]]), known).join(), /missed a gap: Docker/);
  assert.equal(check(report([]), known).length, 2);
});
