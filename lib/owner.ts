import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { ApiError, uuid } from "./api";
import { query } from "./db";

export const COOKIE = "grill_ws";
const NOBODY = "00000000-0000-0000-0000-000000000000";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export interface Visitor { owner: string; token: string; email: string | null }

/**
 * The cookie is a random UUID. For someone signed in it is a session token.
 * For a guest it is directly the ID of their workspace, which stops working once an account owns that workspace.
 */
export async function resolveVisitor(token: string | undefined): Promise<Visitor | null> {
  if (!token || !uuid.safeParse(token).success || token === NOBODY) return null;
  const [row] = await query<{ owner_id: string | null; email: string | null; taken: boolean }>(
    `SELECT s.owner_id, a.email, EXISTS (SELECT 1 FROM accounts WHERE owner_id=$2::uuid) AS taken
     FROM (SELECT 1) one LEFT JOIN sessions s ON s.token_hash=$1 AND s.expires_at>now() LEFT JOIN accounts a ON a.owner_id=s.owner_id`,
    [hashToken(token), token]);
  if (row.owner_id) return { owner: row.owner_id, token, email: row.email };
  return row.taken ? null : { owner: token, token, email: null };
}
export async function pageVisitor() {
  const visitor = await resolveVisitor((await cookies()).get(COOKIE)?.value);
  return { owner: visitor?.owner ?? NOBODY, email: visitor?.email ?? null, expired: !visitor };
}
export const visitorFrom = (request: Request) => resolveVisitor((request.headers.get("cookie") ?? "").match(/(?:^|;\s*)grill_ws=([^;]+)/)?.[1]);
export async function requestVisitor(request: Request): Promise<Visitor> {
  const visitor = await visitorFrom(request);
  if (!visitor) throw new ApiError(401, "Your session has ended. Reload the page, or sign in again.");
  return visitor;
}
export const requestOwner = async (request: Request) => (await requestVisitor(request)).owner;

const limit = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};
/** Counts AI requests and stops when a person, or the whole site, has used today's allowance. */
export async function spend(owner: string, calls = 1) {
  const [{ total, pro }] = await query<{ total: number; pro: boolean }>(
    "SELECT (SELECT coalesce(sum(calls),0)::int FROM ai_usage WHERE day=current_date) AS total, EXISTS (SELECT 1 FROM accounts WHERE owner_id=$1 AND plan='pro') AS pro", [owner]);
  if (total + calls > limit("GRILL_SITE_DAILY_LIMIT", 10000)) throw new ApiError(429, "Grill has reached its AI limit for today. Please come back tomorrow.");
  const [row] = await query<{ calls: number }>(
    `INSERT INTO ai_usage(owner_id,calls) VALUES ($1,$2)
     ON CONFLICT (day,owner_id) DO UPDATE SET calls=ai_usage.calls+$2 WHERE ai_usage.calls+$2 <= $3 RETURNING calls`,
    [owner, calls, pro ? limit("GRILL_PRO_DAILY_LIMIT", 1000) : limit("GRILL_USER_DAILY_LIMIT", 150)]);
  if (!row) throw new ApiError(429, `You've used today's ${pro ? "" : "free "}messages. They reset tomorrow.`);
}
