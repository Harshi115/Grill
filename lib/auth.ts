import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { ApiError } from "./api";
import { query, transaction } from "./db";
import { hashToken, type Visitor } from "./owner";

const SESSION_DAYS = 90;
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password.normalize("NFKC"), salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt)).toString("hex")}`;
}
async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(":").map(part => Buffer.from(part, "hex"));
  return timingSafeEqual(await derive(password, salt), key);
}
async function startSession(client: PoolClient, owner: string) {
  const token = randomUUID();
  await client.query("DELETE FROM sessions WHERE expires_at<now()");
  await client.query("INSERT INTO sessions(token_hash,owner_id,expires_at) VALUES ($1,$2,now()+$3*interval '1 day')", [hashToken(token), owner, SESSION_DAYS]);
  return token;
}

/** Creates an account around the guest's current workspace, so nothing is lost. Returns the new cookie value. */
export async function signUp(visitor: Visitor, email: string, password: string) {
  if (visitor.email) throw new ApiError(409, "You're already signed in.");
  const hash = await hashPassword(password);
  return transaction(async client => {
    const { rowCount } = await client.query("INSERT INTO accounts(owner_id,email,password_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [visitor.owner, email, hash]);
    if (!rowCount) throw new ApiError(409, "There is already an account with this email. Sign in instead.");
    return startSession(client, visitor.owner);
  });
}

const DUMMY = `${"00".repeat(16)}:${"00".repeat(64)}`;
/** Signs in and moves anything saved as a guest into the account. Returns the new cookie value. */
export async function signIn(visitor: Visitor, email: string, password: string) {
  const [account] = await query<{ owner_id: string; password_hash: string; locked: boolean }>(
    "SELECT owner_id,password_hash,coalesce(locked_until>now(),false) AS locked FROM accounts WHERE email=$1", [email]);
  if (account?.locked) throw new ApiError(429, "Too many wrong passwords. Try again in 15 minutes.");
  // Unknown emails take the same time as wrong passwords.
  const ok = await checkPassword(password, account?.password_hash ?? DUMMY);
  if (!account || !ok) {
    if (account) await query(
      `UPDATE accounts SET failed_logins=CASE WHEN failed_logins>=7 THEN 0 ELSE failed_logins+1 END,
       locked_until=CASE WHEN failed_logins>=7 THEN now()+interval '15 minutes' END WHERE owner_id=$1`, [account.owner_id]);
    throw new ApiError(401, "Wrong email or password.");
  }
  const guest = visitor.email ? null : visitor.owner;
  return transaction(async client => {
    await client.query("UPDATE accounts SET failed_logins=0,locked_until=NULL WHERE owner_id=$1", [account.owner_id]);
    if (guest && guest !== account.owner_id) {
      for (const table of ["cvs", "jobs", "chat_messages", "stories", "applications", "groups"]) {
        await client.query(`UPDATE ${table} SET owner_id=$2 WHERE owner_id=$1`, [guest, account.owner_id]);
      }
      await client.query("UPDATE interviews SET owner_id=$2,active=false WHERE owner_id=$1", [guest, account.owner_id]);
      await client.query("UPDATE group_members m SET owner_id=$2 WHERE owner_id=$1 AND NOT EXISTS (SELECT 1 FROM group_members x WHERE x.group_id=m.group_id AND x.owner_id=$2)", [guest, account.owner_id]);
      await client.query("DELETE FROM group_members WHERE owner_id=$1", [guest]);
      // Keep working on the guest's resume and job if there were any.
      await client.query(
        `INSERT INTO workspaces(owner_id,cv_id,job_id) SELECT $2,cv_id,job_id FROM workspaces WHERE owner_id=$1 AND (cv_id IS NOT NULL OR job_id IS NOT NULL)
         ON CONFLICT (owner_id) DO UPDATE SET cv_id=coalesce(excluded.cv_id,workspaces.cv_id), job_id=coalesce(excluded.job_id,workspaces.job_id), mode=NULL`, [guest, account.owner_id]);
      await client.query("DELETE FROM workspaces WHERE owner_id=$1", [guest]);
    }
    return startSession(client, account.owner_id);
  });
}
export const signOut = (visitor: Visitor) => query("DELETE FROM sessions WHERE token_hash=$1", [hashToken(visitor.token)]);
