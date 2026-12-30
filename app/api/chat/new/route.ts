import { handle, json, requireSameOrigin } from "@/lib/api";
import { getContext, newChat } from "@/lib/data";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    requireSameOrigin(request);
    const owner = await requestOwner(request);
    await newChat(owner);
    return json({ context: await getContext(owner) });
  });
}
