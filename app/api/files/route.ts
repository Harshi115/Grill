import { ApiError, handle, json, requireSameOrigin } from "@/lib/api";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";
const MAX_BYTES = 4 * 1024 * 1024;

/** Reads the text of an uploaded PDF, DOCX or TXT file. The file itself is not stored. */
export async function POST(request: Request) {
  return handle(async () => {
    requireSameOrigin(request);
    requestOwner(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 10_000) throw new ApiError(413, "Choose a file smaller than 4 MB.");
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "Choose a file to upload.");
    if (file.size > MAX_BYTES) throw new ApiError(413, "Choose a file smaller than 4 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = file.name.toLowerCase();
    let text: string;
    try {
      if (name.endsWith(".pdf")) {
        const { extractText } = await import("unpdf");
        text = (await extractText(bytes, { mergePages: false })).text.join("\n");
      } else if (name.endsWith(".docx")) {
        const mammoth = (await import("mammoth")).default;
        text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
      } else if (name.endsWith(".txt") || name.endsWith(".md")) {
        text = new TextDecoder().decode(bytes);
      } else throw new ApiError(415, "Upload a PDF, DOCX or TXT file.");
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(422, "This file couldn't be read. Try another format or paste the text.");
    }
    text = text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/ ?\r?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length < 30) throw new ApiError(422, "No text found. If this is a scanned image, an ATS can't read it either. Paste the text instead.");
    return json({ text: text.slice(0, 40000) });
  });
}
