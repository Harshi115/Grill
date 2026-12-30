import { notFound } from "next/navigation";
import { uuid } from "@/lib/api";
import { pageOwner } from "@/lib/owner";
import { JobHeader } from "@/components/ui";
import ResumeOptimizer from "@/components/resume-optimizer";
import { matchKeywords } from "@/lib/ats";
import { getCv, getJob, getResumeVersion } from "@/lib/data";
export const metadata = { title: "Tailored resume" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await pageOwner();
  const job = await getJob(id, owner);
  if (!job) notFound();
  const [cv, version] = await Promise.all([getCv(job.cv_id, owner), getResumeVersion(id)]);
  if (!cv) notFound();
  const missing = matchKeywords(job.keywords ?? [], cv.content).filter(k => k.status === "missing");
  return <><JobHeader job={job} active="resume"/><ResumeOptimizer jobId={id} jobTitle={job.title} cvId={cv.id} cvName={cv.name} cvContent={cv.content} version={version} missing={missing}/></>;
}
