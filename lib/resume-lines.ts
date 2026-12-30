export const RESUME_STYLES = ["classic", "modern", "compact"] as const;
export type ResumeStyle = typeof RESUME_STYLES[number];
export type ResumeLine = { kind: "name" | "contact" | "heading" | "entry" | "bullet" | "text"; text: string };

/** Reads the plain-text resume format: name first, headings in capitals, bullets starting with "- ". */
export function parseResume(content: string): ResumeLine[] {
  const lines = content.split("\n").map(l => l.trim()).filter(Boolean);
  let header = true;
  return lines.map((text, i) => {
    if (i === 0) return { kind: "name", text };
    if (text.length <= 60 && /\p{Lu}/u.test(text) && text === text.toUpperCase() && !/[\d@]/.test(text)) { header = false; return { kind: "heading", text }; }
    if (/^[-•*]\s/.test(text)) return { kind: "bullet", text: text.replace(/^[-•*]\s+/, "") };
    if (header) return { kind: "contact", text };
    return { kind: /^[-•*]\s/.test(lines[i + 1] ?? "") ? "entry" : "text", text };
  });
}
