import Link from "next/link";
import { notFound } from "next/navigation";
import { getJob, getRequirements, getDrillQuestions } from "@/lib/data";
import { uuid } from "@/lib/api";
import { pageOwner } from "@/lib/owner";
import { JobHeader, Tag } from "@/components/ui";
import GenerateQuestions from "@/components/generate-questions";

export default async function JobPage({ params }: { params: Promise<{id: string}> }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await pageOwner();
  const [job, requirements, questions] = await Promise.all([getJob(id, owner), getRequirements(id), getDrillQuestions(id)]);
  if (!job) notFound();
  const must = requirements.filter(r => r.priority === "must-have").length;
  const questionsByRequirement = new Map(questions.map(q => [q.id, q]));
  return <>
    <JobHeader job={job} active="overview"/>
    <div className="toolbar"><p className="muted">Taken directly from the job posting.</p>{questions.length === requirements.length && questions.length > 0 ? <Link className="button primary" href={`/jobs/${id}/drill`}>Start practice</Link> : <GenerateQuestions jobId={id} partial={questions.length > 0}/>}</div>
    <div className="metrics"><div className="metric"><span>Must-have</span><strong>{must}</strong></div><div className="metric"><span>Nice-to-have</span><strong>{requirements.length-must}</strong></div><div className="metric"><span>Interview questions</span><strong>{questions.length}</strong></div></div>
    <div className="section-line"><h2>What they’re looking for</h2><span className="muted small">{requirements.length} requirements</span></div>
    <div className="requirement-grid">{requirements.map(r => {
      const q = questionsByRequirement.get(r.id);
      return <article className="panel requirement" key={r.id}>
        <div className="tag-row"><span className={r.priority === "must-have" ? "priority must" : "priority nice"}>{r.priority}</span><Tag>{r.skill_tag}</Tag></div>
        <h3>{r.requirement}</h3>
        <details className="quote-details"><summary>Source in job description</summary><blockquote>{r.source_quote}</blockquote></details>
        {q && <div className="question-preview"><h4>Interview question</h4><p>{q.question}</p>{q.latest_answer && <span className={q.latest_answer.score >= 70 ? "positive small" : "warning small"}>Latest score: {q.latest_answer.score}/100</span>}</div>}
      </article>;
    })}</div>
    <details className="panel source-panel"><summary>Original job description</summary><p className="pre-wrap">{job.description}</p></details>
  </>;
}
