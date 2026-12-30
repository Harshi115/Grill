import Link from "next/link";
export default function NotFound() {
  return <main className="center-page"><h1>Page not found</h1><p>Everything in Grill happens in one chat.</p><Link href="/" className="button primary">Open the chat</Link></main>;
}
