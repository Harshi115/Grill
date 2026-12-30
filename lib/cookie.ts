import { COOKIE } from "./owner";
/** Builds the workspace cookie with the same settings the middleware uses. */
export function workspaceCookie(request: Request, value: string) {
  const https = (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol).startsWith("https");
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}${https ? "; Secure" : ""}`;
}
