import { handle, json } from "@/lib/api";
import { getGaps } from "@/lib/data";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return handle(async () => json({ gaps: await getGaps(requestOwner(request)) }));
}
