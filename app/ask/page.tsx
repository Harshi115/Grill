import Chat from "@/components/chat";
import { PageHeader } from "@/components/ui";
import { listChat } from "@/lib/data";
import { pageOwner } from "@/lib/owner";
export const metadata = { title: "Ask coach" };
export default async function AskPage() {
  const history = await listChat(await pageOwner(), null);
  return <><PageHeader title="Ask coach" description="Answers use your most recent resume. For questions about a specific job, open that job and choose Ask."/>
    <Chat history={history} starters={["What are the weakest parts of my resume?", "How do I answer “Tell me about yourself”?", "How should I explain a career gap?"]}/></>;
}
