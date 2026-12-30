"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post, message } from "@/lib/client";
import { ErrorNotice } from "./ui";
export default function GenerateQuestions({ jobId, partial = false }: { jobId: string; partial?: boolean }) {
  const router = useRouter();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function generate() {
    setBusy(true); setError("");
    try { await post(`/api/jobs/${jobId}/questions`); router.refresh(); }
    catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <div className="action-stack"><button type="button" className="button primary" disabled={busy} onClick={generate}>
    {busy ? <><span className="spinner"/> Generating questions…</> : partial ? "Create missing questions" : "Create interview questions"}
  </button><ErrorNotice error={error}/></div>;
}
