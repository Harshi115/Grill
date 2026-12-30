"use client";
import { useState, type FormEvent } from "react";
import { DateText, ErrorNotice } from "./ui";
import { post, message } from "@/lib/client";
import type { Draft, VoiceSample } from "@/lib/types";
export default function DraftStudio({ jobId, cvName, drafts, samples }: { jobId: string; cvName: string; drafts: Draft[]; samples: VoiceSample[] }) {
  const [history,setHistory] = useState(drafts);
  const [savedSamples,setSavedSamples] = useState(samples);
  const [selected,setSelected] = useState<string|null>(drafts[0]?.id ?? null);
  const [question,setQuestion] = useState("");
  const [sample,setSample] = useState("");
  const [busy,setBusy] = useState<"draft"|"sample"|null>(null);
  const [error,setError] = useState("");
  const [copyStatus,setCopyStatus] = useState("");
  const current = history.find(d=>d.id===selected);
  async function save(e:FormEvent) {
    e.preventDefault(); if(!sample.trim()||busy) return;
    setBusy("sample");setError("");
    try {
      const result = await post<VoiceSample>("/api/voice-samples",{content:sample});
      setSavedSamples(prev=>[result,...prev].slice(0,10));setSample("");
    } catch(error){setError(message(error));} finally{setBusy(null);}
  }
  async function draft(e:FormEvent) {
    e.preventDefault(); if(!question.trim()||busy) return;
    setBusy("draft");setError("");setCopyStatus("");
    try {
      const result = await post<Draft>(`/api/jobs/${jobId}/draft`,{question});
      setHistory(prev=>[result,...prev]);setSelected(result.id);
    } catch(error){setError(message(error));} finally{setBusy(null);}
  }
  async function copy() {
    if(!current)return;
    try{await navigator.clipboard.writeText(current.answer);setCopyStatus("Copied!");}
    catch{setCopyStatus("Clipboard unavailable. Select the answer and copy it manually.");}
  }
  return <div className="draft-layout">
    <div className="draft-left">
      <section className="panel draft-input"><div className="section-heading"><div><h2>Application question</h2><p>Uses {cvName}</p></div></div>
        <form onSubmit={draft}><label className="sr-only" htmlFor="application-question">Application question</label>
          <textarea id="application-question" rows={5} value={question} onChange={e=>setQuestion(e.target.value)} required maxLength={4000} disabled={!!busy} placeholder="Paste a question from the application form…"/>
          <div className="form-bottom compact"><span className="small muted">{question.length.toLocaleString()} / 4,000</span><button className="button primary" disabled={!question.trim()||!!busy}>{busy==="draft" ? <><span className="spinner"/> Drafting…</> : "Write a draft"}</button></div>
        </form>
      </section>
      <section className="panel draft-input voice-panel"><div className="section-heading"><div><h2>Your voice</h2><p>Optional. Used for all your jobs.</p></div></div>
        <form onSubmit={save}><label htmlFor="voice">A sample of your own writing</label><textarea id="voice" rows={4} value={sample} onChange={e=>setSample(e.target.value)} maxLength={4000} disabled={!!busy} required placeholder="Paste an answer, email or message you actually wrote…"/>
          <button className="button secondary full" type="submit" disabled={!sample.trim()||!!busy}>{busy==="sample" ? "Saving…" : "Save sample"}</button>
        </form>
        <p className="small muted">The 10 most recent samples guide tone only, never the factual content.</p>
        {savedSamples.length > 0 && <details className="quote-details"><summary>{savedSamples.length} active sample{savedSamples.length===1?"":"s"}</summary><div className="sample-list">{savedSamples.map(s=><div key={s.id} className="sample"><p className="pre-wrap">{s.content}</p><span className="muted small"><DateText date={s.created_at}/></span></div>)}</div></details>}
      </section>
      <ErrorNotice error={error}/>
      {history.length>0 && <section className="panel history"><h2>Draft history</h2>{history.map(d=><button key={d.id} type="button" disabled={!!busy} className={selected===d.id ? "history-item selected" : "history-item"} onClick={()=>{setSelected(d.id);setCopyStatus("");}}><span>{d.question}</span><small><DateText date={d.created_at}/></small></button>)}</section>}
    </div>
    <section className="panel draft-output">
      <div className="section-line"><h2>Your draft</h2>{current && <button className="button secondary" type="button" onClick={copy}>Copy answer</button>}</div>
      {current ? <><p className="draft-question">{current.question}</p><div className="draft-text">{current.segments.map((s,i)=><span key={i} className={s.kind==="gap"?"gap-marker":undefined}>{s.text} </span>)}</div>
        <p role="status" className="small positive">{copyStatus}</p>
        {current.segments.some(s=>s.kind==="gap") && <div className="notice warning-notice">Fill every highlighted <strong>[needs your input: …]</strong> field before submitting.</div>}
        <div className="evidence-header"><h3>CV evidence</h3><span className="muted small">Check each claim against your CV.</span></div>
        {current.segments.filter(s=>s.kind==="claim").length===0 && <p className="muted">This draft contains no factual CV claims.</p>}
        {current.segments.map((s,i)=>s.kind==="claim" && <details className="evidence-item" key={i}><summary>{s.text}</summary>{s.evidence.map((e,j)=><blockquote key={j}><strong>CV line {e.line}</strong><p>{e.quote}</p></blockquote>)}</details>)}
        <p className="small muted review-note">Quotes are checked against the source lines. Always review the draft for accurate meaning before using it.</p>
      </> : <div className="blank-draft"><h3>No draft yet</h3><p>Generate an application answer to see the draft and its CV evidence here.</p></div>}
    </section>
  </div>;
}
