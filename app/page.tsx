import { listCvs } from "@/lib/data";
import { pageOwner } from "@/lib/owner";
import PasteForm from "@/components/paste-form";
export default async function Home() {
  const cvs = await listCvs(await pageOwner());
  return <>
    <header className="home-head"><h1>Will your resume get past the first screen?</h1>
      <p className="lede">Add a job description and your resume. You’ll get a match score, the keywords you’re missing, a tailored resume and interview practice for that job.</p>
    </header>
    <PasteForm cvs={cvs}/>
  </>;
}
