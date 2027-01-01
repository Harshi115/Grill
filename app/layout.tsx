import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const title = "Grill: your career coach";
const description = "One chat for your resume, ATS score, job applications and interview practice.";
export const metadata: Metadata = {
  // Link previews need full addresses. Next adds the favicon and preview picture from the files in this folder.
  metadataBase: new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "grill-mu.vercel.app"}`),
  title, description,
  openGraph: { type: "website", siteName: "Grill", url: "/", title, description },
  twitter: { card: "summary_large_image", title, description },
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";
// Runs before the first paint so the page never flashes the wrong theme.
const themeScript = `(function(){var t;try{t=localStorage.getItem("grill-theme")}catch(e){}if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }}/></head><body>{children}</body></html>;
}
