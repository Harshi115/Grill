"use client";
import { useState } from "react";

/** Plain-text editor beside a one-column, ATS-friendly preview that prints to PDF. */
export function ResumeSheet({ content }: { content: string }) {
  const lines = content.split("\n");
  const first = lines.findIndex(l => l.trim());
  let inHeader = true;
  return <article className="sheet" aria-label="Resume preview">{lines.map((raw, i) => {
    const line = raw.trim();
    if (!line) return null;
    if (i === first) return <h1 key={i}>{line}</h1>;
    if (line.length <= 60 && /\p{Lu}/u.test(line) && line === line.toUpperCase() && !/[\d@]/.test(line)) { inHeader = false; return <h2 key={i}>{line}</h2>; }
    if (/^[-•*]\s/.test(line)) return <p className="sheet-bullet" key={i}>{line.replace(/^[-•*]\s+/, "")}</p>;
    const entry = !inHeader && /^[-•*]\s/.test(lines[i + 1]?.trim() ?? "");
    return <p key={i} className={inHeader ? "sheet-contact" : entry ? "sheet-entry" : undefined}>{line}</p>;
  })}</article>;
}
export default function ResumeEditor({ value, onChange, disabled, fileName = "resume" }: { value: string; onChange: (value: string) => void; disabled?: boolean; fileName?: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(value); setStatus("Copied"); }
    catch { setStatus("Copy isn’t available. Select the text instead."); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `${fileName}.txt` });
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="editor">
    <div className="editor-side"><label htmlFor="resume-text">Edit text</label>
      <textarea id="resume-text" value={value} onChange={e => { onChange(e.target.value); setStatus(""); }} maxLength={40000} disabled={disabled} spellCheck/>
      <p className="muted small">Put section names in CAPITALS and start bullets with “- ”.</p></div>
    <div className="editor-side"><div className="section-line tight"><span className="panel-label">Preview</span>
      <div className="button-row"><span role="status" className="small muted">{status}</span><button type="button" className="button secondary" onClick={copy}>Copy</button><button type="button" className="button secondary" onClick={download}>Text file</button><button type="button" className="button secondary" onClick={() => window.print()}>Save as PDF</button></div></div>
      <ResumeSheet content={value}/></div>
  </div>;
}
