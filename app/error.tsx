"use client";
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="center-page"><h1>The chat couldn’t load</h1><p>Check that the database is running, then try again.</p><button className="button primary" onClick={reset}>Try again</button></main>;
}
