"use client";
import { useRef, useState, type FormEvent } from "react";
import { message as errorText, post } from "@/lib/client";

/** Sign in, create an account or sign out. Everything a guest did is kept in their account. */
export default function Account({ email }: { email: string | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try { await post("/api/auth", body); window.location.reload(); }
    catch (e) { setError(errorText(e)); setBusy(false); }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    go({ action: creating ? "signup" : "signin", email: data.get("email"), password: data.get("password") });
  }
  return <>
    <button type="button" className="text-button" onClick={() => dialog.current?.showModal()}>{email ? "Account" : "Sign in"}</button>
    <dialog ref={dialog} className="dialog" aria-labelledby="account-title" onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="dialog-body">
        <h2 id="account-title">{email ? "Your account" : creating ? "Create an account" : "Sign in"}</h2>
        {email ? <><p>Signed in as <b>{email}</b></p>
          <div className="button-row"><button type="button" className="button primary" disabled={busy} onClick={() => go({ action: "signout" })}>Sign out</button><button type="button" className="button secondary" onClick={() => dialog.current?.close()}>Close</button></div></>
          : <form className="stack" onSubmit={submit}>
            <p className="muted">Use Grill on any device. What you’ve done here is kept.</p>
            <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
            <label>Password<input name="password" type="password" autoComplete={creating ? "new-password" : "current-password"} required minLength={creating ? 10 : 1} maxLength={200}/>{creating && <small className="muted">At least 10 characters</small>}</label>
            <div className="button-row"><button className="button primary" disabled={busy}>{busy ? "Please wait…" : creating ? "Create account" : "Sign in"}</button><button type="button" className="button secondary" onClick={() => dialog.current?.close()}>Cancel</button></div>
            <button type="button" className="text-button" onClick={() => { setCreating(!creating); setError(""); }}>{creating ? "I already have an account" : "Create an account instead"}</button>
          </form>}
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
    </dialog>
  </>;
}
