import { saveEditedResume } from "@/lib/agent";
import { handle, json, readBody } from "@/lib/api";
import { getContext } from "@/lib/data";
import { requestOwner } from "@/lib/owner";
import { resumeBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    const { content } = await readBody(request, resumeBodySchema);
    const owner = await requestOwner(request);
    const messages = await saveEditedResume(owner, content);
    return json({ messages, context: await getContext(owner) }, 201);
  });
}
