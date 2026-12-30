import assert from "node:assert/strict";
import test from "node:test";
import { alice, bob, card, harness, JOB, RESUME } from "./harness";

test("interviews end with a report, and role play stays in character until stopped", { timeout: 30000 }, () => harness(async ({ state, say }) => {
  // No resume or job is needed to practice.
  const started = await say("HR round, easy", { action: "interview", interview_kind: "hr", interview_level: "easy" });
  assert.equal(started.context.practicing, true);
  assert.deepEqual([state.inputs.interview.kind, state.inputs.interview.level], ["hr", "easy"]);
  const speech = { seconds: 30, words: 60, fillers: [{ word: "um", count: 3 }] };
  assert.deepEqual(card((await say("score 90", { action: "answer_interview" }, { voice: true, speech })).replies[0], "feedback").speech, speech);
  await say("score 40", { action: "answer_interview" });
  // A statement is an answer even when the router calls it something else.
  const end = await say("I built the checkout page with React and tested it, score 62", { action: "answer" });
  const report = card(end.replies[1], "interview_report");
  assert.deepEqual([report.average, report.answered, report.strongest], [64, 3, "Question 1?"]);
  assert.deepEqual(report.weakest.map(w => w.score), [40, 62]); assert.equal(report.speech?.fillers[0].count, 3);
  assert.equal(end.context.practicing, false);
  await say("Again", { action: "interview", interview_kind: "hr" });
  assert.equal(state.inputs.interview.already_asked.length, 3);
  const skipped = await say("Skip this question"); assert.equal(card(skipped.replies[0], "question").number, 2);
  assert.match((await say("Stop practice")).replies[0].content, /Practice stopped/);

  assert.equal((await say("Practice salary negotiation")).context.practicing, true);
  const calls = state.aiCalls;
  // One request, so the router was not asked.
  await say("Can you do 60,000?", { action: "score" }); assert.equal(state.aiCalls, calls + 1);
  const feedback = await say("stop"); card(feedback.replies[0], "report"); assert.equal(feedback.context.practicing, false);
  assert.match(JSON.stringify(state.inputs.report.conversation), /60,000/);
}));

test("jobs can be compared, tracked and followed up, and progress is shown", { timeout: 30000 }, () => harness(async ({ db, say, count }) => {
  await say("", { attachment: "resume" }, { file: { name: "sam.pdf", text: RESUME } });
  const both = await say(JOB + "\n" + JOB.replace("Example", "Acme"), { job_lines: [{ from: 1, to: 1 }, { from: 2, to: 2 }] });
  assert.equal(card(both.replies[0], "table").rows.length, 2); assert.equal(await count("jobs", alice), 2);
  assert.match((await say("I applied", { action: "track", status: "applied" })).replies[0].content, /Acme.*applied/);
  // Naming a company picks that job, not the one being discussed.
  assert.match((await say("I applied to Example", { action: "track", status: "applied", company: "Example" })).replies[0].content, /at Example/);
  await say("Applied to Other Co as a tester", { action: "track", status: "applied", company: "Other Co", role: "Tester" });
  await say("Other Co wants an interview", { action: "track", status: "interview", company: "other co" });
  assert.equal(await count("applications", alice), 3);
  await db.query("UPDATE applications SET follow_up=current_date-1 WHERE company='Example'");
  assert.equal((await say("Hi")).context.due, 1);
  const list = await say("Show my applications");
  assert.match(list.replies[0].content, /follow up with Example/); assert.equal(list.context.due, 0);
  assert.equal((await say("Show my applications", {}, {}, bob)).replies[0].card, null);
  assert.equal(card((await say("Show my progress")).replies[0], "table").rows.length, 2);
}));

test("stories stay true, and reports ask for what they need", { timeout: 30000 }, () => harness(async ({ state, say, count }) => {
  assert.match((await say("Is this job real?")).replies[0].content, /job description/);
  assert.match((await say("Recruiter view", { action: "recruiter_view" })).replies[0].content, /need your resume/);
  card((await say("What can you do?")).replies[0], "report");
  card((await say("Plan to learn Docker", { action: "learning_plan" })).replies[0], "report");
  await say("", { attachment: "resume" }, { file: { name: "sam.pdf", text: RESUME + "\nSkills: React, JavaScript, HTML, CSS and testing for small shops." } });
  const stories = card((await say("Collect my best stories")).replies[0], "stories").stories;
  assert.deepEqual(stories.map(s => s.title), ["Dashboard"]); assert.equal(await count("stories", alice), 1);
  await say("Any tips?"); assert.equal(state.inputs.coach.stories[0].title, "Dashboard");
}));
