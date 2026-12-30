import Link from "next/link";
import { getGaps } from "@/lib/data";
import { Empty, PageHeader } from "@/components/ui";
import { pageOwner } from "@/lib/owner";
export const metadata = {title:"Skill gaps"};
export default async function GapsPage(){
  const gaps = await getGaps(await pageOwner());
  const recurring = gaps.filter(g=>g.gap_jobs>=2).length;
  const assessed = gaps.filter(g=>g.assessed_jobs>0).length;
  return <>
    <PageHeader title="Skill gaps" description="See which skills employers keep asking for and where your interview answers need work." action={<Link className="button secondary" href="/jobs">Practice a job</Link>}/>
    <div className="metrics"><div className="metric"><span>Skills screened</span><strong>{gaps.length}</strong></div><div className="metric"><span>Skills assessed</span><strong>{assessed}</strong></div><div className="metric warm"><span>Recurring gaps</span><strong>{recurring}</strong><small>Below 70 in 2+ jobs</small></div></div>
    {gaps.length===0 ? <Empty title="No skill data yet" description="Add a job and practice interview questions to discover your skill gaps." action={<Link className="button primary" href="/">Add a job</Link>}/> :
      <section className="panel gaps-panel"><div className="section-line"><h2>Skill breakdown</h2><span className="muted small">Sorted by gap frequency</span></div>
        <div className="table-wrap"><table><thead><tr><th scope="col">Skill</th><th scope="col">Jobs asking</th><th scope="col">Assessed jobs</th><th scope="col">Gap jobs</th><th scope="col">Status</th></tr></thead><tbody>
          {gaps.map(g=><tr key={g.skill_tag}><th scope="row">{g.skill_tag.replaceAll("-"," ")}</th><td>{g.jobs_count}</td><td>{g.assessed_jobs}</td><td><div className="gap-count"><strong>{g.gap_jobs}</strong><div className="progress-track gap-track"><div style={{width:`${g.assessed_jobs ? g.gap_jobs / g.assessed_jobs*100 : 0}%`}}/></div></div></td><td><span className={g.gap_jobs>=2?"priority must":g.gap_jobs===1?"priority nice":g.assessed_jobs?"priority clear":"priority neutral"}>{g.gap_jobs>=2?"Recurring gap":g.gap_jobs===1?"Needs practice":g.assessed_jobs?"No gap found":"Not assessed"}</span></td></tr>)}
        </tbody></table></div>
        <p className="small muted table-note">Each skill counts once per job. A gap means at least one latest answer for that skill scored below 70. Unanswered questions don’t count as gaps. A higher-scoring new attempt can clear a gap.</p>
      </section>}
  </>;
}
