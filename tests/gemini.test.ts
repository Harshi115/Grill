import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { generateJson } from "../lib/gemini";

const schema = z.object({ score:z.number().int().min(0).max(100) });
const respond = (text:string) => Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text}]}}]});

test("Gemini retries invalid JSON once, validates and sends key in header", async () => {
  const previous=globalThis.fetch;
  const previousKey=process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY="test-only";
  let calls=0;
  globalThis.fetch=async (_url,init) => {
    calls++;
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("x-goog-api-key"),"test-only");
    assert.equal(JSON.parse(String(init?.body)).generationConfig.responseMimeType,"application/json");
    assert.ok(!String(init?.body).includes("test-only"));
    return respond(calls===1?"not JSON":'{"score":82}');
  };
  try{
    assert.deepEqual(await generateJson({system:"Test",input:{},schema}),{score:82});
    assert.equal(calls,2);
    calls=0;
    globalThis.fetch=async()=>{calls++;return respond('{"score":150}');};
    await assert.rejects(generateJson({system:"Test",input:{},schema}),/invalid or unsupported JSON twice/);
    assert.equal(calls,2);
    calls=0;
    globalThis.fetch=async()=>{calls++;return respond('{"score":82}');};
    await assert.rejects(generateJson({system:"Test",input:{},schema,validate:()=>{throw new Error("Unsupported evidence")}}),/invalid or unsupported JSON twice/);
    assert.equal(calls,2);
    // A short limit is waited out. A long one is reported with the time left.
    const limited=(s:string)=>Response.json({error:{details:[{retryDelay:s}]}},{status:429});
    calls=0;
    globalThis.fetch=async()=>++calls===1?limited("0.1s"):respond('{"score":82}');
    assert.deepEqual(await generateJson({system:"Test",input:{},schema}),{score:82});
    globalThis.fetch=async()=>limited("41.2s");
    await assert.rejects(generateJson({system:"Test",input:{},schema}),/42 seconds/);
  } finally {
    globalThis.fetch=previous;
    if(previousKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=previousKey;
  }
});
