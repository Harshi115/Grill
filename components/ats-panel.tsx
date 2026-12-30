"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { post, message } from "@/lib/client";
import type { AtsReport } from "@/lib/types";
import { Empty, ErrorNotice } from "./ui";

const tone = (n: number) => n >= 75 ? "good" : n >= 50 ? "mid" : "low";
const verdict = (n: number) => n >= 75 ? "Strong match" : n >= 50 ? "Partial match" : "Weak match";

export default function AtsPanel({ jobId, reports, cvId }: { jobId: string; reports: AtsReport[]; cvId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true); setError("");
    try { await post(`/api/jobs/${jobId}/ats`); router.refresh(); }
    catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  const latest = reports[0];
  const button = <button type="button" className={latest ? "button secondary" : "button primary"} onClick={run} disabled={busy}>{busy ? <><span className="spinner"/> Scoring…</> : latest ? "Score again" : "Score my resume"}</button>;
  if (!latest) return <><Empty title="No score yet" description="Compare your resume with this job to see your match score and missing keywords." action={button}/><ErrorNotice error={error}/></>;
  const { report } = latest;
  const previous = reports.find(r => r.cv_id !== latest.cv_id);
  const missing = report.keywords.filter(k => k.status === "missing");
  const variants = report.keywords.filter(k => k.status === "variant");
  const exact = report.keywords.filter(k => k.status === "exact");
  return <div className="stack">
    {latest.cv_id !== cvId && <p className="notice warning-notice">This score is for an earlier version of your resume. Score again to update it.</p>}
    <section className="panel score-panel">
      <div className={`big-score ${tone(report.score)}`}><strong>{report.score}</strong><span>out of 100</span></div>
      <div className="score-detail"><h2>{verdict(report.score)}</h2><p className="muted small">{latest.cv_name}{previous && `. Previous version scored ${previous.score}`}</p>
        <dl className="bars">{([["Keywords", report.parts.keywords, "50%"], ["Requirements", report.parts.requirements, "35%"], ["Resume structure", report.parts.structure, "15%"]] as const).map(([name, value, share]) =>
          <div key={name}><dt>{name} <span className="muted">({share} of score)</span></dt><dd><div className="progress-track"><div className={tone(value)} style={{ width: `${value}%` }}/></div><b>{value}%</b></dd></div>)}</dl>
      </div>
      <div className="score-actions"><Link className="button primary" href={`/jobs/${jobId}/resume`}>Improve my resume</Link>{button}</div>
    </section>
    <ErrorNotice error={error}/>
    <p className="muted small">Employers use different systems, and none of them share a common score. Use this as a guide to what to fix, not a prediction.</p>
    <div className="two-col">
      <section className="panel pad"><h2>Keywords</h2>
        {missing.length > 0 && <><h3>Missing from your resume</h3><ul className="chips">{missing.map(k => <li key={k.term} className={k.priority === "must-have" ? "chip low" : "chip"}>{k.term}{k.priority === "must-have" && <small>required</small>}</li>)}</ul><p className="muted small">Add a keyword only if you really have that skill, ideally inside a bullet that shows how you used it.</p></>}
        {variants.length > 0 && <><h3>Worded differently</h3><ul className="plain">{variants.map(k => <li key={k.term}>You wrote “{k.found}”. The job says <b>{k.term}</b>.</li>)}</ul></>}
        <h3>Found</h3>{exact.length ? <ul className="chips">{exact.map(k => <li key={k.term} className="chip good">{k.term}</li>)}</ul> : <p className="muted">No exact keyword matches yet.</p>}
      </section>
      <div className="stack">
        {report.fixes.length > 0 && <section className="panel pad"><h2>Fix these first</h2><ol className="plain">{report.fixes.map((f, i) => <li key={i}>{f}</li>)}</ol></section>}
        <section className="panel pad"><h2>Resume structure</h2><ul className="checks">{report.checks.map(c => <li key={c.label} className={c.ok ? "ok" : "bad"}><span aria-hidden="true">{c.ok ? "✓" : "✕"}</span><div>{c.label}<span className="sr-only">{c.ok ? ": passed" : ": needs work"}</span>{!c.ok && <p className="muted small">{c.tip}</p>}</div></li>)}</ul></section>
      </div>
    </div>
    <section className="panel pad"><h2>Requirement by requirement</h2><ul className="matches">{report.requirements.map((r, i) => <li key={i}>
      <span className={`chip ${r.status === "matched" ? "good" : r.status === "partial" ? "mid" : "low"}`}>{r.status}</span>
      <div><h3>{r.requirement}</h3>{r.evidence.map((e, j) => <blockquote key={j}>{e}</blockquote>)}{r.status !== "matched" && r.advice && <p>{r.advice}</p>}</div>
    </li>)}</ul></section>
  </div>;
}
