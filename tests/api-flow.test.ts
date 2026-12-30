import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import type { Pool } from "pg";
import { POST as chat } from "../app/api/chat/route";
import { POST as startOver } from "../app/api/chat/new/route";
import { POST as transcribe } from "../app/api/transcribe/route";
import { POST as deleteAll } from "../app/api/workspace/delete/route";
import type { ChatMessage } from "../lib/types";

const JOB = "Developer at Example. React required for this role. We build shops for small businesses.";
const RESUME = "Sam Sample\nsam@example.com\nExperience\nBuilt a React dashboard for a shop.";

test("one chat handles resume, job, score, rewrite, practice, writing and voice", { timeout: 30000 }, async () => {
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 4 });
  const old = { url: process.env.DATABASE_URL, key: process.env.GEMINI_API_KEY, fetch: globalThis.fetch };
  const globalDb = globalThis as typeof globalThis & { grillPool?: Pool };
  const alice = "11111111-1111-4111-8111-111111111111", bob = "22222222-2222-4222-8222-222222222222";
  const req = (body: unknown = {}, owner: string | null = alice) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json", ...(owner && { cookie: "grill_ws=" + owner }) }, body: JSON.stringify(body) });
  let route: Record<string, unknown> = {}, coachInput: Record<string, unknown> = {}, sentAudio = false;
  globalThis.fetch = async (_url, init) => {
    const parts = JSON.parse(String(init?.body)).contents[0].parts;
    const input = JSON.parse(parts[0].text);
    let output: unknown;
    if ("message_lines" in input) output = { action: "answer", ...route };
    else if (input.task === "transcribe") { sentAudio = parts[1].inlineData.mimeType === "audio/wav"; output = { text: "Hello coach" }; }
    else if ("known_skill_tags" in input) output = { title: "Developer", company: "Example", requirements: [{ requirement: "React experience", priority: "must-have", skill_tag: "react", source_quote: "React required" }] };
    else if ("job_keywords" in input) output = { sections: [{ heading: "HEADER", items: [{ type: "text", text: "Sam Sample", lines: [1] }] }, { heading: "Experience", items: [{ type: "bullet", text: "Developed a React dashboard for a shop.", lines: [4] }, { type: "bullet", text: "Led 40 engineers.", lines: [4] }, ...(input.instruction ? [{ type: "bullet", text: "Used Docker.", lines: [input.cv_lines.length] }] : [])] }], changes: ["Clearer verb."] };
    else if ("requirements" in input && "cv_lines" in input) output = { matches: input.requirements.map((r: { id: string }) => ({ requirement_id: r.id, status: "matched", lines: [1], advice: "" })), fixes: ["Add numbers."] };
    else if ("requirements" in input) output = { questions: input.requirements.map((r: { id: string }) => ({ requirement_id: r.id, question: "Describe a React project.", rubric: ["Example", "Detail"] })) };
    else if ("candidate_answer" in input) output = { score: 55, strengths: [], missing: ["Say what you built"], feedback: "Describe one component." };
    else if ("application_question" in input) output = { segments: [{ kind: "gap", text: "[needs your input: why this employer]", evidence: [] }] };
    else if ("question" in input) { coachInput = input; output = { answer: "Lead with your dashboard.", follow_ups: ["What next?"] }; }
    else output = { keywords: [{ term: "React", variants: [], priority: "must-have" }, { term: "Kubernetes", priority: "must-have" }] };
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(output) }] } }] });
  };
  const say = async (message: string, how: Record<string, unknown> = {}, extra = {}, owner = alice) => {
    route = how;
    const res = await chat(req({ message, ...extra }, owner));
    const body = await res.json() as { messages: ChatMessage[]; context: { resume: string | null; job: string | null }; error?: string };
    assert.equal(res.status, 201, body.error);
    return { ...body, replies: body.messages.filter(m => m.role === "coach") };
  };
  const card = <T extends string>(m: ChatMessage, type: T) => { assert.equal(m.card?.type, type); return m.card as Extract<NonNullable<ChatMessage["card"]>, { type: T }>; };
  try {
    await db.exec(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
    await server.start();
    process.env.DATABASE_URL = "postgresql://postgres@" + server.getServerConn() + "/postgres";
    process.env.GEMINI_API_KEY = "test-only";

    // Asking for work before sharing anything explains what is needed.
    assert.match((await say("Score me", { action: "score" })).replies[0].content, /need your resume/);
    // A job pasted before the resume is remembered and scored as soon as the resume arrives.
    assert.match((await say("Here it is:\n" + JOB, { job_lines: { from: 2, to: 2 } })).replies[0].content, /read the job/);
    const scored = await say("", { attachment: "resume" }, { file: { name: "sam.pdf", text: RESUME } });
    assert.deepEqual(scored.context, { resume: "sam.pdf", job: "Developer, Example" });
    assert.equal(card(scored.replies[0], "score").report.parts.keywords, 100);
    assert.deepEqual(scored.messages[0].card, { type: "sent", file: "sam.pdf" });

    const tailored = card((await say("Tailor it", { action: "tailor" })).replies[0], "resume");
    assert.match(tailored.content, /Developed a React dashboard/); assert.doesNotMatch(tailored.content, /40/);
    assert.equal(tailored.notes.reverted.length, 1); assert.equal(typeof tailored.after, "number");
    // A new fact counts only when it is recognized as one.
    assert.doesNotMatch(card((await say("Mention Docker", { action: "edit_resume" })).replies[0], "resume").content, /Used Docker/);
    assert.match(card((await say("I also used Docker at the shop", { action: "edit_resume", adds_facts: true })).replies[0], "resume").content, /Used Docker/);

    // Facts added in the chat stay available to later rewrites.
    assert.equal((await db.query<{ facts: string }>("SELECT facts FROM cvs WHERE owner_id=$1", [alice])).rows[0].facts, "I also used Docker at the shop");
    assert.equal(card((await say("Interview me", { action: "interview" })).replies[0], "question").total, 1);
    const answered = await say("I built one", { action: "answer_interview" }, { voice: true });
    assert.deepEqual(answered.messages[0].card, { type: "sent", voice: true });
    assert.equal(card(answered.replies[0], "feedback").score, 55);
    assert.match(answered.replies[1].content, /last question/);
    card((await say("Cover letter please", { action: "write" })).replies[0], "draft");
    await say("Any tips?");
    assert.match(String(coachInput.cv), /Used Docker/); assert.equal((coachInput.match_report as { score: number }).score > 0, true);

    // Another visitor sees none of it.
    const other = await say("Go to job 1", { use_job: 1, action: "score" }, {}, bob);
    assert.deepEqual(other.context, { resume: null, job: null }); assert.match(other.replies[0].content, /need your resume/);
    await say("Tips?", {}, {}, bob);
    assert.equal(coachInput.cv, null); assert.equal(coachInput.job, null); assert.deepEqual(coachInput.other_jobs, []);

    const voice = (bytes: string, owner = alice) => { const f = new FormData(); f.append("file", new File([bytes], "voice.wav")); return transcribe(new Request("http://localhost/x", { method: "POST", headers: { cookie: "grill_ws=" + owner }, body: f })); };
    assert.equal((await voice("not audio at all")).status, 415);
    const heard = await voice("RIFF0000WAVEfmt "); assert.equal(heard.status, 200);
    assert.deepEqual(await heard.json(), { text: "Hello coach" }); assert.ok(sentAudio);

    // A new chat keeps the resume. Deleting removes everything.
    assert.deepEqual(await (await startOver(req())).json(), { context: { resume: "sam.pdf", job: null } });
    assert.equal((await db.query("SELECT 1 FROM chat_messages WHERE owner_id=$1", [alice])).rows.length, 0);
    process.env.GRILL_USER_DAILY_LIMIT = "1";
    assert.equal((await chat(req({ message: "Hi" }))).status, 429);
    delete process.env.GRILL_USER_DAILY_LIMIT;
    assert.equal((await chat(req({ message: "Hi" }, null))).status, 401);
    assert.equal((await chat(req({ message: " " }))).status, 400);
    await deleteAll(req({ confirm: "DELETE" }));
    for (const t of ["cvs", "jobs", "workspaces"]) assert.equal((await db.query(`SELECT 1 FROM ${t} WHERE owner_id=$1`, [alice])).rows.length, 0);
  } finally {
    await globalDb.grillPool?.end(); delete globalDb.grillPool;
    await server.stop(); await db.close();
    globalThis.fetch = old.fetch; delete process.env.GRILL_USER_DAILY_LIMIT;
    if (old.url === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = old.url;
    if (old.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = old.key;
  }
});
