"use client";
import { useState } from "react";
import type { AtsResult, Card, DraftSegment, ResumeNotes } from "@/lib/types";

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
  const missing = by("missing"), variants = by("variant"), exact = by("exact");
  const failed = report.checks.filter(c => !c.ok);
  return <div className="card">
    <div className="score-top"><div className={`ring ${tone(report.score)}`}><strong>{report.score}</strong><span>of 100</span></div>
      <dl className="bars">{([["Keywords", report.parts.keywords], ["Requirements", report.parts.requirements], ["Structure", report.parts.structure]] as const).map(([name, value]) =>
        <div key={name}><dt>{name}</dt><dd><div className="track"><div className={tone(value)} style={{ width: `${value}%` }}/></div><b>{value}%</b></dd></div>)}</dl></div>
    {missing.length > 0 && <section><h3>Missing keywords</h3><ul className="chips">{missing.map(k => <li key={k.term} className={k.priority === "must-have" ? "chip low" : "chip"}>{k.term}{k.priority === "must-have" && <small>required</small>}</li>)}</ul><p className="muted small">Add one only if you really have that skill.</p></section>}
    {variants.length > 0 && <section><h3>Use the job’s wording</h3><ul className="plain">{variants.map(k => <li key={k.term}>You wrote “{k.found}”. The job says <b>{k.term}</b>.</li>)}</ul></section>}
    {report.fixes.length > 0 && <section><h3>Fix these first</h3><ol className="plain">{report.fixes.map((f, i) => <li key={i}>{f}</li>)}</ol></section>}
    {failed.length > 0 && <section><h3>Resume structure</h3><ul className="plain">{failed.map(c => <li key={c.label}>{c.tip}</li>)}</ul></section>}
    {exact.length > 0 && <details><summary>{exact.length} keyword{exact.length === 1 ? "" : "s"} found</summary><ul className="chips">{exact.map(k => <li key={k.term} className="chip good">{k.term}</li>)}</ul></details>}
    <details><summary>Evidence for each requirement</summary><ul className="matches">{report.requirements.map((r, i) => <li key={i}><span className={`chip ${r.status === "matched" ? "good" : r.status === "partial" ? "mid" : "low"}`}>{r.status}</span>
      <div><b>{r.requirement}</b>{r.evidence.map((e, j) => <blockquote key={j}>{e}</blockquote>)}{r.status !== "matched" && r.advice && <p className="muted">{r.advice}</p>}</div></li>)}</ul></details>
    <p className="muted small">Employers use different systems with no shared score, so treat this as a guide.</p>
  </div>;
}

/** One-column resume preview. The same markup is printed to PDF. */
function ResumeSheet({ content }: { content: string }) {
  const lines = content.split("\n");
  const first = lines.findIndex(l => l.trim());
  let inHeader = true;
  return <article className="sheet" aria-label="Resume">{lines.map((raw, i) => {
    const line = raw.trim();
    if (!line) return null;
    if (i === first) return <h1 key={i}>{line}</h1>;
    if (line.length <= 60 && /\p{Lu}/u.test(line) && line === line.toUpperCase() && !/[\d@]/.test(line)) { inHeader = false; return <h2 key={i}>{line}</h2>; }
    if (/^[-•*]\s/.test(line)) return <p className="sheet-bullet" key={i}>{line.replace(/^[-•*]\s+/, "")}</p>;
    const entry = !inHeader && /^[-•*]\s/.test(lines[i + 1]?.trim() ?? "");
    return <p key={i} className={inHeader ? "sheet-contact" : entry ? "sheet-entry" : undefined}>{line}</p>;
  })}</article>;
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
function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: "resume.txt" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function ResumeCard({ content, notes, before, after }: { content: string; notes: ResumeNotes; before: number | null; after: number | null }) {
  return <div className="card">
    <div className="card-bar">{after !== null ? <p>Match score <b className={tone(after)}>{before !== null && before !== after ? `${before} → ${after}` : after}</b></p> : <span/>}
      <div className="button-row"><Copy text={content}/><button type="button" className="button secondary" onClick={() => download(content)}>Text file</button><button type="button" className="button primary" onClick={e => printSheet(e.currentTarget)}>Save as PDF</button></div></div>
    <ResumeSheet content={content}/>
    {notes.changes.length > 0 && <section><h3>What changed</h3><ul className="plain">{notes.changes.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
    {notes.omitted.length > 0 && <details open><summary>{notes.omitted.length} line{notes.omitted.length === 1 ? "" : "s"} left out</summary><ul className="plain">{notes.omitted.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
    {notes.reverted.length > 0 && <details><summary>{notes.reverted.length} rewrite{notes.reverted.length === 1 ? "" : "s"} rejected</summary><p className="muted small">These added something you didn’t say, so your own wording was kept.</p><ul className="plain">{notes.reverted.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
  </div>;
}
function DraftCard({ segments }: { segments: DraftSegment[] }) {
  const claims = segments.filter(s => s.kind === "claim");
  return <div className="card"><p className="draft">{segments.map((s, i) => <span key={i} className={s.kind === "gap" ? "gap" : undefined}>{s.text} </span>)}</p>
    <div className="button-row"><Copy text={segments.map(s => s.text).join(" ")}/></div>
    {claims.length > 0 && <details><summary>Where each claim comes from</summary><ul className="plain">{claims.map((s, i) => <li key={i}>{s.text}{s.evidence.map((e, j) => <blockquote key={j}>{e.quote}</blockquote>)}</li>)}</ul></details>}
  </div>;
}
export default function CardView({ card }: { card: Card }) {
  switch (card.type) {
    case "score": return <ScoreCard report={card.report}/>;
    case "resume": return <ResumeCard {...card}/>;
    case "draft": return <DraftCard segments={card.segments}/>;
    case "feedback": return <div className="card"><div className="score-top"><div className={`ring small-ring ${tone(card.score)}`}><strong>{card.score}</strong><span>of 100</span></div>
      <div className="stack">{card.strengths.length > 0 && <section><h3>What worked</h3><ul className="plain">{card.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></section>}
        {card.missing.length > 0 && <section><h3>What was missing</h3><ul className="plain">{card.missing.map((s, i) => <li key={i}>{s}</li>)}</ul></section>}</div></div>
      <details><summary>What a strong answer covers</summary><ul className="plain">{card.rubric.map((s, i) => <li key={i}>{s}</li>)}</ul></details></div>;
    default: return null;
  }
}
