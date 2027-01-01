import assert from "node:assert/strict";
import test from "node:test";
import { POST as chat } from "../app/api/chat/route";
import { POST as startOver } from "../app/api/chat/new/route";
import { POST as transcribe } from "../app/api/transcribe/route";
import { POST as deleteAll } from "../app/api/workspace/delete/route";
import { alice, bob, card, harness, JOB, RESUME } from "./harness";

test("one chat handles resume, job, score, rewrite, practice, writing and voice", { timeout: 30000 }, () => harness(async ({ db, state, req, say }) => {
  // Asking for work before sharing anything explains what is needed.
  assert.match((await say("Score me", { action: "score" })).replies[0].content, /need your resume/);
  // A job pasted before the resume is remembered and scored as soon as the resume arrives.
  assert.match((await say("Here it is:\n" + JOB, { job_lines: [{ from: 2, to: 2 }] })).replies[0].content, /read the job/);
  const scored = await say("", { attachment: "resume" }, { file: { name: "sam.pdf", text: RESUME } });
  assert.deepEqual(scored.context, { resume: "sam.pdf", job: "Developer, Example", due: 0, practicing: false });
  assert.equal(card(scored.replies[0], "score").report.parts.keywords, 100);
  assert.deepEqual(scored.messages[0].card, { type: "sent", file: "sam.pdf" });

  const tailored = card((await say("Tailor it", { action: "tailor" })).replies[0], "resume");
  assert.match(tailored.content, /Developed a React dashboard/); assert.doesNotMatch(tailored.content, /40/);
  assert.equal(tailored.notes.reverted.length, 1); assert.equal(typeof tailored.after, "number");
  // A new fact counts only when it is recognized as one.
  // Even when the router wrongly marks a request as a fact.
  for (const adds_facts of [false, true]) { const asked = (await say("Mention Docker", { action: "edit_resume", adds_facts })).replies[0]; assert.match(asked.content, /haven’t added Docker/); assert.equal(asked.card ?? null, null); }
  assert.match(card((await say("I also used Docker at the shop", { action: "edit_resume", adds_facts: true })).replies[0], "resume").content, /Used Docker/);

  // Facts added in the chat stay available to later rewrites.
  assert.equal((await db.query<{ facts: string }>("SELECT facts FROM cvs WHERE owner_id=$1", [alice])).rows[0].facts, "I also used Docker at the shop");
  assert.equal(card((await say("Interview me", { action: "interview" })).replies[1], "question").total, 3);
  const answered = await say("I built one", { action: "answer_interview" }, { voice: true });
  assert.deepEqual(answered.messages[0].card, { type: "sent", voice: true });
  assert.equal(card(answered.replies[0], "feedback").score, 55);
  assert.equal(card(answered.replies[1], "question").number, 2);
  card((await say("Cover letter please", { action: "write" })).replies[0], "draft");
  await say("Any tips?");
  assert.match(String(state.inputs.coach.cv), /Used Docker/); assert.equal((state.inputs.coach.match_report as { score: number }).score > 0, true);

  // Another visitor sees none of it.
  const other = await say("Go to job 1", { use_job: 1, action: "score" }, {}, bob);
  assert.deepEqual(other.context, { resume: null, job: null, due: 0, practicing: false }); assert.match(other.replies[0].content, /need your resume/);
  await say("Tips?", {}, {}, bob);
  assert.equal(state.inputs.coach.cv, null); assert.equal(state.inputs.coach.job, null); assert.deepEqual(state.inputs.coach.other_jobs, []);

  const voice = (bytes: string, owner = alice) => { const f = new FormData(); f.append("file", new File([bytes], "voice.wav")); return transcribe(new Request("http://localhost/x", { method: "POST", headers: { cookie: "grill_ws=" + owner }, body: f })); };
  assert.equal((await voice("not audio at all")).status, 415);
  const heard = await voice("RIFF0000WAVEfmt "); assert.equal(heard.status, 200);
  assert.deepEqual(await heard.json(), { text: "Hello coach", speech: { seconds: 0, words: 2, fillers: [{ word: "um", count: 2 }] } }); assert.equal(state.sentAudio, "audio/wav");

  // A new chat keeps the resume. Deleting removes everything.
  assert.deepEqual(await (await startOver(req())).json(), { context: { resume: "sam.pdf", job: null, due: 0, practicing: false } });
  assert.equal((await db.query("SELECT 1 FROM chat_messages WHERE owner_id=$1", [alice])).rows.length, 0);
  process.env.GRILL_USER_DAILY_LIMIT = "1";
  assert.equal((await chat(req({ message: "Hi" }))).status, 429);
  delete process.env.GRILL_USER_DAILY_LIMIT;
  assert.equal((await chat(req({ message: "Hi" }, null))).status, 401);
  assert.equal((await chat(req({ message: " " }))).status, 400);
  await deleteAll(req({ confirm: "DELETE" }));
  for (const t of ["cvs", "jobs", "workspaces"]) assert.equal((await db.query(`SELECT 1 FROM ${t} WHERE owner_id=$1`, [alice])).rows.length, 0);
}));
