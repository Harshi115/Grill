"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { message as errorText, post, upload } from "@/lib/client";
import type { ChatContext, ChatMessage } from "@/lib/types";
import CardView from "./cards";
import { icons } from "./icons";
import { useRecorder } from "./use-recorder";

const starters = ["Check my resume against a job", "Build a resume with me", "How do I answer “Tell me about yourself”?", "Run a mock interview"];
type Outgoing = { message: string; file: { name: string; text: string } | null; voice: boolean };

const inline = (s: string): ReactNode[] => s.split(/\*\*(.+?)\*\*/g).map((part, i) => i % 2 ? <b key={i}>{part}</b> : part);
/** Shows paragraphs, bullets and bold text. Everything else stays plain text. */
function Reply({ text }: { text: string }) {
  return <>{text.split("\n").filter(l => l.trim()).map((line, i) => {
    const item = line.trim().match(/^(?:[-*•]|(\d+)[.)])\s+(.*)$/);
    return item ? <p key={i} className="list-line"><span>{item[1] ? `${item[1]}.` : "•"}</span><span>{inline(item[2])}</span></p> : <p key={i}>{inline(line)}</p>;
  })}</>;
}
function Sent({ content, file, voice }: { content: string; file?: string; voice?: boolean }) {
  const long = content.length > 600;
  return <div className="bubble">
    {file && <p className="attached">{icons.file}{file}</p>}
    {voice && <p className="attached">{icons.mic}Voice message</p>}
    {content && (long ? <details><summary>{content.slice(0, 160).trim()}…</summary><p className="pre-wrap">{content}</p></details> : <p className="pre-wrap">{content}</p>)}
  </div>;
}

export default function Chat({ history, initialContext }: { history: ChatMessage[]; initialContext: ChatContext }) {
  const [items, setItems] = useState(history);
  const [context, setContext] = useState(initialContext);
  const [text, setText] = useState("");
  const [file, setFile] = useState<Outgoing["file"]>(null);
  const [pending, setPending] = useState<Outgoing | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [aloud, setAloud] = useState(false);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const busy = !!pending || !!status;
  const recorder = useRecorder(sendVoice, setError);

  useEffect(() => { end.current?.scrollIntoView(); try { setAloud(localStorage.getItem("grill-aloud") === "1"); } catch { /* Stays off. */ } return () => window.speechSynthesis?.cancel(); }, []);
  useEffect(() => { if (pending) end.current?.scrollIntoView({ behavior: "smooth" }); }, [pending]);
  // Show the start of a new answer rather than its end.
  useEffect(() => { if (items.length > history.length) latest.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [items, history.length]);
  useEffect(() => { const b = box.current; if (b) { b.style.height = "auto"; b.style.height = `${Math.min(b.scrollHeight, 220)}px`; } }, [text]);

  function speak(id: number, words: string) {
    const synth = window.speechSynthesis;
    if (!synth) { setError("This browser can’t read text aloud."); return; }
    synth.cancel();
    if (speaking === id) { setSpeaking(null); return; }
    const u = new SpeechSynthesisUtterance(words.replace(/\*\*/g, ""));
    if (/[\u0900-\u097F]/.test(words)) u.lang = "hi-IN";
    u.onend = u.onerror = () => setSpeaking(s => s === id ? null : s);
    setSpeaking(id); synth.speak(u);
  }
  async function send(out: Outgoing) {
    if (pending || (!out.message.trim() && !out.file)) return;
    window.speechSynthesis?.cancel(); setSpeaking(null);
    setPending(out); setText(""); setFile(null); setError("");
    try {
      const r = await post<{ messages: ChatMessage[]; context: ChatContext }>("/api/chat", out);
      setItems(prev => [...prev, ...r.messages]); setContext(r.context);
      const replies = r.messages.filter(m => m.role === "coach");
      if (aloud && replies.length) speak(replies.at(-1)!.id, replies.map(m => m.content).join("\n"));
    } catch (e) { setError(errorText(e)); setText(out.message); setFile(out.file); }
    finally { setPending(null); box.current?.focus(); }
  }
  async function attach(chosen: File | undefined) {
    if (!chosen) return;
    setStatus("Reading your file…"); setError("");
    try { const { text: content } = await upload<{ text: string }>("/api/files", chosen); setFile({ name: chosen.name.slice(0, 200), text: content }); }
    catch (e) { setError(errorText(e)); }
    finally { setStatus(""); if (picker.current) picker.current.value = ""; box.current?.focus(); }
  }
  async function sendVoice(recording: File) {
    setStatus("Listening to your message…");
    try { const r = await upload<{ text: string }>("/api/transcribe", recording); setStatus(""); await send({ message: [text.trim(), r.text].filter(Boolean).join("\n"), file, voice: true }); }
    catch (e) { setError(errorText(e)); }
    finally { setStatus(""); }
  }
  async function startOver() {
    if (!window.confirm("Start a new chat? This deletes the messages here. Your resume is kept.")) return;
    try { const r = await post<{ context: ChatContext }>("/api/chat/new"); setItems([]); setContext(r.context); setError(""); window.speechSynthesis?.cancel(); } catch (e) { setError(errorText(e)); }
  }
  async function deleteAll() {
    if (!window.confirm("Permanently delete your resumes, jobs, answers and messages? This can’t be undone.")) return;
    try { await post("/api/workspace/delete", { confirm: "DELETE" }); setItems([]); setContext({ resume: null, job: null }); } catch (e) { setError(errorText(e)); }
  }
  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("grill-theme", next); } catch { /* The theme still changes for this visit. */ }
  }
  function toggleAloud() {
    if (aloud) { window.speechSynthesis?.cancel(); setSpeaking(null); }
    setAloud(!aloud); try { localStorage.setItem("grill-aloud", aloud ? "0" : "1"); } catch { /* Applies to this visit only. */ }
  }
  const lastUser = items.findLastIndex(m => m.role === "user");
  const suggestions = busy || recorder.recording ? [] : items.length ? items.at(-1)?.follow_ups ?? [] : starters;
  const clock = `${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, "0")}`;

  return <div className="app">
    <header className="top"><span className="brand">grill.</span><div className="top-actions">
      {items.length > 0 && <button type="button" className="text-button" disabled={busy} onClick={startOver}>New chat</button>}
      <button type="button" className="icon-button" aria-pressed={aloud} title="Read replies aloud" aria-label="Read replies aloud" onClick={toggleAloud}>{icons.speaker}</button>
      <button type="button" className="icon-button" title="Switch white or black theme" aria-label="Switch white or black theme" onClick={toggleTheme}>{icons.theme}</button>
    </div></header>
    <main className={items.length || pending ? "log" : "log empty"}>
      {!items.length && !pending && <div className="hello"><h1>Let’s get you the interview.</h1><p>Attach your resume and paste a job description. I’ll score the match, find missing keywords, rewrite your resume and practice the interview with you, all in this chat.</p></div>}
      <div aria-live="polite" className="messages">{items.map((m, i) => m.role === "user"
        ? <div key={m.id} className="from-user" ref={i === lastUser ? latest : undefined}><Sent content={m.content} {...(m.card?.type === "sent" ? { file: m.card.file, voice: m.card.voice } : {})}/></div>
        : <div key={m.id} className="from-coach">
          {m.card?.type === "question" && <p className="muted small">Question {m.card.number} of {m.card.total}. Tests: {m.card.requirement}</p>}
          <div className={m.card?.type === "question" ? "words question" : "words"}><Reply text={m.content}/></div>
          {m.card && <CardView card={m.card}/>}
          <button type="button" className="listen" onClick={() => speak(m.id, m.content)}>{speaking === m.id ? icons.stop : icons.speaker}{speaking === m.id ? "Stop" : "Listen"}</button>
        </div>)}
        {pending && <><div className="from-user"><Sent content={pending.message} file={pending.file?.name} voice={pending.voice}/></div><Working/></>}
      </div>
      <div ref={end}/>
    </main>
    <footer className="composer">
      {suggestions.length > 0 && <div className="suggestions">{suggestions.map(s => <button type="button" key={s} onClick={() => send({ message: s, file: null, voice: false })}>{s}</button>)}</div>}
      {error && <p className="notice" role="alert">{error}</p>}
      <form className="box" onSubmit={e => { e.preventDefault(); if (!busy) send({ message: text, file, voice: false }); }}>
        {file && <p className="attached">{icons.file}<span>{file.name}</span><button type="button" className="icon-button" aria-label="Remove file" onClick={() => setFile(null)}>{icons.close}</button></p>}
        {recorder.recording ? <div className="recording"><button type="button" className="icon-button" aria-label="Cancel recording" onClick={recorder.cancel}>{icons.close}</button><p role="status"><span className="dot"/>Recording {clock}</p><button type="button" className="icon-button filled" aria-label="Send voice message" onClick={recorder.send}>{icons.send}</button></div>
          : <div className="row">
            <input ref={picker} type="file" hidden accept=".pdf,.docx,.txt,.md" onChange={e => attach(e.target.files?.[0])}/>
            <button type="button" className="icon-button" disabled={busy} title="Attach a resume or job (PDF, DOCX, TXT)" aria-label="Attach a resume or job" onClick={() => picker.current?.click()}>{icons.attach}</button>
            <label className="sr-only" htmlFor="message">Message</label>
            <textarea id="message" ref={box} rows={1} maxLength={40000} value={text} placeholder={status || (file ? "Add a message, or just send" : "Ask, or paste a job")} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) send({ message: text, file, voice: false }); } }}/>
            {text.trim() || file ? <button className="icon-button filled" disabled={busy} aria-label="Send">{icons.send}</button>
              : <button type="button" className="icon-button" disabled={busy} title="Record a voice message" aria-label="Record a voice message" onClick={recorder.start}>{status ? <span className="spinner"/> : icons.mic}</button>}
          </div>}
      </form>
      <p className="foot muted">{context.resume ? <span>Resume: <b>{context.resume}</b></span> : null}{context.job ? <span>Job: <b>{context.job}</b></span> : null}
        <span>AI can be wrong, so check important details. Messages and recordings are sent to Google Gemini.</span>{(items.length > 0 || context.resume) && <button type="button" className="text-button" disabled={busy} onClick={deleteAll}>Delete my data</button>}</p>
    </footer>
  </div>;
}
function Working() {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 6000); return () => clearTimeout(t); }, []);
  return <p className="working muted" role="status"><span className="spinner"/>{slow ? "Still working. Scoring and rewriting can take half a minute." : "Thinking…"}</p>;
}
