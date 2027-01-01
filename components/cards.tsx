"use client";
import { useState } from "react";
import { message as errorText, post } from "@/lib/client";
import { cardToText, speechNotes } from "@/lib/card-text";
import { betterName } from "@/lib/skill-names";
import { parseResume, RESUME_STYLES, type ResumeStyle } from "@/lib/resume-lines";
import type { AtsResult, Card, ChatContext, ChatMessage, DraftSegment, JobListing, QuizQuestion, ResumeNotes, Speech } from "@/lib/types";

const tone = (n: number) => n >= 75 ? "good" : n >= 50 ? "mid" : "low";

function Copy({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy");
  return <button type="button" className="button secondary" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setLabel("Copied"); } catch { setLabel("Copy unavailable"); }
    setTimeout(() => setLabel("Copy"), 2000);
  }}>{label}</button>;
}

function ScoreCard({ report }: { report: AtsResult }) {
  const by = (status: string) => report.keywords.filter(k => k.status === status);
  const missing = by("missing"), variants = by("variant").filter(k => betterName(k.term, k.found)), exact = [...by("exact"), ...by("variant").filter(k => !variants.includes(k))], covered = [...by("covered"), ...by("similar")];
  const failed = report.checks.filter(c => !c.ok);
  return <div className="card">
    <div className="score-top"><div className={`ring ${tone(report.score)}`}><strong>{report.score}</strong><span>of 100</span></div>
      <dl className="bars">{([["Keywords", report.parts.keywords], ["Requirements", report.parts.requirements], ["Structure", report.parts.structure]] as const).map(([name, value]) =>
        <div key={name}><dt>{name}</dt><dd><div className="track"><div className={tone(value)} style={{ width: `${value}%` }}/></div><b>{value}%</b></dd></div>)}</dl></div>
    {missing.length > 0 && <section><h3>Missing keywords</h3><ul className="chips">{missing.map(k => <li key={k.term} className={k.priority === "must-have" ? "chip low" : "chip"}>{k.term}{k.priority === "must-have" && <small>required</small>}</li>)}</ul><p className="muted small">Add one only if you really have that skill.</p></section>}
    {variants.length > 0 && <section><h3>Use the standard name</h3><ul className="plain">{variants.map(k => <li key={k.term}>You wrote “{k.found}”. The standard name is <b>{betterName(k.term, k.found)}</b>.</li>)}</ul></section>}
    {covered.length > 0 && <section><h3>Covered by what you have</h3><ul className="plain">{covered.map(k => <li key={k.term}><b>{k.term}</b>: {k.status === "covered" ? `your ${k.found} experience shows this.` : `you have ${k.found}, which does the same job.`}</li>)}</ul></section>}
    {report.fixes.length > 0 && <section><h3>Fix these first</h3><ol className="plain">{report.fixes.map((f, i) => <li key={i}>{f}</li>)}</ol></section>}
    {failed.length > 0 && <section><h3>Resume structure</h3><ul className="plain">{failed.map(c => <li key={c.label}>{c.tip}</li>)}</ul></section>}
    {exact.length > 0 && <details><summary>{exact.length} keyword{exact.length === 1 ? "" : "s"} found</summary><ul className="chips">{exact.map(k => <li key={k.term} className="chip good">{k.term}</li>)}</ul></details>}
    <details><summary>Evidence for each requirement</summary><ul className="matches">{report.requirements.map((r, i) => <li key={i}><span className={`chip ${r.status === "matched" ? "good" : r.status === "partial" ? "mid" : "low"}`}>{r.status}</span>
      <div><b>{r.requirement}</b>{r.evidence.map((e, j) => <blockquote key={j}>{e}</blockquote>)}{r.status !== "matched" && r.advice && <p className="muted">{r.advice}</p>}</div></li>)}</ul></details>
    <p className="muted small">Employers use different systems with no shared score, so treat this as a guide.</p>
  </div>;
}

/** One-column resume preview. The same markup is printed to PDF. */
function ResumeSheet({ content, style }: { content: string; style: ResumeStyle }) {
  return <article className={`sheet ${style}`} aria-label="Resume">{parseResume(content).map(({ kind, text }, i) =>
    kind === "name" ? <h1 key={i}>{text}</h1> : kind === "heading" ? <h2 key={i}>{text}</h2> : <p key={i} className={kind === "text" ? undefined : `sheet-${kind}`}>{text}</p>)}</article>;
}
/** Prints only this resume, by copying it into a container that is visible only on paper. */
function printSheet(from: HTMLElement) {
  const sheet = from.closest(".card")?.querySelector(".sheet");
  if (!sheet) return;
  document.getElementById("print-root")?.remove();
  const root = document.createElement("div");
  root.id = "print-root"; root.append(sheet.cloneNode(true)); document.body.append(root);
  const title = document.title;
  document.title = `${sheet.querySelector("h1")?.textContent ?? "My"} resume`;
  window.print();
  document.title = title;
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const Notes = ({ title, items }: { title: string; items: string[] }) => items.length ? <section><h3>{title}</h3><ul className="plain">{items.map((s, i) => <li key={i}>{s}</li>)}</ul></section> : null;
const Spoken = ({ speech }: { speech: Speech | null }) => speech && <Notes title="How you spoke" items={speechNotes(speech)}/>;

type Saved = (r: { messages: ChatMessage[]; context: ChatContext }) => void;
async function downloadWord(body: { content: string; style: ResumeStyle; kind: "resume" | "letter" }) {
  const res = await fetch("/api/docx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("The Word file couldn’t be created. Please try again.");
  download(await res.blob(), `${body.kind}.docx`);
}
/** One all-day event for each follow-up, in the format every calendar app opens. */
function downloadCalendar(reminders: { title: string; date: string }[]) {
  const escape = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\s+/g, " ").slice(0, 200);
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
  download(new Blob([["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Grill//EN", ...reminders.flatMap((r, i) => [
    "BEGIN:VEVENT", `UID:${stamp}-${i}@grill`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${r.date.replaceAll("-", "")}`, `SUMMARY:${escape(r.title)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Follow up", "TRIGGER:PT9H", "END:VALARM", "END:VEVENT"]), "END:VCALENDAR", ""].join("\r\n")], { type: "text/calendar;charset=utf-8" }), "follow-ups.ics");
}
function QuizCard({ questions }: { questions: QuizQuestion[] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const done = Object.keys(picked).length, right = questions.filter((q, i) => picked[i] === q.answer).length;
  return <div className="card">
    {questions.map((q, i) => <section key={i} className="quiz"><h3>{i + 1}. {q.question}</h3>
      {q.options.map((o, j) => { const shown = i in picked, state = !shown ? "" : j === q.answer ? "good" : j === picked[i] ? "low" : "";
        return <button key={j} type="button" className={`option ${state}`} disabled={shown} onClick={() => setPicked(p => ({ ...p, [i]: j }))}>{o}{state && <small>{state === "good" ? "Correct" : "Your answer"}</small>}</button>; })}
      {i in picked && <p className="muted" role="status">{q.why}</p>}</section>)}
    {done === questions.length && <p role="status"><b className={tone(right / questions.length * 100)}>{right} of {questions.length} correct</b></p>}
  </div>;
}

function ResumeCard({ content, notes, before, after, onSaved }: { onSaved: Saved; content: string; notes: ResumeNotes; before: number | null; after: number | null }) {
  const [style, setStyle] = useState<ResumeStyle>("classic");
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const attempt = async (work: () => Promise<void>) => { setProblem(""); try { await work(); } catch (e) { setProblem(errorText(e)); } };
  const word = () => attempt(() => downloadWord({ content, style, kind: "resume" }));
  const save = async () => { setSaving(true); await attempt(async () => { onSaved(await post("/api/resume", { content: draft })); setDraft(null); }); setSaving(false); };
  if (draft !== null) return <div className="card">
    <label className="edit"><b>Edit your resume</b><span className="muted small">Section headings in capitals, and “- ” before each bullet.</span><textarea value={draft} maxLength={40000} rows={22} onChange={e => setDraft(e.target.value)}/></label>
    {problem && <p className="notice" role="alert">{problem}</p>}
    <div className="button-row"><button type="button" className="button primary" disabled={saving || !draft.trim()} onClick={save}>{saving ? "Saving…" : "Save changes"}</button><button type="button" className="button secondary" disabled={saving} onClick={() => { setDraft(null); setProblem(""); }}>Cancel</button></div>
  </div>;
  return <div className="card">
    <div className="card-bar">{after !== null ? <p>Match score <b className={tone(after)}>{before !== null && before !== after ? `${before} → ${after}` : after}</b></p> : <span/>}
      <div className="button-row"><button type="button" className="button secondary" onClick={() => setDraft(content)}>Edit</button><Copy text={content}/><button type="button" className="button secondary" onClick={word}>Word</button><button type="button" className="button primary" onClick={e => printSheet(e.currentTarget)}>Save as PDF</button></div></div>
    {problem && <p className="notice" role="alert">{problem}</p>}
    <div className="segmented" role="group" aria-label="Resume design">{RESUME_STYLES.map(s => <button key={s} type="button" aria-pressed={s === style} onClick={() => setStyle(s)}>{s}</button>)}</div>
    <ResumeSheet content={content} style={style}/>
    {notes.unchanged && <section><h3>No changes were made, and here is why</h3><p>{notes.unchanged}</p></section>}
    {!!notes.diff?.length && <section><h3>What changed</h3><ul className="plain">{notes.diff.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
    {notes.omitted.length > 0 && <details open><summary>{notes.omitted.length} line{notes.omitted.length === 1 ? "" : "s"} left out</summary><ul className="plain">{notes.omitted.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
    {notes.reverted.length > 0 && <details><summary>{notes.reverted.length} rewrite{notes.reverted.length === 1 ? "" : "s"} rejected</summary><p className="muted small">These added something you didn’t say, so your own wording was kept.</p><ul className="plain">{notes.reverted.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
  </div>;
}
function DraftCard({ segments }: { segments: DraftSegment[] }) {
  const claims = segments.filter(s => s.kind === "claim"), text = segments.map(s => s.text).join(" ");
  const [problem, setProblem] = useState("");
  return <div className="card"><p className="draft">{segments.map((s, i) => <span key={i} className={s.kind === "gap" ? "gap" : undefined}>{s.text} </span>)}</p>
    <div className="button-row"><Copy text={text}/><button type="button" className="button secondary" onClick={() => { setProblem(""); downloadWord({ content: text, style: "modern", kind: "letter" }).catch(e => setProblem(errorText(e))); }}>Word</button></div>
    {problem && <p className="notice" role="alert">{problem}</p>}
    {claims.length > 0 && <details><summary>Where each claim comes from</summary><ul className="plain">{claims.map((s, i) => <li key={i}>{s.text}{s.evidence.map((e, j) => <blockquote key={j}>{e.quote}</blockquote>)}</li>)}</ul></details>}
  </div>;
}
function JobsCard({ jobs, searches, onAsk }: { jobs: JobListing[]; searches: { site: string; url: string }[]; onAsk?: (message: string) => void }) {
  return <div className="card">
    {jobs.length > 0 && <ul className="jobs">{jobs.map(j => <li key={j.url}><div><a href={j.url} target="_blank" rel="noopener noreferrer">{j.title}</a>
      <p className="muted small">{[j.company, j.location, `posted ${new Date(j.posted).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`].filter(Boolean).join(" · ")}</p>
      {j.matches.length > 0 && <ul className="chips" aria-label="Your skills this job mentions">{j.matches.slice(0, 6).map(m => <li key={m} className="chip good">{m}</li>)}</ul>}</div>
      {onAsk && <button type="button" className="button secondary" onClick={() => onAsk(`Score my resume against this job: ${j.url}`)}>Score me</button>}</li>)}</ul>}
    <section><h3>Search more</h3><div className="button-row">{searches.map(s => <a key={s.site} className="button secondary" href={s.url} target="_blank" rel="noopener noreferrer">{s.site}</a>)}</div></section>
    {jobs.length > 0 && <p className="muted small">Green tags are skills from your resume that the posting mentions. Jobs from <a href="https://himalayas.app" target="_blank" rel="noopener noreferrer">Himalayas</a>.</p>}
  </div>;
}
export default function CardView({ card, onSaved, onAsk }: { card: Card; onSaved: Saved; onAsk?: (message: string) => void }) {
  switch (card.type) {
    case "score": return <ScoreCard report={card.report}/>;
    case "resume": return <ResumeCard {...card} onSaved={onSaved}/>;
    case "draft": return <DraftCard segments={card.segments}/>;
    case "feedback": return <div className="card"><div className="score-top"><div className={`ring small-ring ${tone(card.score)}`}><strong>{card.score}</strong><span>of 100</span></div>
      <div className="stack">{card.strengths.length > 0 && <section><h3>What worked</h3><ul className="plain">{card.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></section>}
        {card.missing.length > 0 && <section><h3>What was missing</h3><ul className="plain">{card.missing.map((s, i) => <li key={i}>{s}</li>)}</ul></section>}</div></div>
      <Spoken speech={card.speech}/>
      <details><summary>What a strong answer covers</summary><ul className="plain">{card.rubric.map((s, i) => <li key={i}>{s}</li>)}</ul></details></div>;
    case "interview_report": return <div className="card"><div className="score-top"><div className={`ring small-ring ${tone(card.average)}`}><strong>{card.average}</strong><span>average</span></div>
      <div className="stack"><p>{card.answered} of {card.total} questions answered.</p>{card.strongest && <section><h3>Your best answer</h3><p>{card.strongest}</p></section>}</div></div>
      {card.weakest.length > 0 && <section><h3>Work on these</h3><ol className="plain">{card.weakest.map((w, i) => <li key={i}><b>{w.question}</b> <span className={tone(w.score)}>{w.score}/100</span>{w.missing.length > 0 && <ul className="plain">{w.missing.map((x, j) => <li key={j}>{x}</li>)}</ul>}</li>)}</ol></section>}
      <Spoken speech={card.speech}/></div>;
    case "report": return <div className="card">{card.sections.map((s, i) => <Notes key={i} title={s.heading} items={s.items}/>)}<div className="button-row"><Copy text={cardToText(card)}/></div></div>;
    case "table": return <div className="card table-card"><table><thead><tr>{card.columns.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{card.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} data-label={card.columns[j]}>{v}</td>)}</tr>)}</tbody></table>{!!card.reminders?.length && <div className="button-row"><button type="button" className="button secondary" onClick={() => downloadCalendar(card.reminders!)}>Add follow-ups to my calendar</button></div>}</div>;
    case "jobs": return <JobsCard jobs={card.jobs} searches={card.searches} onAsk={onAsk}/>;
    case "quiz": return <QuizCard questions={card.questions}/>;
    case "stories": return <div className="card">{card.stories.map((s, i) => <details key={i} open={i === 0}><summary>{s.title}</summary><div className="stack">
      {([["Situation", s.situation], ["Task", s.task], ["Action", s.action], ["Result", s.result]] as const).map(([name, text]) => <section key={name}><h3>{name}</h3><p>{text}</p></section>)}
      <Notes title="Use it to answer" items={s.fits}/></div></details>)}<div className="button-row"><Copy text={cardToText(card)}/></div></div>;
    default: return null;
  }
}
