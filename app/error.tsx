"use client";
import Link from "next/link";
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="empty panel"><h1>Couldn’t load Grill.</h1>
    <p>Check that your database is connected and the schema has been initialized. If you just configured Grill, restart it and try again.</p>
    <button className="button primary" onClick={reset}>Try again</button><Link href="/" className="button secondary">Back to home</Link>
  </section>;
}
