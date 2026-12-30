"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import FileButton from "./file-button";
import { ErrorNotice } from "./ui";
import { message, post } from "@/lib/client";
import type { Cv, Job } from "@/lib/types";

export default function PasteForm({ cvs }: { cvs: Pick<Cv,"id"|"name"|"created_at">[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState(cvs);
  const [selection, setSelection] = useState(cvs[0]?.id ?? "new");
  const [name, setName] = useState("My resume");
  const [cv, setCv] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const ready = description.trim().length > 0 && (selection !== "new" || (cv.trim() && name.trim()));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setError("");
    try {
      let cvId = selection;
      if (cvId === "new") {
        setBusy("Saving your resume…");
        const result = await post<Cv>("/api/cvs", { name, content: cv });
        cvId = result.id;
        setSaved(previous => [result, ...previous]);
        setSelection(cvId);
      }
      setBusy("Reading the job…");
      const job = await post<Job>("/api/jobs", { cvId, description });
      setBusy("Scoring your resume…");
      // The job is already saved, so if scoring fails the match page offers to run it again.
      await post(`/api/jobs/${job.id}/ats`).catch(() => null);
      router.push(`/jobs/${job.id}/match`);
      router.refresh();
    } catch (error) { setError(message(error)); setBusy(""); }
  }
  return <form onSubmit={submit}>
    <div className="input-grid">
      <section className="panel input-panel">
        <label className="panel-label" htmlFor="description">Job description</label>
        <textarea id="description" className="tall" value={description} onChange={e => setDescription(e.target.value)} placeholder="Paste the full posting, including requirements" required maxLength={40000} disabled={!!busy}/>
        <span className="field-foot">{description.length.toLocaleString("en")} / 40,000</span>
      </section>
      <section className="panel input-panel">
        <div className="section-line tight"><label className="panel-label" htmlFor={selection === "new" ? "cv" : "cv-select"}>Your resume</label>
          <FileButton disabled={!!busy} onError={setError} onText={(text, file) => { setSelection("new"); setCv(text); setName(file || "My resume"); }}/></div>
        {saved.length > 0 && <><label className="sr-only" htmlFor="cv-select">Resume to use</label><select id="cv-select" value={selection} onChange={e => setSelection(e.target.value)} disabled={!!busy}>
          <option value="new">Paste or upload a new resume</option>
          {saved.map(item => <option key={item.id} value={item.id}>{item.name} ({new Date(item.created_at).toISOString().slice(0,10)})</option>)}
        </select></>}
        {selection === "new" ? <>
          <textarea id="cv" className="cv-area" placeholder="Paste your resume as plain text, or upload a file" value={cv} onChange={e => setCv(e.target.value)} required maxLength={40000} disabled={!!busy}/>
          <label htmlFor="cv-name">Name this version</label><input id="cv-name" value={name} onChange={e => setName(e.target.value)} maxLength={120} required disabled={!!busy}/>
        </> : <p className="muted saved-cv">This saved resume will be scored against the job.</p>}
      </section>
    </div>
    <ErrorNotice error={error}/>
    <div className="form-bottom"><p className="muted small">Your text is saved in your private workspace on this browser and sent to Google Gemini for analysis.</p>
      <button className="button primary large" type="submit" disabled={!ready || !!busy}>{busy ? <><span className="spinner"/>{busy}</> : "Check my match"}</button>
    </div>
  </form>;
}
