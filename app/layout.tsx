import type { Metadata } from "next";
import type { ReactNode } from "react";
import Nav from "@/components/nav";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Grill: resume and interview coach", template: "%s | Grill" },
  description: "Check your resume against a job, fix what is missing and practice the interview.",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";
// Runs before the first paint so the page never flashes the wrong theme.
const themeScript = `(function(){var t;try{t=localStorage.getItem("grill-theme")}catch(e){}if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }}/></head>
    <body><Nav/><main className="main-shell">{children}</main></body></html>;
}
