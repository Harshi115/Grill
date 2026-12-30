import { ApiError, handle, json, requireSameOrigin } from "@/lib/api";
import { MAX_FILE_BYTES, readFileText } from "@/lib/files";
import { requestOwner } from "@/lib/owner";
export const runtime = "nodejs";

/** Reads the text of an uploaded file. The file itself is not stored. */
export async function POST(request: Request) {
  return handle(async () => {
    requireSameOrigin(request);
    await requestOwner(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 10_000) throw new ApiError(413, "Choose a file smaller than 4 MB.");
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "Choose a file to upload.");
    return json({ text: await readFileText(file.name, new Uint8Array(await file.arrayBuffer())) });
  });
}
