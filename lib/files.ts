import { ApiError } from "./api";
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

export function tidyText(text: string) {
  return text.replace(/\u0000/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\r?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** Reads the text of a PDF, DOCX or TXT file. */
export async function readFileText(fileName: string, bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_FILE_BYTES) throw new ApiError(413, "Choose a file smaller than 4 MB.");
  const name = fileName.toLowerCase();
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
  text = tidyText(text);
  if (text.length < 30) throw new ApiError(422, "No text found. If this is a scanned image, an ATS can't read it either. Paste the text instead.");
  return text.slice(0, 40000);
}
