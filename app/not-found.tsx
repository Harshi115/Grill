import Link from "next/link";
export default function NotFound() {
  return <section className="empty panel"><h1>Page not found</h1><p>This job may not exist in your workspace.</p><Link href="/jobs" className="button primary">Back to jobs</Link></section>;
}
