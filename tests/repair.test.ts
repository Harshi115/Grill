import assert from "node:assert/strict";
import test from "node:test";
import { statedFacts, unprovenSkills } from "../lib/facts";
import { generateJson } from "../lib/gemini";
import { verifyExtraction } from "../lib/grounding";
import { rankJobs, searchLinks, type Listing } from "../lib/job-search";
import { groundResume, withoutName } from "../lib/resume";
import { extractionSchema, matchSchema, slug } from "../lib/schemas";

const JD = `Senior Engineer
• 4+ years with React.js and TypeScript
• Strong back-end skills in Node.js / Express
• Solid knowledge of “Postgres SQL”, incl. schema design
• Unit and integration testing (Jest or Vitest)
• CI/CD – GitHub Actions or similar
• Designing REST APIs
• Docker and Kubernetes (K8s) in production
• Comfortable with AWS or GCP
• C# / .NET exposure is a plus`;
// What a careless model returns: bad tags, straightened quotes, reworded lines, odd priorities, extra keys and one invention.
const messy = { title: "Senior Engineer", company: null, note: "extra", requirements: [
  ["React.js", "4+ years with React.js and TypeScript", "must have"], ["Node.js/Express", "strong backend skills in Node.js/Express", "Required"],
  ["Postgres SQL", 'Solid knowledge of "Postgres SQL", including schema design', "must-have"], ["Unit Testing", "Unit and integration testing (Jest or Vitest)", "must-have"],
  ["CI/CD", "CI/CD - GitHub Actions or similar", "must-have"], ["REST APIs", "", "must-have"], ["K8s", "Docker and Kubernetes in production", "must-have"],
  ["AWS", "comfortable with AWS or GCP.", "must-have"], ["C#", "C# / .NET exposure is a plus", "preferred"], ["", "Ten years of underwater welding", "must-have"]
].map(([skill_tag, source_quote, priority]) => ({ requirement: source_quote || "Designing REST APIs", skill_tag, source_quote, priority, confidence: 1 })) };

test("a messy reply for a long job is repaired, and only invented requirements are dropped", () => {
  const fixed = verifyExtraction(extractionSchema.parse(messy), JD);
  assert.equal(fixed.company, "Unknown company");
  assert.deepEqual(fixed.requirements.map(r => r.skill_tag), ["react-js", "node-js-express", "postgres-sql", "unit-testing", "ci-cd", "rest-apis", "k8s", "aws", "csharp"]);
  for (const r of fixed.requirements) assert.ok(JD.replace(/\s+/g, " ").includes(r.source_quote.replace(/\s+/g, " ")), r.source_quote);
  assert.equal(fixed.requirements.at(-1)!.priority, "nice-to-have");
  assert.ok(fixed.requirements.slice(0, 8).every(r => r.priority === "must-have"));
  assert.throws(() => verifyExtraction(extractionSchema.parse(messy), "We sell fruit"), /none of these appear/);
  // The database has the same rule for tags.
  for (const s of ["C++", ".NET", "  ", "Ünïcode", "a--b", "x".repeat(47) + " yz"]) assert.match(slug(s), /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.deepEqual(matchSchema.parse({ matches: [{ requirement_id: 3, status: "Matched", lines: ["4", "line 5", null] }] }).matches[0], { requirement_id: "3", status: "matched", lines: [4, 5], advice: "" });
});

test("the second try gets its own reply and the exact problem, and a second failure names the field", async () => {
  const env = process.env.GEMINI_API_KEY, real = globalThis.fetch, bodies: { contents: { role: string; parts: { text: string }[] }[] }[] = [];
  process.env.GEMINI_API_KEY = "test-only";
  const replies = (...texts: string[]) => { bodies.length = 0; globalThis.fetch = async (_u, init) => { bodies.push(JSON.parse(String(init?.body))); return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: texts[bodies.length - 1] }] } }] }); }; };
  const bad = JSON.stringify({ matches: [{ requirement_id: "1", status: "sort of", lines: [1] }] }), good = bad.replace("sort of", "partial");
  const ask = () => generateJson({ system: "Test", input: { a: 1 }, schema: matchSchema });
  try {
    replies(bad, "```json\n" + good + "\n```");
    assert.equal((await ask()).matches[0].status, "partial");
    assert.deepEqual(bodies[1].contents.map(c => c.role), ["user", "model", "user"]);
    assert.equal(bodies[1].contents[1].parts[0].text, bad);
    assert.match(bodies[1].contents[2].parts[0].text, /matches\.0\.status.*sort of/s);
    replies(bad, bad, good);
    await assert.rejects(ask(), /failed a check twice\. Field “matches\.0\.status”: .*It returned “sort of”/);
    assert.equal(bodies.length, 2);
    replies("sorry", "sorry");
    await assert.rejects(ask(), /The whole reply: not valid JSON\. It returned “sorry”/);
  } finally { globalThis.fetch = real; if (env === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = env; }
});

test("a project's name is printed once", () => {
  assert.equal(withoutName("ShopEasy", "ShopEasy - Online store with cart"), "Online store with cart");
  assert.equal(withoutName("TaskFlow | React, Node.js", "TaskFlow: task manager for teams"), "Task manager for teams");
  assert.equal(withoutName("ShopEasy", "ShopEasy"), "");
  assert.equal(withoutName("ShopEasy - Online store with cart", "ShopEasy: Online store with cart"), "");
  assert.equal(withoutName("Shop", "Shopping cart built with React"), "Shopping cart built with React");
  assert.equal(withoutName("Git", "Git-based deploys"), "Git-based deploys");
  const cv = "Projects\nShopEasy - Online store with cart\nTaskFlow: Task manager";
  const item = (type: "entry" | "bullet", text: string, line: number) => ({ type, text, lines: [line] });
  // The second project's rewrite is rejected (new number), and the restored line must not repeat the name either.
  assert.equal(groundResume({ sections: [{ heading: "Projects", items: [item("entry", "ShopEasy", 2), item("bullet", "ShopEasy - Online store with cart", 2), item("entry", "TaskFlow", 3), item("bullet", "TaskFlow: Task manager for 500 teams", 3)] }] }, cv, []).content,
    "PROJECTS\nShopEasy\n- Online store with cart\nTaskFlow\n- Task manager");
});

test("asking for a skill is not evidence of having it", () => {
  for (const s of ["add Kubernetes experience", "Please add Kubernetes", "I want you to add Kubernetes", "I need Kubernetes on my resume", "can you add that?", "I don't know Docker", "I have no Kubernetes experience", "I think Kubernetes would help", "Mention Docker", "need kubernetes skills"])
    assert.equal(statedFacts(s), "", s);
  for (const s of ["I also used Docker at the shop", "I've deployed 3 services on Kubernetes", "Add that I used Docker at Demo Ltd", "my phone number is 123", "Worked at Demo Ltd as a tester", "I’m certified in AWS"])
    assert.equal(statedFacts(s), s);
  assert.equal(statedFacts("I know Docker, add Kubernetes experience"), "I know Docker");
  assert.deepEqual(unprovenSkills("add Kubernetes experience", "React, Node.js"), ["Kubernetes"]);
  assert.deepEqual(unprovenSkills("please add rust and docker skills", "React"), ["rust", "docker"]);
  assert.deepEqual(unprovenSkills("add Kubernetes experience", "Deployed on K8s"), []);
  for (const s of ["add a summary section", "add more details to the second bullet", "make it shorter", "add my work experience first", "I used Kubernetes at Demo Ltd"]) assert.deepEqual(unprovenSkills(s, "React"), [], s);
});

test("jobs are ranked by the resume, and closed, repeated or unsafe ones are dropped", () => {
  const now = Date.parse("2027-01-01"), s = now / 1000;
  const job = (o: Partial<Listing>): Listing => ({ title: "React Developer", companyName: "A", description: "<p>React and Node.js</p>", pubDate: s - 86400, expiryDate: s + 86400, applicationLink: "https://himalayas.app/a", ...o });
  const search = { queries: ["React Developer"], level: "entry" as const, country: "IN", city: "Pune", skills: ["React", "NodeJS", "Java"] };
  const out = rankJobs([job({ title: "Chef", description: "Cook" }), job({ companyName: "Old", expiryDate: s - 1 }), job({ companyName: "Bad", applicationLink: "https://evil.example/himalayas.app" }), job({ companyName: "Js", applicationLink: "http://himalayas.app/a" }),
    job({ companyName: "Senior", seniority: ["Senior"] }), job({}), job({}), job({ title: "Developer", companyName: "B", description: "JavaScript" })], search, now);
  assert.deepEqual(out.map(j => j.company), ["A", "B", "Senior"]);
  assert.deepEqual(out[0].matches, ["React", "NodeJS"]);
  assert.deepEqual(searchLinks(search).map(l => l.url), ["https://www.linkedin.com/jobs/search/?keywords=React+Developer&location=Pune%2C+India", "https://in.indeed.com/jobs?q=React+Developer&l=Pune", "https://www.naukri.com/react-developer-jobs-in-pune", "https://www.google.com/search?q=React+Developer+jobs+in+Pune%2C+India&udm=8"]);
});
