import { z } from "zod";
import { hasTerm } from "./ats";
import { strip } from "./job-link";
import type { jobSearchSchema } from "./schemas";
import { namesOf } from "./skill-names";
import type { JobListing } from "./types";

type Search = z.infer<typeof jobSearchSchema>;
const listing = z.object({
  title: z.string().min(1), companyName: z.string().default(""), seniority: z.array(z.string()).nullish(), locationRestrictions: z.array(z.string()).nullish(),
  description: z.string().default(""), pubDate: z.number(), expiryDate: z.number().nullish(), applicationLink: z.string().url()
});
export type Listing = z.infer<typeof listing>;

/** Only the job title and country code are sent, never the resume. Returns null when the site can't be reached. */
async function searchHimalayas(query: string, country: string | null): Promise<Listing[] | null> {
  try {
    const params = new URLSearchParams({ q: query, ...(country && { country }) });
    const response = await fetch(`https://himalayas.app/jobs/api/search?${params}`, { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const data = await response.json() as { jobs?: unknown[] };
    if (!Array.isArray(data.jobs)) return null;
    return data.jobs.flatMap(j => { const r = listing.safeParse(j); return r.success ? [r.data] : []; });
  } catch { return null; }
}

/** Keeps open jobs that share something with the resume, best match first. */
export function rankJobs(found: Listing[], search: Search, now = Date.now()): JobListing[] {
  const seen = new Set<string>();
  const roleWords = new Set(search.queries.flatMap(q => q.toLowerCase().split(/\W+/)).filter(w => w.length > 2));
  return found.flatMap(j => {
    const url = new URL(j.applicationLink), id = `${j.title}|${j.companyName}`.toLowerCase();
    if (url.protocol !== "https:" || !/(^|\.)himalayas\.app$/.test(url.hostname) || seen.has(id) || (j.expiryDate && j.expiryDate * 1000 < now)) return [];
    seen.add(id);
    const body = `${j.title} at ${j.companyName}\n${strip(j.description)}`.slice(0, 12000);
    const matches = search.skills.filter(s => namesOf(s).some(n => hasTerm(body, n)));
    const role = j.title.toLowerCase().split(/\W+/).filter(w => roleWords.has(w)).length;
    if (!role && !matches.length) return [];
    const tooSenior = search.level === "entry" && !!j.seniority?.length && j.seniority.every(s => /senior|lead|manager|director|executive/i.test(s));
    return [{ rank: matches.length + role * 2 - (tooSenior ? 6 : 0), job: { title: j.title, company: j.companyName, location: j.locationRestrictions?.length ? j.locationRestrictions.slice(0, 3).join(", ") : "Anywhere", posted: new Date(j.pubDate * 1000).toISOString().slice(0, 10), url: url.href, matches, text: body } }];
  }).sort((a, b) => b.rank - a.rank || b.job.posted.localeCompare(a.job.posted)).slice(0, 8).map(x => x.job);
}

export async function findJobs(search: Search): Promise<{ jobs: JobListing[]; reached: boolean }> {
  const run = (country: string | null) => Promise.all(search.queries.map(q => searchHimalayas(q, country)));
  let pages = await run(search.country), jobs = rankJobs(pages.flatMap(p => p ?? []), search);
  // Few results in one country: add jobs that are open to people anywhere.
  if (search.country && jobs.length < 5) {
    const open = (await run(null)).map(p => p && p.filter(j => !j.locationRestrictions?.length));
    pages = [...pages, ...open]; jobs = rankJobs(pages.flatMap(p => p ?? []), search);
  }
  return { jobs, reached: pages.some(Boolean) };
}

/** Ready-made searches on the big job sites, which also list office jobs. */
export function searchLinks({ queries: [role], country, city }: Search): { site: string; url: string }[] {
  const nation = country ? new Intl.DisplayNames("en", { type: "region" }).of(country) ?? "" : "", place = [city, nation].filter(Boolean).join(", ");
  const link = (base: string, params: Record<string, string>) => `${base}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`;
  const dash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [
    { site: "LinkedIn", url: link("https://www.linkedin.com/jobs/search/", { keywords: role, location: place }) },
    { site: "Indeed", url: link(country === "IN" ? "https://in.indeed.com/jobs" : "https://www.indeed.com/jobs", { q: role, l: city ?? nation }) },
    ...(country === "IN" ? [{ site: "Naukri", url: `https://www.naukri.com/${dash(role)}-jobs${city ? `-in-${dash(city)}` : ""}` }] : []),
    { site: "Google Jobs", url: link("https://www.google.com/search", { q: `${role} jobs${place ? ` in ${place}` : ""}`, udm: "8" }) }
  ];
}
