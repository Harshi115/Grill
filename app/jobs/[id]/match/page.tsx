import { notFound } from "next/navigation";
import { uuid } from "@/lib/api";
import { pageOwner } from "@/lib/owner";
import { JobHeader } from "@/components/ui";
import AtsPanel from "@/components/ats-panel";
import { getJob, listAtsReports } from "@/lib/data";
export const metadata = { title: "Resume match" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await pageOwner();
  const job = await getJob(id, owner);
  if (!job) notFound();
  return <><JobHeader job={job} active="match"/><AtsPanel jobId={id} cvId={job.cv_id} reports={await listAtsReports(id)}/></>;
}
