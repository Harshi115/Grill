"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { message, post } from "@/lib/client";
import { ErrorNotice } from "./ui";
export default function DeleteData() {
  const router = useRouter();
  const [error, setError] = useState("");
  async function remove() {
    if (!window.confirm("Permanently delete all your resumes, jobs, answers, drafts and chats? This can’t be undone.")) return;
    try { await post("/api/workspace/delete", { confirm: "DELETE" }); router.push("/"); router.refresh(); }
    catch (error) { setError(message(error)); }
  }
  return <div className="delete-data"><p className="muted small">Your workspace is tied to this browser. Clearing cookies means losing access to it.</p><button type="button" className="text-button danger" onClick={remove}>Delete all my data</button><ErrorNotice error={error}/></div>;
}
