import { AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, TextRun } from "docx";
import { parseResume, type ResumeStyle } from "./resume-lines";

const looks = {
  classic: { font: "Times New Roman", size: 22, align: AlignmentType.CENTER },
  modern: { font: "Calibri", size: 22, align: AlignmentType.LEFT },
  compact: { font: "Arial", size: 19, align: AlignmentType.LEFT }
} as const;

/** One column of real text with no tables or text boxes, so any ATS can read it. */
export function resumeToDocx(content: string, style: ResumeStyle): Promise<Buffer> {
  const { font, size, align } = looks[style];
  const gap = style === "compact" ? 40 : 80;
  return Packer.toBuffer(new Document({
    styles: { default: { document: { run: { font, size } } } },
    numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 220 } } } }] }] },
    sections: [{
      properties: { page: { margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } },
      children: parseResume(content).map(({ kind, text }) => {
        if (kind === "name") return new Paragraph({ alignment: align, children: [new TextRun({ text, bold: true, size: size + 14 })] });
        if (kind === "contact") return new Paragraph({ alignment: align, children: [new TextRun({ text })] });
        if (kind === "heading") return new Paragraph({ spacing: { before: gap * 3, after: gap }, keepNext: true, border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 2 } }, children: [new TextRun({ text, bold: true })] });
        if (kind === "bullet") return new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun({ text })] });
        return new Paragraph({ spacing: kind === "entry" ? { before: gap } : undefined, keepNext: kind === "entry", children: [new TextRun({ text, bold: kind === "entry" })] });
      })
    }]
  }));
}

/** A plain letter: one paragraph for each line of text. */
export const letterToDocx = (content: string): Promise<Buffer> => Packer.toBuffer(new Document({
  styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
  sections: [{ children: content.split("\n").filter(l => l.trim()).map(text => new Paragraph({ spacing: { after: 160 }, children: [new TextRun(text.trim())] })) }]
}));
