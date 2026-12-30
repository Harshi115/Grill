import { randomUUID } from "node:crypto";
import { handle, json, readBody } from "@/lib/api";
import { signIn, signOut, signUp } from "@/lib/auth";
import { workspaceCookie } from "@/lib/cookie";
import { visitorFrom } from "@/lib/owner";
import { authBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, authBodySchema);
    // A cookie that stopped working must not stop anyone from signing in, so it counts as a new guest.
    const fresh = randomUUID();
    const visitor = await visitorFrom(request) ?? { owner: fresh, token: fresh, email: null };
    let token: string;
    if (body.action === "signout") { await signOut(visitor); token = randomUUID(); }
    else token = await (body.action === "signup" ? signUp : signIn)(visitor, body.email, body.password);
    const response = json({ email: body.action === "signout" ? null : body.email });
    response.headers.set("Set-Cookie", workspaceCookie(request, token));
    return response;
  });
}
