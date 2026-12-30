import { NextRequest, NextResponse } from "next/server";

const COOKIE = "grill_ws";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Gives each visitor a private workspace cookie. The random value is what separates their data.
function withWorkspace(request: NextRequest) {
  if (UUID.test(request.cookies.get(COOKIE)?.value ?? "")) return NextResponse.next();
  const id = crypto.randomUUID();
  request.cookies.set(COOKIE, id);
  const response = NextResponse.next({ request: { headers: request.headers } });
  const https = (request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol).startsWith("https");
  response.cookies.set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return response;
}

// Production needs either a shared password (GRILL_PASSWORD) or an explicit choice to be open (GRILL_PUBLIC=true).
export function middleware(request: NextRequest) {
  // Telegram's servers have no cookie or password. That route checks its own secret.
  if (request.nextUrl.pathname === "/api/telegram") return NextResponse.next();
  const password = process.env.GRILL_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV === "production" && process.env.GRILL_PUBLIC !== "true") {
      return new NextResponse("Set GRILL_PASSWORD, or GRILL_PUBLIC=true to let anyone use Grill.", { status: 503 });
    }
    return withWorkspace(request);
  }
  const expected = "Basic " + btoa("grill:" + password);
  const actual = request.headers.get("authorization") ?? "";
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) {
    diff |= (actual.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  }
  if (diff !== 0) {
    return new NextResponse("Sign in to Grill.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Grill", charset="UTF-8"', "Cache-Control": "no-store" }
    });
  }
  return withWorkspace(request);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
