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

export function useRecorder(onDone: (file: File) => void, onError: (message: string) => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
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

  async function start() {
    onError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { onError("Voice messages need a secure (https) page and an up-to-date browser."); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (error) {
      onError(error instanceof DOMException && error.name === "NotFoundError" ? "No microphone found." : "Grill can’t use your microphone. Allow it in your browser’s site settings, then try again.");
      return;
    }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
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
