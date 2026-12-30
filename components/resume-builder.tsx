"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { message, post } from "@/lib/client";
import type { Cv, ResumeNotes } from "@/lib/types";
import FileButton from "./file-button";
import ResumeEditor from "./resume-editor";
import { Notes } from "./resume-optimizer";
import { ErrorNotice } from "./ui";

type Entry = { title: string; place: string; dates: string; details: string };
const blank = (): Entry => ({ title: "", place: "", dates: "", details: "" });
const groups = [
  { key: "experience", name: "Experience", add: "Add a job", labels: ["Job title", "Company", "Dates", "What you did, one point per line"] },
  { key: "projects", name: "Projects", add: "Add a project", labels: ["Project name", "Tools or context", "Dates", "What you built and the result, one point per line"] },
  { key: "education", name: "Education", add: "Add education", labels: ["Degree or course", "School", "Dates", "Grades, awards or coursework (optional)"] }
] as const;
type Form = { name: string; contact: string; summary: string; skills: string; other: string; experience: Entry[]; projects: Entry[]; education: Entry[] };
const empty: Form = { name: "", contact: "", summary: "", skills: "", other: "", experience: [blank()], projects: [blank()], education: [blank()] };

function toText(f: Form) {
  const section = (heading: string, body: string) => body.trim() ? `${heading}\n${body.trim()}` : "";
  const entries = (list: Entry[]) => list.filter(e => e.title.trim() || e.details.trim()).map(e =>
    [[e.title, e.place, e.dates].map(s => s.trim()).filter(Boolean).join(" | "), ...e.details.split("\n").map(s => s.replace(/^[\s•*-]+/, "").trim()).filter(Boolean).map(s => `- ${s}`)].filter(Boolean).join("\n")).join("\n");
  return [[f.name, f.contact].map(s => s.trim()).filter(Boolean).join("\n"), section("SUMMARY", f.summary), section("SKILLS", f.skills),
    section("EXPERIENCE", entries(f.experience)), section("PROJECTS", entries(f.projects)), section("EDUCATION", entries(f.education)), section("CERTIFICATIONS", f.other)].filter(Boolean).join("\n\n");
}
export default function ResumeBuilder({ cvs }: { cvs: Cv[] }) {
  const router = useRouter();
  const [form, setForm] = useState(empty);
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState("My resume");
  const [notes, setNotes] = useState<ResumeNotes | null>(null);
  const [busy, setBusy] = useState<"" | "improve" | "save">("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const open = (content: string, title: string) => { setText(content); setName(title); setNotes(null); setSaved(""); setError(""); };
  const set = (key: "name" | "contact" | "summary" | "skills" | "other") => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) });
  const change = (group: "experience" | "projects" | "education", i: number, patch: Partial<Entry>) => setForm({ ...form, [group]: form[group].map((e, j) => i === j ? { ...e, ...patch } : e) });
  async function improve() {
    setBusy("improve"); setError(""); setSaved("");
    try { const r = await post<{ content: string; notes: ResumeNotes }>("/api/resume/improve", { content: text }); setText(r.content); setNotes(r.notes); }
    catch (error) { setError(message(error)); } finally { setBusy(""); }
  }
  async function save() {
    setBusy("save"); setError("");
    try { await post("/api/cvs", { name, content: text }); setSaved("Saved. You can now choose it when you check a job."); router.refresh(); }
    catch (error) { setError(message(error)); } finally { setBusy(""); }
  }
  if (text !== null) return <div className="stack">
    <div className="toolbar"><button type="button" className="text-button" onClick={() => { if (saved || window.confirm("Go back? Unsaved changes to this text will be lost.")) setText(null); }}>← Back</button>
      <div className="button-row"><label className="sr-only" htmlFor="version-name">Version name</label><input id="version-name" value={name} maxLength={120} onChange={e => setName(e.target.value)}/>
        <button type="button" className="button secondary" disabled={!!busy || !text.trim()} onClick={improve}>{busy === "improve" ? <><span className="spinner"/> Improving…</> : "Improve wording"}</button>
        <button type="button" className="button primary" disabled={!!busy || !text.trim() || !name.trim()} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</button></div></div>
    <ErrorNotice error={error}/>{saved && <p className="notice success" role="status">{saved}</p>}
    <ResumeEditor value={text} onChange={v => { setText(v); setSaved(""); }} disabled={!!busy}/>
    {notes && <Notes notes={notes}/>}
  </div>;
  return <div className="stack">
    <section className="panel pad"><div className="section-line tight"><h2>Start from a resume you have</h2><FileButton onError={setError} onText={(t, n) => open(t, n || "My resume")}/></div>
      {cvs.length > 0 ? <ul className="cv-list">{cvs.map(c => <li key={c.id}><button type="button" onClick={() => open(c.content, c.name)}><b>{c.name}</b><span className="muted small">{new Date(c.created_at).toISOString().slice(0, 10)}</span></button></li>)}</ul> : <p className="muted">Upload a file, or fill in the form below to build one from scratch.</p>}
      <ErrorNotice error={error}/></section>
    <form className="panel pad builder" onSubmit={e => { e.preventDefault(); open(toText(form), form.name.trim() ? `${form.name.trim()} resume`.slice(0, 120) : "My resume"); }}>
      <h2>Build one from scratch</h2>
      <div className="field-pair"><div><label htmlFor="b-name">Full name</label><input id="b-name" required maxLength={120} {...set("name")}/></div><div><label htmlFor="b-contact">Email, phone, city, links</label><input id="b-contact" maxLength={400} {...set("contact")}/></div></div>
      <div><label htmlFor="b-summary">About you, in a sentence or two</label><textarea id="b-summary" rows={2} maxLength={1500} {...set("summary")}/></div>
      <div><label htmlFor="b-skills">Skills, separated by commas</label><textarea id="b-skills" rows={2} maxLength={2000} {...set("skills")}/></div>
      {groups.map(g => <fieldset key={g.key}><legend>{g.name}</legend>
        {form[g.key].map((entry, i) => <div className="entry" key={i}>
          <div className="field-triple">{(["title", "place", "dates"] as const).map((field, f) => <div key={field}><label htmlFor={`${g.key}-${i}-${field}`}>{g.labels[f]}</label><input id={`${g.key}-${i}-${field}`} maxLength={200} value={entry[field]} onChange={e => change(g.key, i, { [field]: e.target.value })}/></div>)}</div>
          <label htmlFor={`${g.key}-${i}-details`}>{g.labels[3]}</label><textarea id={`${g.key}-${i}-details`} rows={3} maxLength={4000} value={entry.details} onChange={e => change(g.key, i, { details: e.target.value })}/>
          {form[g.key].length > 1 && <button type="button" className="text-button" onClick={() => setForm({ ...form, [g.key]: form[g.key].filter((_, j) => j !== i) })}>Remove</button>}
        </div>)}
        {form[g.key].length < 15 && <button type="button" className="button secondary" onClick={() => setForm({ ...form, [g.key]: [...form[g.key], blank()] })}>{g.add}</button>}
      </fieldset>)}
      <div><label htmlFor="b-other">Certifications and awards, one per line</label><textarea id="b-other" rows={2} maxLength={2000} {...set("other")}/></div>
      <div><button className="button primary large">Create resume</button></div>
    </form>
  </div>;
}
