"use client";
import { useEffect, useRef, useState } from "react";

const MAX_SECONDS = 115;

/** Converts any recording the browser made to 16 kHz mono WAV, which every speech model accepts. */
async function toWav(blob: Blob): Promise<File> {
  const context = new AudioContext();
  const decoded = await context.decodeAudioData(await blob.arrayBuffer()).finally(() => context.close());
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const source = offline.createBufferSource();
  source.buffer = decoded; source.connect(offline.destination); source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const write = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  write(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); write(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new File([view], "voice.wav", { type: "audio/wav" });
}

const SILENCE_MS = 2500, NO_SPEECH_MS = 15000;
/** Calls back once the person has spoken and then gone quiet, or has not spoken at all. */
function watchSilence(stream: MediaStream, done: (spoke: boolean) => void) {
  const context = new AudioContext(), analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const data = new Float32Array(analyser.fftSize), began = Date.now();
  let floor = 0.01, lastLoud = 0;
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(data);
    const level = Math.sqrt(data.reduce((n, v) => n + v * v, 0) / data.length);
    // The room’s own noise sets the bar, so a fan does not count as talking.
    floor = Math.min(0.03, level < floor ? level * 0.5 + floor * 0.5 : floor * 1.002);
    if (level > Math.max(0.012, floor * 3)) lastLoud = Date.now();
    if (lastLoud ? Date.now() - lastLoud > SILENCE_MS : Date.now() - began > NO_SPEECH_MS) { stop(); done(!!lastLoud); }
  }, 100);
  const stop = () => { clearInterval(timer); if (context.state !== "closed") context.close(); };
  return stop;
}

export function useRecorder(onDone: (file: File) => void, onError: (message: string) => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
  const starting = useRef(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const recording = seconds !== null;
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds(s => (s ?? 0) + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  const finish = (send: boolean) => { keep.current = send; if (recorder.current?.state === "recording") recorder.current.stop(); };
  useEffect(() => { if (seconds !== null && seconds >= MAX_SECONDS) finish(true); }, [seconds]);
  useEffect(() => () => finish(false), []);

  /** With `onSilence`, recording ends by itself. It gets false when nothing was said. */
  async function start(onSilence?: (spoke: boolean) => void) {
    if (starting.current || recorder.current) return;
    onError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { onError("Voice messages need a secure (https) page and an up-to-date browser."); return; }
    let stream: MediaStream;
    starting.current = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (error) {
      onError(error instanceof DOMException && error.name === "NotFoundError" ? "No microphone found." : "Grill can’t use your microphone. Allow it in your browser’s site settings, then try again.");
      return;
    } finally { starting.current = false; }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopWatching = onSilence && watchSilence(stream, spoke => { finish(spoke); onSilence(spoke); });
    r.onstop = async () => {
      stopWatching?.();
      stream.getTracks().forEach(t => t.stop());
      recorder.current = null; setSeconds(null);
      if (!keep.current) return;
      try { onDone(await toWav(new Blob(chunks, { type: r.mimeType }))); }
      catch { onError("That recording was too short or couldn’t be read. Please try again."); }
    };
    recorder.current = r; keep.current = false;
    r.start(); setSeconds(0);
  }
  return { recording, seconds: seconds ?? 0, start, send: () => finish(true), cancel: () => finish(false) };
}
