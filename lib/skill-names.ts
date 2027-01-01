import { hasTerm } from "./ats";

/** Names for exactly the same thing. The standard spelling comes first. */
const SAME = [
  ["PostgreSQL", "Postgres", "Postgres SQL"], ["MySQL"], ["MariaDB"], ["SQL Server", "MS SQL", "MSSQL"], ["SQLite"], ["Oracle Database", "Oracle DB"], ["MongoDB", "Mongo"],
  ["Java"], ["JavaScript", "JS", "ECMAScript"], ["TypeScript", "TS"], ["Go", "Golang"], ["React", "React.js"], ["Vue", "Vue.js"], ["Next.js"], ["Node.js", "Node"], ["Express", "Express.js"],
  ["Python"], ["Angular"], ["GraphQL"], ["Kafka", "Apache Kafka"], ["Redis"], ["Docker"], ["Azure", "Microsoft Azure"],
  ["Kubernetes", "K8s"], ["AWS", "Amazon Web Services"], ["GCP", "Google Cloud Platform", "Google Cloud"], ["Tailwind CSS", "Tailwind"],
  ["GitHub Actions"], ["GitLab CI", "GitLab CI/CD"], ["Jenkins"], ["CircleCI"], ["Travis CI"], ["Azure Pipelines"], ["Buildkite"], ["TeamCity"], ["Bitbucket Pipelines"],
  ["Jest"], ["Vitest"], ["Mocha"], ["pytest"], ["unittest"], ["Cypress"], ["Playwright"], ["Selenium"],
  ["Webpack"], ["Vite"], ["esbuild"], ["npm"], ["Yarn"], ["pnpm"], ["Terraform"], ["OpenTofu"], ["Pulumi"], ["CloudFormation"], ["Git"], ["Subversion", "SVN"], ["Mercurial"]
];
/**
 * Tools that do the same job, so having one means the others are not a gap. `broad` is what any of them proves.
 * Kept to near-interchangeable tools: languages, frameworks and cloud providers are real differences.
 */
const FAMILIES: { broad: string[]; tools: string[] }[] = [
  { broad: ["CI/CD", "CI", "Continuous Integration", "Continuous Integration and Continuous Delivery", "Continuous Integration and Continuous Deployment"], tools: ["GitHub Actions", "GitLab CI", "Jenkins", "CircleCI", "Travis CI", "Azure Pipelines", "Buildkite", "TeamCity", "Bitbucket Pipelines"] },
  { broad: ["unit testing", "unit test", "automated testing", "automated test"], tools: ["Jest", "Vitest", "Mocha"] },
  { broad: ["unit testing", "unit test", "automated testing", "automated test"], tools: ["pytest", "unittest"] },
  { broad: ["unit testing"], tools: ["unit tests"] },
  { broad: ["integration testing"], tools: ["integration tests"] },
  { broad: ["end-to-end testing", "end-to-end test", "E2E testing", "E2E test"], tools: ["Cypress", "Playwright", "Selenium"] },
  { broad: ["SQL", "relational database", "SQL database", "RDBMS"], tools: ["PostgreSQL", "MySQL", "MariaDB", "SQL Server", "SQLite", "Oracle Database"] },
  { broad: ["version control", "source control"], tools: ["Git", "Subversion", "Mercurial"] },
  { broad: ["infrastructure as code", "IaC"], tools: ["Terraform", "OpenTofu", "Pulumi", "CloudFormation"] },
  { broad: [], tools: ["Webpack", "Vite", "esbuild"] },
  { broad: [], tools: ["npm", "Yarn", "pnpm"] }
];

const key = (s: string) => s.toLowerCase().replace(/[\s.-]+/g, "");
export const isKnownSkill = (term: string) => !!term && SAME.some(names => names.some(n => key(n) === key(term)));
export const namesOf = (term: string): string[] => SAME.find(names => names.some(n => key(n) === key(term))) ?? [term];
/** False when both names are known and mean different things, such as Java and JavaScript, or Jest and Vitest. */
export const sameSkill = (a: string, b: string) => key(a) === key(b) || namesOf(a) === namesOf(b) || !SAME.includes(namesOf(b));

/** The correct spelling of a known skill, whatever a job posting or CV calls it. */
export const standardName = (term: string): string => namesOf(term)[0];
/** The name to suggest, only when the CV uses another name for exactly the same thing. Never the posting's own spelling. */
export function betterName(term: string, found: string | null): string | null {
  const names = namesOf(term);
  return found && SAME.includes(names) && names === namesOf(found) && key(found) !== key(names[0]) ? names[0] : null;
}

const inText = (text: string, tool: string) => namesOf(tool).find(n => hasTerm(text, n));
const bare = (term: string) => key(term.trim().replace(/\s+(pipelines?|tools?|workflows?|systems?|frameworks?)$/i, "")).replace(/s$/, "");

/** What the CV has that covers a skill it does not name: proof of a broader skill, or a tool that does the same job. */
export function coveredBy(term: string, cv: string): { found: string; status: "covered" | "similar" } | null {
  for (const { broad, tools } of FAMILIES) {
    const found = tools.map(t => inText(cv, t)).find(Boolean);
    if (!found) continue;
    if (broad.some(b => bare(b) === bare(term))) return { found, status: "covered" };
    if (tools.some(t => namesOf(t) === namesOf(term))) return { found, status: "similar" };
  }
  return null;
}
/** The CV's tool from a family that a whole requirement sentence asks about. */
export function relatedTool(requirement: string, cv: string): string | null {
  for (const { broad, tools } of FAMILIES) {
    const found = tools.map(t => inText(cv, t)).find(Boolean);
    if (found && (broad.some(b => hasTerm(requirement, b)) || tools.some(t => inText(requirement, t)))) return found;
  }
  return null;
}
