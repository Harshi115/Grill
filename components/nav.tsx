"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const icon = (paths: ReactNode) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>;
const links = [
  { href: "/", name: "New match", icon: icon(<><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></>) },
  { href: "/ask", name: "Ask coach", icon: icon(<path d="M4 5h16v11H9l-5 4z"/>) },
  { href: "/resume", name: "Resume", icon: icon(<><path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/></>) },
  { href: "/jobs", name: "My jobs", icon: icon(<><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V4h6v3"/></>) },
  { href: "/gaps", name: "Skill gaps", icon: icon(<path d="M5 20v-7M12 20V4M19 20v-11"/>) }
];
function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("grill-theme", next); } catch { /* The theme still changes for this visit. */ }
}
export default function Nav() {
  const path = usePathname();
  return <header className="sidebar">
    <Link className="brand" href="/" aria-label="Grill home">grill<span aria-hidden="true">.</span></Link>
    <nav aria-label="Main navigation">{links.map(link => {
      const active = link.href === "/" ? path === "/" : path.startsWith(link.href);
      return <Link key={link.href} className={active ? "nav-link current" : "nav-link"} href={link.href} aria-current={active ? "page" : undefined}>{link.icon}<span>{link.name}</span></Link>;
    })}</nav>
    <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label="Switch between white and black theme">
      {icon(<><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></>)}<span className="to-dark">Black theme</span><span className="to-light">White theme</span>
    </button>
  </header>;
}
