"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { message, post } from "@/lib/client";
import type { Keyword, ResumeNotes, ResumeVersion } from "@/lib/types";
import ResumeEditor from "./resume-editor";
import { Empty, ErrorNotice } from "./ui";

export function Notes({ notes }: { notes: ResumeNotes }) {
  return <div className="two-col">
    {notes.changes.length > 0 && <section className="panel pad"><h2>What changed</h2><ul className="plain">{notes.changes.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
    {(notes.omitted.length > 0 || notes.reverted.length > 0) && <section className="panel pad"><h2>Check these</h2>
      {notes.omitted.length > 0 && <details open><summary>{notes.omitted.length} line{notes.omitted.length === 1 ? "" : "s"} left out of the new version</summary><ul className="plain">{notes.omitted.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
      {notes.reverted.length > 0 && <details><summary>{notes.reverted.length} rewrite{notes.reverted.length === 1 ? "" : "s"} rejected</summary><p className="muted small">These added something your resume doesn’t say, so your original wording was kept.</p><ul className="plain">{notes.reverted.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
    </section>}
  </div>;
}
export default function ResumeOptimizer({ jobId, jobTitle, cvId, cvName, cvContent, version, missing }: {
  jobId: string; jobTitle: string; cvId: string; cvName: string; cvContent: string; version: ResumeVersion | null; missing: Keyword[]
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(version);
  const [text, setText] = useState(version?.content ?? cvContent);
  const [busy, setBusy] = useState<"" | "optimize" | "save">("");
  const [error, setError] = useState("");
  async function optimize() {
    if (draft && text !== draft.content && !window.confirm("Replace your edits with a new version?")) return;
    setBusy("optimize"); setError("");
    try { const result = await post<ResumeVersion>(`/api/jobs/${jobId}/resume`); setDraft(result); setText(result.content); }
    catch (error) { setError(message(error)); }
    finally { setBusy(""); }
  }
  async function save() {
    setBusy("save"); setError("");
    try {
      await post(`/api/jobs/${jobId}/cv`, { name: `Tailored for ${jobTitle}`.slice(0, 120), content: text });
      await post(`/api/jobs/${jobId}/ats`).catch(() => null);
      router.push(`/jobs/${jobId}/match`); router.refresh();
    } catch (error) { setError(message(error)); setBusy(""); }
  }
  const run = <button type="button" className={draft ? "button secondary" : "button primary"} disabled={!!busy} onClick={optimize}>{busy === "optimize" ? <><span className="spinner"/> Rewriting…</> : draft ? "Rewrite again" : "Tailor my resume"}</button>;
  if (!draft) return <><Empty title="Tailor your resume to this job" description={`Grill rewrites “${cvName}” using the job’s wording. It only uses facts already in your resume, and you can edit the result.`} action={run}/><ErrorNotice error={error}/></>;
  return <div className="stack">
    <div className="toolbar"><p className="muted">Based on {draft.cv_id === cvId ? cvName : "an earlier version of your resume"}. Read every line before you send it.</p><div className="button-row">{run}
      <button type="button" className="button primary" disabled={!!busy || !text.trim()} onClick={save}>{busy === "save" ? <><span className="spinner"/> Scoring…</> : "Save and score again"}</button></div></div>
    <ErrorNotice error={error}/>
    {missing.length > 0 && <section className="panel pad"><h2>Do you have any of these?</h2><p className="muted small">The job asks for them, but your resume doesn’t mention them. If you do have the experience, add it to the text below.</p><ul className="chips">{missing.map(k => <li className="chip" key={k.term}>{k.term}</li>)}</ul></section>}
    <ResumeEditor value={text} onChange={setText} disabled={!!busy} fileName={`resume-${jobTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`}/>
    <Notes notes={draft.notes}/>
  </div>;
}
