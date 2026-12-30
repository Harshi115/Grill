import Link from "next/link";
import type { ReactNode } from "react";

export function Arrow({ direction = "right" }: { direction?: "right" | "left" }) {
  return <span aria-hidden="true">{direction === "right" ? "↗" : "←"}</span>;
}
export function PageHeader({ title, description, action }: {
  title: string; description?: string; action?: ReactNode
}) {
  return <header className="page-header">
    <div><h1>{title}</h1>
      {description && <p className="lede">{description}</p>}
    </div>{action}
  </header>;
}
type JobTab = "match" | "overview" | "resume" | "drill" | "draft" | "ask";
export function JobHeader({ job, active }: { job: { id: string; title: string; company: string }; active: JobTab }) {
  return <><Link className="back-link" href="/jobs">← All jobs</Link>
    <header className="job-header"><h1>{job.title}</h1><p>{job.company}</p></header>
    <JobNav jobId={job.id} active={active}/></>;
}
export function JobNav({ jobId, active }: { jobId: string; active: JobTab }) {
  const links = [
    { key: "match", name: "Resume match", href: `/jobs/${jobId}/match` },
    { key: "resume", name: "Tailored resume", href: `/jobs/${jobId}/resume` },
    { key: "overview", name: "Requirements", href: `/jobs/${jobId}` },
    { key: "drill", name: "Interview practice", href: `/jobs/${jobId}/drill` },
    { key: "draft", name: "Application answers", href: `/jobs/${jobId}/draft` },
    { key: "ask", name: "Ask", href: `/jobs/${jobId}/ask` }
  ];
  return <nav className="tabs" aria-label="Job navigation">{links.map(link =>
    <Link key={link.key} href={link.href} className={active === link.key ? "tab active" : "tab"} aria-current={active === link.key ? "page" : undefined}>{link.name}</Link>
  )}</nav>;
}
export function ErrorNotice({ error }: { error: string }) {
  return error ? <p className="notice error" role="alert">{error}</p> : null;
}
export function Empty({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="empty panel"><h2>{title}</h2><p>{description}</p>{action}</div>;
}
export function DateText({ date }: { date: string }) {
  return <time dateTime={new Date(date).toISOString()}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date))}</time>;
}
export function Tag({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>;
}
