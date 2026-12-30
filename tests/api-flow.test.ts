import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import type { Pool } from "pg";
import { POST as createCv } from "../app/api/cvs/route";
import { POST as createJob } from "../app/api/jobs/route";
import { POST as makeQuestions } from "../app/api/jobs/[id]/questions/route";
import { POST as scoreAnswer } from "../app/api/questions/[id]/answer/route";
import { POST as createDraft } from "../app/api/jobs/[id]/draft/route";
import { POST as createVoiceSample } from "../app/api/voice-samples/route";
import { GET as readGaps } from "../app/api/gaps/route";
import { POST as runAts } from "../app/api/jobs/[id]/ats/route";
import { POST as makeResume } from "../app/api/jobs/[id]/resume/route";
import { POST as linkCv } from "../app/api/jobs/[id]/cv/route";
import { POST as chat } from "../app/api/chat/route";
import { POST as deleteAll } from "../app/api/workspace/delete/route";

test("complete API workflow through pg with deterministic mocked Gemini", {timeout:30000}, async () => {
  const db=await PGlite.create();
  const server=new PGLiteSocketServer({db,host:"127.0.0.1",port:0,maxConnections:4});
  const oldUrl=process.env.DATABASE_URL,oldKey=process.env.GEMINI_API_KEY,oldFetch=globalThis.fetch;
  const globalDb=globalThis as typeof globalThis & {grillPool?:Pool};
  const alice="11111111-1111-4111-8111-111111111111",bob="22222222-2222-4222-8222-222222222222";
  const req=(path:string,body:unknown={},owner=alice)=>new Request("http://localhost"+path,{method:"POST",headers:{"Content-Type":"application/json",cookie:"grill_ws="+owner},body:JSON.stringify(body)});
  const context=(id:string)=>({params:Promise.resolve({id})});
  let modelCalls=0;
  globalThis.fetch=async (_url,init)=>{
    modelCalls++;
    const data=JSON.parse(String(init?.body));
    const input=JSON.parse(data.contents[0].parts[0].text);
    let output:unknown;
    if("job_description" in input && "known_skill_tags" in input) output={title:"Developer",company:"Example",requirements:[{requirement:"React experience",priority:"must-have",skill_tag:"react",source_quote:"React required"}]};
    else if("requirements" in input&&"cv_lines" in input) output={matches:input.requirements.map((r:{id:string})=>({requirement_id:r.id,status:"matched",lines:[1],advice:""})),fixes:["Add numbers."]};
    else if("job_keywords" in input) output={sections:[{heading:"Experience",items:[{type:"bullet",text:"Developed a React dashboard.",lines:[1]},{type:"bullet",text:"Led 40 engineers.",lines:[1]}]}],changes:["Clearer verb."]};
    else if("job_description" in input&&Object.keys(input).length===1) output={keywords:[{term:"React",variants:["ReactJS"],priority:"must-have"},{term:"Kubernetes",priority:"must-have"}]};
    else if("requirements" in input) output={questions:input.requirements.map((r:{id:string})=>({requirement_id:r.id,question:"Describe a React project.",rubric:["Specific example","Clear explanation"]}))};
    else if("candidate_answer" in input) output={score:55,strengths:["Named a React project"],missing:["Explain what you implemented"],feedback:"Describe one component you built."};
    else if("cv_lines" in input) output={segments:[{kind:"claim",text:"I built a React dashboard.",evidence:[{line:1,quote:"Built a React dashboard."}]},{kind:"gap",text:"[needs your input: why this employer interests you]",evidence:[]}]};
    else if("question" in input) output={answer:"Lead with your React dashboard.",follow_ups:["What next?"]};
    else throw new Error("Unexpected model input");
    return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(output)}]}}]});
  };
  try {
    await db.exec(await readFile(new URL("../schema.sql",import.meta.url),"utf8"));
    await server.start();
    process.env.DATABASE_URL="postgresql://postgres@"+server.getServerConn()+"/postgres";
    process.env.GEMINI_API_KEY="test-only";
    const cvRes=await createCv(req("/api/cvs",{name:"Test CV",content:"Built a React dashboard."}));
    assert.equal(cvRes.status,201);
    const cv=await cvRes.json();
    const jobRes=await createJob(req("/api/jobs",{cvId:cv.id,description:"React required"}));
    assert.equal(jobRes.status,201);
    const job=await jobRes.json();
    assert.equal(job.requirements[0].skill_tag,"react");
    const qRes=await makeQuestions(req("/api/jobs/"+job.id+"/questions"),context(job.id));
    assert.equal(qRes.status,201);
    const {questions}=await qRes.json();
    assert.equal(questions.length,1);
    const qid=questions[0].question_id;
    const again=await makeQuestions(req("/api/jobs/"+job.id+"/questions"),context(job.id));
    assert.equal(again.status,200);
    assert.equal((await again.json()).questions[0].question_id,qid);
    const answer=await scoreAnswer(req("/api/questions/"+qid+"/answer",{answer:"I made a dashboard."}),context(qid));
    assert.equal(answer.status,201);
    assert.equal((await answer.json()).score,55);
    const sample=await createVoiceSample(req("/api/voice-samples",{content:"I like to keep my answers simple."}));
    assert.equal(sample.status,201);
    const draft=await createDraft(req("/api/jobs/"+job.id+"/draft",{question:"Why this role?"}),context(job.id));
    assert.equal(draft.status,201);
    assert.match((await draft.json()).answer,/needs your input/);
    assert.deepEqual(await (await readGaps(req("/api/gaps"))).json(),{gaps:[{skill_tag:"react",jobs_count:1,assessed_jobs:1,gap_jobs:1}]});
    assert.equal(modelCalls,4);
    // Match score, tailored resume and coach.
    const ats=await runAts(req("/x"),context(job.id));assert.equal(ats.status,201);
    const report=await ats.json();
    assert.deepEqual(report.report.parts.keywords,100);assert.equal(report.report.keywords.length,1);
    const resume=await makeResume(req("/x"),context(job.id));assert.equal(resume.status,201);
    const tailored=await resume.json();
    assert.match(tailored.content,/Developed a React dashboard/);assert.doesNotMatch(tailored.content,/40/);
    assert.equal((await chat(req("/x",{message:"Help",jobId:job.id}))).status,201);
    // Another visitor cannot reach any of it.
    for(const res of [await runAts(req("/x",{},bob),context(job.id)),await makeResume(req("/x",{},bob),context(job.id)),await makeQuestions(req("/x",{},bob),context(job.id)),
      await createDraft(req("/x",{question:"Hi"},bob),context(job.id)),await scoreAnswer(req("/x",{answer:"Hi"},bob),context(qid)),await chat(req("/x",{message:"Hi",jobId:job.id},bob)),
      await linkCv(req("/x",{name:"x",content:"x"},bob),context(job.id)),await createJob(req("/x",{cvId:cv.id,description:"React required"},bob))]) assert.equal(res.status,404);
    assert.deepEqual(await (await readGaps(req("/x",{},bob))).json(),{gaps:[]});
    await deleteAll(req("/x",{confirm:"DELETE"},bob));
    assert.equal((await db.query("SELECT id FROM jobs")).rows.length,1);
    // Daily limit.
    process.env.GRILL_USER_DAILY_LIMIT="1";
    assert.equal((await chat(req("/x",{message:"Hi"}))).status,429);
    delete process.env.GRILL_USER_DAILY_LIMIT;
    assert.equal((await createCv(new Request("http://localhost/x",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}))).status,401);
    await deleteAll(req("/x",{confirm:"DELETE"}));
    assert.equal((await db.query("SELECT id FROM cvs")).rows.length,0);
    assert.equal((await createJob(req("/api/jobs",{cvId:"bad",description:"React required"}))).status,400);
  } finally {
    await globalDb.grillPool?.end();
    delete globalDb.grillPool;
    await server.stop(); await db.close();
    globalThis.fetch=oldFetch;
    if(oldUrl===undefined) delete process.env.DATABASE_URL;else process.env.DATABASE_URL=oldUrl;
    if(oldKey===undefined) delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=oldKey;
  }
});
