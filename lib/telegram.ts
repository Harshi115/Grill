import { runAgent } from "./agent";
import { ApiError } from "./api";
import { cardToText } from "./card-text";
import { newChat } from "./data";
import { query } from "./db";
import { resumeToDocx } from "./docx";
import { MAX_FILE_BYTES, readFileText } from "./files";
import { ModelError } from "./gemini";
import type { Speech } from "./types";
import { transcribe } from "./voice";

export interface TelegramMessage {
  chat: { id: number; type: string }; text?: string; caption?: string;
  document?: { file_id: string; file_name?: string; file_size?: number };
  voice?: { file_id: string; duration: number; mime_type?: string; file_size?: number }
}
const api = (path: string) => `https://api.telegram.org/${path}`;
async function call(method: string, body: BodyInit | object) {
  const form = body instanceof FormData;
  const response = await fetch(api(`bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`), { method: "POST", ...(form ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const data = await response.json() as { ok: boolean; result: { file_path?: string } };
  if (!data.ok) throw new Error(`Telegram ${method} failed`);
  return data.result;
}
async function send(chat_id: number, text: string, buttons: string[] = []) {
  for (let i = 0; i < text.length; i += 4000) {
    const last = i + 4000 >= text.length;
    await call("sendMessage", { chat_id, text: text.slice(i, i + 4000), ...(last && buttons.length && { reply_markup: { keyboard: buttons.map(b => [{ text: b }]), resize_keyboard: true, one_time_keyboard: true } }) });
  }
}
async function download(file_id: string, size = 0) {
  if (size > MAX_FILE_BYTES) throw new ApiError(413, "Please send a file smaller than 4 MB.");
  const { file_path } = await call("getFile", { file_id });
  const response = await fetch(api(`file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file_path}`));
  if (!response.ok) throw new Error("Telegram download failed");
  return Buffer.from(await response.arrayBuffer());
}

/** Answers one Telegram message with the same agent the website uses. Telegram repeats updates, so each is handled once. */
export async function handleTelegram(updateId: number, message: TelegramMessage) {
  const chat = message.chat.id;
  const [row] = await query<{ owner_id: string }>(
    `INSERT INTO telegram_chats(chat_id,last_update) VALUES ($1,$2)
     ON CONFLICT (chat_id) DO UPDATE SET last_update=$2 WHERE telegram_chats.last_update<$2 RETURNING owner_id`, [chat, updateId]);
  if (!row) return;
  try {
    let text = message.text ?? message.caption ?? "";
    if (/^\/start\b/.test(text)) return await send(chat, "Hi, I'm Grill, your career coach. Send your resume as a PDF or Word file, then paste a job description or send its link. You can also send voice messages.\n\n/new starts a fresh chat.", ["What can you do?"]);
    if (/^\/new\b/.test(text)) { await newChat(row.owner_id); return await send(chat, "Fresh start. I still have your resume."); }
    await call("sendChatAction", { chat_id: chat, action: "typing" });
    let file = null, speech: Speech | undefined;
    if (message.document) {
      const name = message.document.file_name ?? "file";
      file = { name: name.slice(0, 200), text: await readFileText(name, new Uint8Array(await download(message.document.file_id, message.document.file_size))) };
    }
    if (message.voice) {
      if (message.voice.duration > 120) throw new ApiError(413, "Please keep voice messages under two minutes.");
      ({ text, speech } = await transcribe(row.owner_id, await download(message.voice.file_id, message.voice.file_size), "audio/ogg", message.voice.duration));
    }
    if (!text.trim() && !file) return await send(chat, "Send me text, a voice message, or a PDF or Word file.");
    const replies = (await runAgent(row.owner_id, { message: text.slice(0, 40000), file, voice: !!message.voice, speech })).filter(m => m.role === "coach");
    for (const [i, reply] of replies.entries()) {
      await send(chat, [reply.content.replace(/\*\*/g, ""), reply.card && cardToText(reply.card)].filter(Boolean).join("\n\n"), i === replies.length - 1 ? reply.follow_ups : []);
      if (reply.card?.type === "resume") {
        const form = new FormData();
        form.append("chat_id", String(chat)); form.append("document", new Blob([new Uint8Array(await resumeToDocx(reply.card.content, "modern"))]), "resume.docx");
        await call("sendDocument", form);
      }
    }
  } catch (error) {
    const known = error instanceof ApiError || error instanceof ModelError;
    if (!known) console.error("Telegram message failed", error instanceof Error ? error.name : "UnknownError");
    await send(chat, known ? error.message : "Something went wrong. Please try again.").catch(() => {});
  }
}
