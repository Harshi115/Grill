import { notFound } from "next/navigation";
import { uuid } from "@/lib/api";
import { pageOwner } from "@/lib/owner";
import { JobHeader } from "@/components/ui";
import Chat from "@/components/chat";
import { getJob, listChat } from "@/lib/data";
export const metadata = { title: "Ask about this job" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await pageOwner();
  const job = await getJob(id, owner);
  if (!job) notFound();
  return <><JobHeader job={job} active="ask"/><Chat jobId={id} history={await listChat(owner, id)} starters={["Should I apply for this job?", "What should I fix first in my resume?", "What will they probably ask me in the interview?"]}/></>;
}
