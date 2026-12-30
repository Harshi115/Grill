import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
type Id = {id:string};
type Gap = {skill_tag:string;jobs_count:number;assessed_jobs:number;gap_jobs:number};

test("schema initializes twice; gap view deduplicates jobs and follows latest attempts", async () => {
  const db = new PGlite();
  try {
    const schema = await readFile(new URL("../schema.sql",import.meta.url),"utf8");
    await db.exec(schema); await db.exec(schema);
    const id = async (sql:string,params:unknown[]=[]) => (await db.query<Id>(sql,params)).rows[0].id;
    const cv = await id("INSERT INTO cvs(name,content) VALUES ('CV','Postgres') RETURNING id");
    const addJob = () => id("INSERT INTO jobs(cv_id,title,company,description) VALUES ($1,'Developer','Example','Postgres') RETURNING id",[cv]);
    const job1=await addJob(),job2=await addJob(),job3=await addJob();
    const addReq=(job:string,pos:number,tag:string)=>id("INSERT INTO requirements(job_id,position,requirement,priority,skill_tag,source_quote) VALUES ($1,$2,'SQL','must-have',$3,'Postgres') RETURNING id",[job,pos,tag]);
    const a=await addReq(job1,1,"postgresql"), b=await addReq(job1,2,"postgresql"), c=await addReq(job2,1,"postgresql");
    await addReq(job3,1,"postgresql");await addReq(job2,2,"react");
    const addQ=(req:string)=>id("INSERT INTO questions(requirement_id,question,rubric) VALUES ($1,'Test','[\"Accuracy\",\"Examples\"]') RETURNING id",[req]);
    const qa=await addQ(a),qb=await addQ(b),qc=await addQ(c);
    const addAnswer=(q:string,score:number,date:string)=>db.query("INSERT INTO answers(question_id,response,score,strengths,missing,feedback,created_at) VALUES ($1,'Test',$2,'[]','[]','Practice',$3)",[q,score,date]);
    await addAnswer(qa,45,"2025-01-01T00:00:00Z");
    await addAnswer(qb,88,"2025-01-01T00:00:00Z");
    await addAnswer(qc,60,"2025-01-01T00:00:00Z");
    const gaps=async()=> (await db.query<Gap>("SELECT skill_tag,jobs_count,assessed_jobs,gap_jobs FROM skill_gaps ORDER BY skill_tag")).rows;
    assert.deepEqual(await gaps(),[
      {skill_tag:"postgresql",jobs_count:3,assessed_jobs:2,gap_jobs:2},
      {skill_tag:"react",jobs_count:1,assessed_jobs:0,gap_jobs:0}
    ]);
    await addAnswer(qa,90,"2025-01-02T00:00:00Z");
    assert.deepEqual((await gaps())[0],{skill_tag:"postgresql",jobs_count:3,assessed_jobs:2,gap_jobs:1});
    await assert.rejects(addAnswer(qa,110,"2025-01-03T00:00:00Z"));
    await assert.rejects(addQ(a));
  } finally { await db.close(); }
});
