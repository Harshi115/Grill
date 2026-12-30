import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { hashToken } from "@/lib/owner";
import { handleTelegram, type TelegramMessage } from "@/lib/telegram";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !process.env.TELEGRAM_BOT_TOKEN) return new Response(null, { status: 404 });
  const given = hashToken(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(hashToken(secret)))) return new Response(null, { status: 403 });
  const update = await request.json().catch(() => null) as { update_id?: number; message?: TelegramMessage } | null;
  // Reply at once and do the work afterwards, because Telegram resends slow requests.
  if (update?.update_id && update.message?.chat.type === "private") after(() => handleTelegram(update.update_id!, update.message!));
  return new Response("ok");
}
