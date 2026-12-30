import ResumeBuilder from "@/components/resume-builder";
import { PageHeader } from "@/components/ui";
import { listFullCvs } from "@/lib/data";
import { pageOwner } from "@/lib/owner";
export const metadata = { title: "Resume builder" };
export default async function ResumePage() {
  const cvs = await listFullCvs(await pageOwner());
  return <><PageHeader title="Resume builder" description="Write a new resume or polish one you have, then save it as a clean one-column PDF."/><ResumeBuilder cvs={cvs}/></>;
}
