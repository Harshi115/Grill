import { handle, json, readBody } from "@/lib/api";
import { requestOwner, spend } from "@/lib/owner";
import { optimizeResume } from "@/lib/resume";
import { improveBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  return handle(async () => {
    const owner = requestOwner(request);
    const { content } = await readBody(request, improveBodySchema);
    await spend(owner);
    return json(await optimizeResume(content));
  });
}
