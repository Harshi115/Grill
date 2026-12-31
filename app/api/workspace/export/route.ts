import { handle } from "@/lib/api";
import { query } from "@/lib/db";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";

const parts = {
  resumes: "SELECT name,content,facts,created_at FROM cvs WHERE owner_id=$1 ORDER BY created_at",
  rewritten_resumes: "SELECT v.content,v.created_at FROM resume_versions v JOIN cvs c ON c.id=v.cv_id WHERE c.owner_id=$1 ORDER BY v.created_at",
  jobs: "SELECT title,company,description,created_at FROM jobs WHERE owner_id=$1 ORDER BY created_at",
  applications: "SELECT title,company,status,status_date::text,follow_up::text FROM applications WHERE owner_id=$1 ORDER BY status_date",
  interviews: "SELECT kind,level,items,created_at FROM interviews WHERE owner_id=$1 ORDER BY created_at",
  stories: "SELECT story FROM stories WHERE owner_id=$1",
  messages: "SELECT role,content,card,created_at FROM chat_messages WHERE owner_id=$1 ORDER BY id"
};
/** Everything saved for this visitor, as one file. */
export async function GET(request: Request) {
  return handle(async () => {
    const owner = await requestOwner(request);
    const data: Record<string, unknown> = {};
    for (const [name, sql] of Object.entries(parts)) data[name] = await query(sql, [owner]);
    return new Response(JSON.stringify(data, null, 2), { headers: {
      "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="grill-data.json"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  });
}
