"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ErrorNotice, Tag } from "./ui";
import { message, post } from "@/lib/client";
import type { Answer, DrillQuestion } from "@/lib/types";

export default function Drill({ questions, jobId }: { questions: DrillQuestion[]; jobId: string }) {
  const [items,setItems] = useState(questions);
  const initial = Math.max(0, questions.findIndex(q => !q.latest_answer));
  const [index,setIndex] = useState(initial);
  const [answer,setAnswer] = useState(questions[initial]?.latest_answer?.response ?? "");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const current = items[index];
  const completed = items.filter(q => q.latest_answer).length;
  const prior = current.latest_answer;
  function go(next: number) {
    if(busy || next < 0 || next >= items.length) return;
    setIndex(next); setAnswer(items[next].latest_answer?.response ?? ""); setError("");
  }
  async function score(e: FormEvent) {
    e.preventDefault();
    if (!answer.trim() || busy) return;
    setBusy(true); setError("");
    try {
      const result = await post<Answer>(`/api/questions/${current.question_id}/answer`, {answer});
      setItems(prev => prev.map(q => q.question_id === current.question_id ? {...q, latest_answer: result} : q));
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <div className="drill-layout">
    <aside className="panel drill-sidebar"><div className="sidebar-top"><h2>Practice plan</h2><span className="small muted">{completed}/{items.length} done</span></div>
      <div className="progress-track"><div style={{width:`${completed/items.length*100}%`}}/></div>
      <div className="question-list">{items.map((q,i) => <button type="button" key={q.question_id} onClick={()=>go(i)} disabled={busy} className={i===index ? "question-nav selected" : "question-nav"} aria-current={i===index ? "step" : undefined}><span className={q.latest_answer ? "question-number complete" : "question-number"}>{q.latest_answer ? "✓" : i+1}</span><span>{q.skill_tag.replaceAll("-", " ")}<small>{q.latest_answer ? `${q.latest_answer.score}/100` : q.priority}</small></span></button>)}</div>
    </aside>
    <div className="drill-main"><section className="panel drill-card">
      <div className="section-line"><span className="muted small">Question {index+1} of {items.length}</span><Tag>{current.skill_tag}</Tag></div>
      <h2 className="interview-question">{current.question}</h2>
      <div className="criterion"><span className={current.priority === "must-have" ? "priority must" : "priority nice"}>{current.priority}</span><p>{current.requirement}</p></div>
      <form onSubmit={score}><label htmlFor="answer">Your answer</label>
        <textarea id="answer" value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="Answer as you would in a real interview…" maxLength={12000} required disabled={busy} rows={8}/>
        <div className="form-bottom compact"><span className="small muted">{answer.length.toLocaleString()} / 12,000</span><button className="button primary" disabled={busy||!answer.trim()}>{busy ? <><span className="spinner"/> Reviewing…</> : prior ? "Score this attempt" : "Score my answer"}</button></div><ErrorNotice error={error}/>
      </form>
    </section>
    {prior && <section className="panel feedback" aria-live="polite"><div className="feedback-head"><div><h2>{prior.score >= 85 ? "Excellent answer" : prior.score >= 70 ? "Good coverage" : "More practice needed"}</h2><p className="muted small">Score against the specific requirement, not a hiring prediction.</p></div><div className={prior.score >= 70 ? "score good" : "score low"}><strong>{prior.score}</strong><span>/100</span></div></div>
      <div className="feedback-grid"><div className="feedback-box strengths"><h3>What worked</h3>{prior.strengths.length ? <ul>{prior.strengths.map((v,i)=><li key={i}>{v}</li>)}</ul> : <p>No strengths identified yet.</p>}</div><div className="feedback-box missing"><h3>What was missing</h3>{prior.missing.length ? <ul>{prior.missing.map((v,i)=><li key={i}>{v}</li>)}</ul> : <p>No major gaps identified.</p>}</div></div>
      <h3 className="next-step">Next step</h3><p>{prior.feedback}</p>
      <details className="quote-details"><summary>Scoring rubric</summary><ul>{current.rubric.map((r,i)=><li key={i}>{r}</li>)}</ul></details>
      <details className="quote-details"><summary>Submitted answer</summary><p className="pre-wrap">{prior.response}</p></details>
    </section>}
    <div className="drill-controls"><button className="button secondary" disabled={busy||index===0} onClick={()=>go(index-1)}>Previous</button><Link href={`/jobs/${jobId}`} className="subtle-link">Overview</Link>{index === items.length-1 ? <Link className="button secondary" href="/gaps">View skill gaps</Link> : <button className="button primary" disabled={busy} onClick={()=>go(index+1)}>Next question</button>}</div>
    </div>
  </div>;
}
