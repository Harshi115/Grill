import { handle, readBody } from "@/lib/api";
import { letterToDocx, resumeToDocx } from "@/lib/docx";
import { requestOwner } from "@/lib/owner";
import { docxBodySchema } from "@/lib/schemas";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return handle(async () => {
    const { content, style, kind } = await readBody(request, docxBodySchema);
    await requestOwner(request);
    return new Response(new Uint8Array(await (kind === "letter" ? letterToDocx(content) : resumeToDocx(content, style))), { headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": 'attachment; filename="document.docx"', "Cache-Control": "private, no-store" } });
  });
}
