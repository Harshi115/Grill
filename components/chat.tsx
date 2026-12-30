"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { message, post } from "@/lib/client";
import type { ChatMessage } from "@/lib/types";
import { ErrorNotice } from "./ui";

const inline = (s: string): ReactNode[] => s.split(/\*\*(.+?)\*\*/g).map((part, i) => i % 2 ? <b key={i}>{part}</b> : part);
/** Shows the coach's paragraphs, bullets and bold text. Everything else stays plain text. */
function Reply({ text }: { text: string }) {
  return <>{text.split("\n").filter(l => l.trim()).map((line, i) => {
    const item = line.trim().match(/^(?:[-*•]|(\d+)[.)])\s+(.*)$/);
    return item ? <p key={i} className="chat-item"><span>{item[1] ? `${item[1]}.` : "•"}</span><span>{inline(item[2])}</span></p> : <p key={i}>{inline(line)}</p>;
  })}</>;
}
export default function Chat({ history, jobId = null, starters }: { history: ChatMessage[]; jobId?: string | null; starters: string[] }) {
  const [items, setItems] = useState(history);
  const [text, setText] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (items.length || pending) end.current?.scrollIntoView({ block: "nearest" }); }, [items, pending]);
  async function send(question: string) {
    const value = question.trim();
    if (!value || pending) return;
    setPending(value); setText(""); setError("");
    try { const r = await post<{ messages: ChatMessage[] }>("/api/chat", { message: value, jobId }); setItems(prev => [...prev, ...r.messages]); }
    catch (error) { setError(message(error)); setText(value); }
    finally { setPending(""); }
  }
  async function clear() {
    if (!window.confirm("Delete this conversation?")) return;
    try { await post("/api/chat/clear", { jobId }); setItems([]); } catch (error) { setError(message(error)); }
  }
  const last = items.at(-1);
  const suggestions = pending ? [] : items.length ? last?.follow_ups ?? [] : starters;
  return <section className="chat">
    <div className="chat-log" aria-live="polite">
      {!items.length && !pending && <p className="chat-empty">What would you like help with?</p>}
      {items.map(m => <div key={m.id} className={`bubble ${m.role}`}><span className="sr-only">{m.role === "user" ? "You" : "Coach"}: </span>{m.role === "user" ? <p className="pre-wrap">{m.content}</p> : <Reply text={m.content}/>}</div>)}
      {pending && <><div className="bubble user"><p className="pre-wrap">{pending}</p></div><div className="bubble coach muted"><span className="spinner"/> Thinking…</div></>}
      <div ref={end}/>
    </div>
    <div className="chat-foot">
      {suggestions.length > 0 && <div className="suggestions">{suggestions.map(s => <button type="button" key={s} onClick={() => send(s)}>{s}</button>)}</div>}
      <ErrorNotice error={error}/>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); send(text); }}><label className="sr-only" htmlFor="chat-input">Your question</label>
        <textarea id="chat-input" rows={2} maxLength={4000} value={text} placeholder="Ask about your resume, this job or an interview" onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}/>
        <button className="button primary" disabled={!text.trim() || !!pending}>Send</button></form>
      <div className="section-line tight"><p className="muted small">AI can be wrong. Check anything important before you rely on it.</p>{items.length > 0 && <button type="button" className="text-button" onClick={clear}>Clear chat</button>}</div>
    </div>
  </section>;
}
