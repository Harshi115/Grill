import Chat from "@/components/chat";
import { getContext, listChat } from "@/lib/data";
import { pageOwner } from "@/lib/owner";
export default async function Home() {
  const owner = await pageOwner();
  const [history, context] = await Promise.all([listChat(owner), getContext(owner)]);
  return <Chat history={history} initialContext={context}/>;
}
