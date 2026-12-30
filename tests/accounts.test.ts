import assert from "node:assert/strict";
import test from "node:test";
import { POST as auth } from "../app/api/auth/route";
import { POST as chat } from "../app/api/chat/route";
import { POST as deleteAll } from "../app/api/workspace/delete/route";
import { alice, bob, card, harness, JOB, RESUME } from "./harness";

const password = "a long password";
const cookieOf = (r: Response) => r.headers.get("set-cookie")!.match(/grill_ws=([^;]+)/)![1];

test("accounts keep guest work, end old access and lock after wrong passwords", { timeout: 40000 }, () => harness(async ({ db, req, say, count }) => {
  await say("", { attachment: "resume" }, { file: { name: "sam.pdf", text: RESUME } });
  assert.equal((await auth(req({ action: "signup", email: "a@example.com", password: "short" }))).status, 400);
  const created = await auth(req({ action: "signup", email: " A@Example.com ", password }));
  assert.equal(created.status, 200); const session = cookieOf(created);
  assert.notEqual(session, alice);
  assert.match(created.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
  // The old guest cookie no longer opens the workspace.
  assert.equal((await chat(req({ message: "Hi" }, alice))).status, 401);
  assert.equal((await say("Hi", {}, {}, session)).context.resume, "sam.pdf");
  // It must not block signing in or starting over, though.
  assert.equal((await say("Hi", {}, {}, cookieOf(await auth(req({ action: "signin", email: "a@example.com", password }, alice))))).context.resume, "sam.pdf");
  assert.equal((await say("Hi", {}, {}, cookieOf(await auth(req({ action: "signout" }, alice))))).context.resume, null);
  const { rows } = await db.query<{ password_hash: string }>("SELECT password_hash FROM accounts"); assert.doesNotMatch(rows[0].password_hash, /password/);
  assert.equal((await auth(req({ action: "signup", email: "a@example.com", password }, bob))).status, 409);

  // Signing in from another device brings that guest's work along.
  await say(JOB, { job_lines: [{ from: 1, to: 1 }] }, {}, bob);
  const second = cookieOf(await auth(req({ action: "signin", email: "a@example.com", password }, bob)));
  const merged = await say("Hi", {}, {}, second);
  assert.deepEqual([merged.context.resume, merged.context.job], ["sam.pdf", "Developer, Example"]);
  assert.equal(await count("jobs", bob), 0); assert.equal(await count("jobs", alice), 1);
  const signedOut = await auth(req({ action: "signout" }, second)); assert.notEqual(cookieOf(signedOut), second);
  // A signed-out token is just an unknown guest with nothing in it.
  assert.equal((await say("Hi", {}, {}, second)).context.resume, null);

  // Paid accounts have a higher limit.
  process.env.GRILL_USER_DAILY_LIMIT = "1";
  assert.equal((await chat(req({ message: "Hi" }, session))).status, 429);
  await db.query("UPDATE accounts SET plan='pro'"); assert.equal((await chat(req({ message: "Hi" }, session))).status, 201);
  delete process.env.GRILL_USER_DAILY_LIMIT;

  for (let i = 0; i < 8; i++) assert.equal((await auth(req({ action: "signin", email: "a@example.com", password: "wrong" }, bob))).status, 401);
  assert.equal((await auth(req({ action: "signin", email: "a@example.com", password }, bob))).status, 429);
  assert.equal((await auth(req({ action: "signin", email: "nobody@example.com", password }, bob))).status, 401);

  const deleted = await deleteAll(req({ confirm: "DELETE" }, session));
  assert.equal(deleted.status, 200); assert.notEqual(cookieOf(deleted), session);
  for (const t of ["accounts", "sessions", "cvs", "jobs", "chat_messages", "workspaces"]) assert.equal(await count(t, alice), 0, t);
}));

test("a group sees scores and never resumes or chats", { timeout: 30000 }, () => harness(async ({ db, req, say }) => {
  assert.match((await say("Make a group", { action: "create_group", name: "Class" })).replies[0].content, /Sign in first/);
  const teacher = cookieOf(await auth(req({ action: "signup", email: "t@example.com", password })));
  const code = (await say("Make a group", { action: "create_group", name: "Class" }, {}, teacher)).replies[0].content.match(/Join group ([A-Z2-9]{8})/)![1];
  assert.match((await say("Join group ABCDEFGH as Bob", { action: "join_group", name: "Bob" }, {}, bob)).replies[0].content, /couldn’t find/);
  await say("", { attachment: "resume" }, { file: { name: "secret.pdf", text: RESUME } }, bob);
  await say(JOB, { job_lines: [{ from: 1, to: 1 }] }, {}, bob);
  assert.match((await say(`Join group ${code} as Bob`, { action: "join_group", name: "Bob" }, {}, bob)).replies[0].content, /can see your name/);
  const seen = await say("Show my group", {}, {}, teacher);
  const { rows } = card(seen.replies[0], "table"); assert.equal(rows[0][0], "Bob"); assert.match(rows[0][2], /^\d+$/);
  assert.doesNotMatch(JSON.stringify(seen), /secret|Sam Sample/);
  // Members cannot see the group, and leaving stops sharing.
  assert.match((await say("Show my group", {}, {}, bob)).replies[0].content, /don’t have a group/);
  await say("Leave the group", { action: "leave_group" }, {}, bob);
  assert.equal((await say("Show my group", {}, {}, teacher)).replies[0].card, null);
  assert.equal((await db.query("SELECT 1 FROM group_members")).rows.length, 0);
}));
