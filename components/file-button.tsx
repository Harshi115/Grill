"use client";
import { useRef, useState } from "react";
import { message, upload } from "@/lib/client";

/** Reads a PDF, DOCX or TXT file and returns its text. */
export default function FileButton({ onText, onError, disabled }: { onText: (text: string, name: string) => void; onError: (error: string) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true); onError("");
    try { onText((await upload<{ text: string }>("/api/cvs/parse", file)).text, file.name.replace(/\.[^.]+$/, "").slice(0, 120)); }
    catch (error) { onError(message(error)); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  return <>
    <input ref={input} type="file" hidden accept=".pdf,.docx,.txt,.md" onChange={e => read(e.target.files?.[0])}/>
    <button type="button" className="button secondary" disabled={disabled || busy} onClick={() => input.current?.click()}>{busy ? <><span className="spinner"/> Reading file…</> : "Upload PDF or DOCX"}</button>
  </>;
}
