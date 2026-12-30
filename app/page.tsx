import Chat from "@/components/chat";
import { getContext, listChat } from "@/lib/data";
import { pageVisitor } from "@/lib/owner";
export default async function Home() {
  const { owner, email, expired } = await pageVisitor();
  const [history, context] = await Promise.all([listChat(owner), getContext(owner)]);
  return <Chat history={history} initialContext={context} email={email} expired={expired}/>;
}
