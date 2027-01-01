import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { ApiError } from "./api";
import { tidyText } from "./files";

// Links come from visitors, so the server must never be tricked into reading private addresses.
const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) blocked.addSubnet(net, bits, "ipv4");
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !blocked.check(address, "ipv4");
  // Only ordinary global IPv6 (2000::/3), without the ranges that wrap or tunnel IPv4 addresses.
  const a = address.toLowerCase();
  return isIP(a) === 6 && /^[23][0-9a-f]{3}:/.test(a) && !/^(2001:0{0,4}:|2001:db8:|2002:)/.test(a);
}
// Checking inside the connection's own lookup means the checked address is the one used.
const safeLookup: LookupFunction = (host, options, done) => lookup(host, { ...options, all: true }, (error, addresses) => {
  if (error) return done(error, "", 4);
  if (!addresses.length || addresses.some(a => !isPublicAddress(a.address))) return done(Object.assign(new Error("Blocked address"), { code: "EBLOCKED" }), "", 4);
  if (options.all) return (done as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
  done(null, addresses[0].address, addresses[0].family);
});

function get(url: URL): Promise<{ status: number; location?: string; body: string }> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).get(url, {
      lookup: safeLookup, signal: AbortSignal.timeout(12_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; GrillJobReader/1.0)", Accept: "text/html", "Accept-Encoding": "identity" }
    }, response => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400) { response.destroy(); return resolve({ status, location: response.headers.location, body: "" }); }
      if (!/text\/(html|plain)/.test(response.headers["content-type"] ?? "")) { response.destroy(); return reject(new Error("Not a page")); }
      const chunks: Buffer[] = []; let size = 0;
      response.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 3_000_000) { response.destroy(); reject(new Error("Too large")); } else chunks.push(chunk); });
      response.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
      response.on("error", reject);
    });
    request.on("error", reject);
  });
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", bull: "•" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
  if (code[0] !== "#") return entities[code.toLowerCase()] ?? all;
  const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
});
export const strip = (html: string) => tidyText(decode(html
  .replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|svg|nav|header|footer|form|template)\b[\s\S]*?<\/\1>/gi, "")
  .replace(/<li\b[^>]*>/gi, "\n- ").replace(/<(br|\/p|\/div|\/h\d|\/li|\/tr|\/section)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")));

/** Prefers the structured JobPosting data that most job sites publish for search engines. */
export function pageToJob(html: string): string {
  for (const [, raw] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(raw);
      const nodes = [data].flat().flatMap((d: { "@graph"?: unknown[] }) => d?.["@graph"] ?? [d]) as Array<{ "@type"?: string | string[]; title?: string; description?: string; hiringOrganization?: { name?: string } }>;
      const job = nodes.find(n => [n?.["@type"]].flat().includes("JobPosting"));
      // Descriptions are often HTML that was escaped once more.
      if (job?.description) return [job.title, job.hiringOrganization?.name && `Company: ${job.hiringOrganization.name}`, strip(decode(job.description))].filter(Boolean).join("\n").slice(0, 40000);
    } catch { /* Not valid JSON. Try the next one. */ }
  }
  return strip(html).slice(0, 40000);
}

const cannotRead = () => new ApiError(422, "I couldn't read that link. Some job sites, such as LinkedIn and Indeed, block it. Open the page, copy the job description and paste it here.");
export async function readJobLink(link: string): Promise<string> {
  let url: URL;
  try { url = new URL(link); } catch { throw cannotRead(); }
  for (let hop = 0; hop < 5; hop++) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!/^https?:$/.test(url.protocol) || url.username || (url.port && !["80", "443"].includes(url.port)) || (isIP(host) && !isPublicAddress(host))) throw cannotRead();
    const page = await get(url).catch(() => { throw cannotRead(); });
    if (page.location) { try { url = new URL(page.location, url); } catch { throw cannotRead(); } continue; }
    const text = page.status === 200 ? pageToJob(page.body) : "";
    if (text.length < 200) throw cannotRead();
    return text;
  }
  throw cannotRead();
}
