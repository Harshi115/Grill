import Link from "next/link";
import { listJobs } from "@/lib/data";
import { DateText, Empty, PageHeader, Tag } from "@/components/ui";
import { pageOwner } from "@/lib/owner";
import DeleteData from "@/components/delete-data";
export const metadata = { title: "My jobs" };

export default async function JobsPage() {
  const jobs = await listJobs(await pageOwner());
  const totalRequirements = jobs.reduce((n,j) => n+j.requirement_count,0);
  const practiced = jobs.reduce((n,j) => n+j.practiced_count,0);
  return <>
    <PageHeader title="My jobs" description="Keep track of every opportunity and your preparation." action={<Link href="/" className="button primary">New match</Link>}/>
    <div className="metrics"><div className="metric"><span>Jobs saved</span><strong>{jobs.length}</strong></div><div className="metric"><span>Screening criteria</span><strong>{totalRequirements}</strong></div><div className="metric"><span>Questions practiced</span><strong>{practiced}</strong></div></div>
    {jobs.length === 0 ? <Empty title="No jobs yet" description="Add a job description to build your first interview plan." action={<Link href="/" className="button primary">Check a job</Link>}/> :
      <div className="job-list">{jobs.map(job => <Link className="panel job-row" href={`/jobs/${job.id}/match`} key={job.id}>
        <div className={job.ats_score === null ? "mini-score" : `mini-score ${job.ats_score >= 75 ? "good" : job.ats_score >= 50 ? "mid" : "low"}`}><strong>{job.ats_score ?? "–"}</strong><span>match</span></div>
        <div className="job-info"><h2>{job.title}</h2><p>{job.company}, <DateText date={job.created_at}/></p><div className="tag-row"><Tag>{job.must_count} must-have</Tag><Tag>{job.requirement_count} criteria</Tag></div></div>
        <div className="job-progress"><span>{job.practiced_count} / {job.question_count} practiced</span><div className="progress-track"><div style={{width: `${job.question_count ? job.practiced_count / job.question_count * 100 : 0}%`}}/></div><span className="muted small">{job.question_count === 0 ? "Ready to generate questions" : "Interview progress"}</span></div>
        <span className="job-arrow" aria-hidden="true">→</span>
      </Link>)}</div>}
    <DeleteData/>
  </>;
}
