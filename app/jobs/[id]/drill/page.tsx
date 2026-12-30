import { notFound } from "next/navigation";
import { getJob, getDrillQuestions } from "@/lib/data";
import { uuid } from "@/lib/api";
import { pageOwner } from "@/lib/owner";
import { Empty, JobHeader } from "@/components/ui";
import GenerateQuestions from "@/components/generate-questions";
import Drill from "@/components/drill";
export const metadata = { title: "Interview drill" };

export default async function DrillPage({ params }: { params: Promise<{id:string}> }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const [job, questions] = await Promise.all([getJob(id, await pageOwner()),getDrillQuestions(id)]);
  if (!job) notFound();
  return <>
    <JobHeader job={job} active="drill"/>
    {questions.length ? <Drill questions={questions} jobId={id}/> : <Empty title="Practice the interview" description="Get one question for each thing this job asks for, then have your answers scored." action={<GenerateQuestions jobId={id}/>}/>}
  </>;
}
