import { NextResponse } from "next/server";
import { z } from "zod";
import { ModelError } from "./gemini";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser clients may omit Origin.
  try {
    if (new URL(origin).host !== (request.headers.get("host") || new URL(request.url).host)) {
      throw new Error("Different origin");
    }
  } catch {
    throw new ApiError(403, "Cross-origin requests are not allowed.");
  }
}
export async function readBody<S extends z.ZodTypeAny>(request: Request, schema: S): Promise<z.output<S>> {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "Send application/json.");
  }
  requireSameOrigin(request);
  const raw = await request.text();
  if (raw.length > 150_000) throw new ApiError(413, "Request is too large.");
  let body: unknown;
  try { body = JSON.parse(raw); } catch { throw new ApiError(400, "Invalid JSON body."); }
  const result = schema.safeParse(body);
  if (!result.success) throw new ApiError(400, result.error.issues[0]?.message ?? "Invalid input.");
  return result.data;
}
export const uuid = z.string().uuid();
export function requireId(id: string): string {
  if (!uuid.safeParse(id).success) throw new ApiError(400, "Invalid ID.");
  return id;
}
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try { return await fn(); } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    if (error instanceof ModelError) return json({ error: error.message }, 502);
    console.error("Grill request failed", error instanceof Error ? error.name : "UnknownError");
    return json({ error: "Something went wrong. Check your server configuration and try again." }, 500);
  }
}
