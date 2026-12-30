import { cookies } from "next/headers";
import { ApiError, uuid } from "./api";
import { query } from "./db";

export const WORKSPACE_COOKIE = "grill_ws";
const NOBODY = "00000000-0000-0000-0000-000000000000";

// The cookie is a random UUID set by middleware. It is the only key to a visitor's data.
export async function pageOwner(): Promise<string> {
  const value = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  return value && uuid.safeParse(value).success ? value : NOBODY;
}
export function requestOwner(request: Request): string {
  const match = (request.headers.get("cookie") ?? "").match(/(?:^|;\s*)grill_ws=([^;]+)/);
  if (!match || !uuid.safeParse(match[1]).success) throw new ApiError(401, "Your session is missing. Reload the page with cookies enabled.");
  return match[1];
}

const limit = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};
// Counts one AI request and stops when a visitor, or the whole site, has used today's allowance.
export async function spend(owner: string, calls = 1) {
  const [{ total }] = await query<{ total: number }>(
    "SELECT coalesce(sum(calls),0)::int AS total FROM ai_usage WHERE day=current_date");
  if (total + calls > limit("GRILL_SITE_DAILY_LIMIT", 1000)) throw new ApiError(429, "Grill has reached its AI limit for today. Please come back tomorrow.");
  const [row] = await query<{ calls: number }>(
    `INSERT INTO ai_usage(owner_id,calls) VALUES ($1,$2)
     ON CONFLICT (day,owner_id) DO UPDATE SET calls=ai_usage.calls+$2 WHERE ai_usage.calls+$2 <= $3 RETURNING calls`,
    [owner, calls, limit("GRILL_USER_DAILY_LIMIT", 150)]);
  if (!row) throw new ApiError(429, "You've reached today's AI limit. Please come back tomorrow.");
}
