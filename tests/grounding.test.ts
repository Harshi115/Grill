import assert from "node:assert/strict";
import test from "node:test";
import { cvLines, verifyDraft, verifyExtraction, verifyQuestions } from "../lib/grounding";
import { draftSchema, extractionSchema, questionsSchema, scoreSchema } from "../lib/schemas";

test("CV evidence uses physical 1-based lines and exact source quotations", () => {
  const lines = cvLines("Harshita\n\nBuilt a React dashboard.\r\nWorked with PostgreSQL.");
  assert.deepEqual(lines, [{line:1,text:"Harshita"},{line:3,text:"Built a React dashboard."},{line:4,text:"Worked with PostgreSQL."}]);
  const good = draftSchema.parse({ segments: [
    {kind:"claim",text:"I built a React dashboard.",evidence:[{line:3,quote:"Built a React dashboard."}]},
    {kind:"gap",text:"[needs your input: why you want to join this company]",evidence:[]}
  ]});
  assert.doesNotThrow(() => verifyDraft(good,lines));
  assert.throws(() => verifyDraft(good,cvLines("Different CV")),/not an exact quote/);
  assert.equal(draftSchema.safeParse({segments:[{kind:"claim",text:"I led a team",evidence:[]}]}).success,false);
  assert.equal(draftSchema.safeParse({segments:[{kind:"gap",text:"I led a team",evidence:[]}]}).success,false);
});
test("requirement quotes must be present in the source", () => {
  const output = extractionSchema.parse({title:"Engineer",company:"Example",requirements:[{requirement:"Know React",priority:"must-have",skill_tag:"react",source_quote:"React experience required"}]});
  assert.doesNotThrow(() => verifyExtraction(output,"React experience\nrequired"));
  assert.throws(() => verifyExtraction(output,"Python required"),/none of these appear/);
  assert.equal(extractionSchema.parse({...output,requirements:[{...output.requirements[0],skill_tag:"Bad Tag"}]}).requirements[0].skill_tag,"bad-tag");
});
test("each requirement gets exactly one question", () => {
  const ids = ["76f134b9-dc1f-456e-85ba-1822032cb68e","31cf411c-8388-4e9e-9e1f-dc603ead5565"];
  const q = (id:string) => ({requirement_id:id,question:"Explain a challenge",rubric:["Concrete evidence","Clear reasoning"]});
  assert.doesNotThrow(() => verifyQuestions(questionsSchema.parse({questions:ids.map(q)}),ids));
  assert.throws(() => verifyQuestions(questionsSchema.parse({questions:[q(ids[0]),q(ids[0])]}),ids));
});
test("score schema rejects noninteger or out-of-range scores", () => {
  const payload = {score:80,strengths:["Good"],missing:[],feedback:"Practice another example."};
  assert.equal(scoreSchema.safeParse(payload).success,true);
  for (const score of [-1,101,70.5,"80"]) assert.equal(scoreSchema.safeParse({...payload,score}).success,false);
});
