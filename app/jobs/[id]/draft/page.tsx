import { notFound } from "next/navigation";
import { getJob, getCv, listDrafts, listVoiceSamples } from "@/lib/data";
import { uuid } from "@/lib/api";
import { pageOwner } from "@/lib/owner";
import { JobHeader } from "@/components/ui";
import DraftStudio from "@/components/draft-studio";
export const metadata = { title: "Application drafts" };

export default async function DraftPage({ params }: { params: Promise<{id:string}> }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await pageOwner();
  const job = await getJob(id, owner);
  if (!job) notFound();
  const [cv,drafts,samples] = await Promise.all([getCv(job.cv_id, owner),listDrafts(id),listVoiceSamples(owner)]);
  if (!cv) notFound();
  return <>
    <JobHeader job={job} active="draft"/>
    <DraftStudio jobId={id} cvName={cv.name} drafts={drafts} samples={samples}/>
  </>;
}
