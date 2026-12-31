import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import type { Pool } from "pg";
import { POST as chat } from "../app/api/chat/route";
import type { ChatContext, ChatMessage } from "../lib/types";

export const alice = "11111111-1111-4111-8111-111111111111", bob = "22222222-2222-4222-8222-222222222222";
export const JOB = "Developer at Example. React required for this role. We build shops for small businesses.";
export const RESUME = "Sam Sample\nsam@example.com\nExperience\nBuilt a React dashboard for a shop.";
type Input = Record<string, any>;

/** Runs the real routes on a real database, with only the AI and Telegram replaced. */
export async function harness(run: (h: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  const h = await setup();
  try { await run(h); } finally { await h.close(); }
}
async function setup() {
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 4 });
  const env = { ...process.env }, realFetch = globalThis.fetch;
  const globalDb = globalThis as typeof globalThis & { grillPool?: Pool };
  const state = { route: {} as Input, inputs: {} as Record<string, Input>, telegram: [] as { method: string; body: Input }[], aiCalls: 0, sentAudio: "" };
  const reply = (kind: string, input: Input, output: unknown) => { state.inputs[kind] = input; return output; };
  const ai = (parts: Input[]): unknown => {
    const input = JSON.parse(parts[0].text) as Input;
    if ("message_lines" in input) return reply("route", input, { action: "answer", ...state.route });
    if (input.task === "transcribe") { state.sentAudio = parts[1].inlineData.mimeType; return { text: "Hello coach", fillers: [{ word: "um", count: 2 }, { word: "like", count: 0 }] }; }
    if ("known_skill_tags" in input) return { title: "Developer", company: String(input.job_description ?? JSON.stringify(input)).includes("Acme") ? "Acme" : "Example", requirements: [{ requirement: "React experience", priority: "must-have", skill_tag: "react", source_quote: "React required" }] };
    if ("already_asked" in input) return reply("interview", input, { questions: [1, 2, 3].map(n => ({ question: `Question ${n}?`, tests: "Depth", rubric: ["Example", "Detail"] })) });
    if ("quiz_topic" in input) return reply("quiz", input, { topic: "SQL", questions: [1, 2, 3, 4, 5].map(n => ({ question: `Q${n}?`, options: ["right", "b", "c", "d"], answer: 0, why: "Because." })) });
    if ("last_message" in input) return reply("salary", input, { answer: "We can offer 50,000.", follow_ups: [] });
    if ("source_lines" in input) return reply("stories", input, { stories: [
      { title: "Dashboard", situation: "A shop. [what was the problem?]", task: "[your goal]", action: "Built a React dashboard.", result: "[what changed?]", fits: ["Tell me about a project"], lines: [4] },
      { title: "Invented", situation: "A shop.", task: "Lead.", action: "Led 40 engineers.", result: "Saved 90%.", fits: ["Leadership"], lines: [4] }] });
    if ("job_keywords" in input) return { sections: [{ heading: "HEADER", items: [{ type: "text", text: "Sam Sample", lines: [1] }] }, { heading: "Experience", items: [{ type: "bullet", text: "Developed a React dashboard for a shop.", lines: [4] }, { type: "bullet", text: "Led 40 engineers.", lines: [4] }, ...(input.instruction ? [{ type: "bullet", text: "Used Docker.", lines: [input.cv_lines.length] }] : [])] }], changes: ["Clearer verb."] };
    if ("requirements" in input && "cv_lines" in input) return { matches: input.requirements.map((r: { id: string }) => ({ requirement_id: r.id, status: "matched", lines: [1], advice: "" })), fixes: ["Add numbers."] };
    if ("candidate_answer" in input) { const score = Number(input.candidate_answer.match(/score (\d+)/)?.[1] ?? 55); return { score, strengths: [], missing: ["Say what you built"], feedback: "Describe one component." }; }
    if ("application_question" in input) return { segments: [{ kind: "gap", text: "[needs your input: why this employer]", evidence: [] }] };
    if ("request" in input) return reply("report", input, { summary: "Here is your report.", sections: [{ heading: "Week 1", items: ["Learn Docker"] }], follow_ups: [] });
    if ("question" in input) return reply("coach", input, { answer: "Lead with your dashboard.", follow_ups: ["What next?"] });
    return { keywords: [{ term: "React", variants: [], priority: "must-have" }, { term: "Kubernetes", priority: "must-have" }] };
  };
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.telegram.org/")) {
      const method = String(url).split("/").at(-1)!;
      state.telegram.push({ method, body: init?.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ ok: true, result: {} });
    }
    state.aiCalls++;
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(ai(JSON.parse(String(init?.body)).contents[0].parts)) }] } }] });
  };
  await db.exec(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
  await server.start();
  process.env.DATABASE_URL = "postgresql://postgres@" + server.getServerConn() + "/postgres";
  process.env.GEMINI_API_KEY = "test-only";
  const req = (body: unknown = {}, cookie: string | null = alice) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json", ...(cookie && { cookie: "grill_ws=" + cookie }) }, body: JSON.stringify(body) });
  const say = async (message: string, route: Input = {}, extra: Input = {}, cookie = alice) => {
    state.route = route;
    const res = await chat(req({ message, ...extra }, cookie));
    const body = await res.json() as { messages: ChatMessage[]; context: ChatContext; error?: string };
    assert.equal(res.status, 201, body.error);
    return { ...body, replies: body.messages.filter(m => m.role === "coach") };
  };
  const count = async (table: string, owner: string) => (await db.query(`SELECT 1 FROM ${table} WHERE owner_id=$1`, [owner])).rows.length;
  const close = async () => {
    await globalDb.grillPool?.end(); delete globalDb.grillPool;
    await server.stop(); await db.close();
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
  };
  return { db, state, req, say, count, close };
}
export function card<T extends string>(m: ChatMessage, type: T) { assert.equal(m.card?.type, type, m.content); return m.card as Extract<NonNullable<ChatMessage["card"]>, { type: T }>; }
