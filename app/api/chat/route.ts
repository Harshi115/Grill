import { runAgent } from "@/lib/agent";
import { handle, json, readBody } from "@/lib/api";
import { getContext } from "@/lib/data";
import { requestOwner } from "@/lib/owner";
import { chatBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  return handle(async () => {
    const owner = await requestOwner(request);
    const messages = await runAgent(owner, await readBody(request, chatBodySchema));
    return json({ messages, context: await getContext(owner) }, 201);
  });
}
