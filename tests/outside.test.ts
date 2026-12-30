import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import mammoth from "mammoth";
import { POST as telegramHook } from "../app/api/telegram/route";
import { resumeToDocx } from "../lib/docx";
import { isPublicAddress, pageToJob, readJobLink } from "../lib/job-link";
import { RESUME_STYLES } from "../lib/resume-lines";
import { handleTelegram } from "../lib/telegram";
import { harness } from "./harness";

test("job links cannot reach private addresses", async () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "2002:7f00:1::", "2001:db8::1", "nonsense"]) assert.equal(isPublicAddress(a), false, a);
  for (const a of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) assert.equal(isPublicAddress(a), true, a);
  let hits = 0;
  const server = http.createServer((_q, r) => { hits++; r.end("secret"); }).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, "http://localhost/", "http://[::1]/", "http://2130706433/", "http://0x7f.1/", "file:///etc/passwd", "http://user:pass@example.com/", "ftp://example.com/"]) await assert.rejects(readJobLink(url), /paste it here/, url);
  server.close(); assert.equal(hits, 0);
});

test("job pages are read from structured data, or from their text", () => {
  const data = { "@graph": [{ "@type": "Organization" }, { "@type": "JobPosting", title: "Analyst", hiringOrganization: { name: "Acme" }, description: "&lt;p&gt;Use SQL &amp;amp; Excel&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Reports&lt;/li&gt;&lt;/ul&gt;" }] };
  const page = pageToJob(`<script type="application/ld+json">{bad</script><script type="application/ld+json">${JSON.stringify(data)}</script>`);
  assert.match(page, /^Analyst\nCompany: Acme\n/); assert.match(page, /Use SQL & Excel/); assert.doesNotMatch(page, /</);
  assert.equal(pageToJob("<nav>Menu</nav><script>x()</script><h1>Analyst</h1><p>SQL</p>").replace(/\s+/g, " ").trim(), "Analyst SQL");
});

test("Word files keep all the text in order in every design", async () => {
  for (const style of RESUME_STYLES) {
    const buffer = await resumeToDocx("Sam Sample\nsam@example.com\n\nEXPERIENCE\nDeveloper, Shop\n- Built <b>A & B</b>\n- Second", style);
    assert.equal((await mammoth.extractRawText({ buffer })).value.replace(/\n+/g, "|"), "Sam Sample|sam@example.com|EXPERIENCE|Developer, Shop|Built <b>A & B</b>|Second|");
  }
});

test("Telegram needs the secret, and answers each update once", { timeout: 30000 }, () => harness(async ({ state, db }) => {
  const hook = (secret?: string) => telegramHook(new Request("http://localhost/api/telegram", { method: "POST", headers: secret ? { "x-telegram-bot-api-secret-token": secret } : {}, body: "{}" }));
  assert.equal((await hook("x")).status, 404);
  process.env.TELEGRAM_BOT_TOKEN = "test"; process.env.TELEGRAM_WEBHOOK_SECRET = "right";
  assert.equal((await hook()).status, 403); assert.equal((await hook("wrong")).status, 403); assert.equal((await hook("right")).status, 200);
  const chat = { id: 5, type: "private" };
  await handleTelegram(1, { chat, text: "Any tips?" });
  const sent = state.telegram.filter(t => t.method === "sendMessage"); assert.equal(sent.length, 1);
  assert.equal(sent[0].body.text, "Lead with your dashboard."); assert.equal(sent[0].body.reply_markup.keyboard[0][0].text, "What next?");
  await handleTelegram(1, { chat, text: "Any tips?" }); assert.equal(state.telegram.filter(t => t.method === "sendMessage").length, 1);
  await handleTelegram(2, { chat: { id: 6, type: "private" }, text: "What can you do?" });
  assert.match(state.telegram.at(-1)!.body.text, /Resume\n• Score it/);
  assert.equal((await db.query("SELECT DISTINCT owner_id FROM chat_messages")).rows.length, 2);
}));
