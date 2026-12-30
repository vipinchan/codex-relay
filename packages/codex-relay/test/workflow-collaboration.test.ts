import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CodexAppServerClient } from "../src/app-server.js";

it("keeps an Agent stage open for multiple turns on the same Thread, then submits the latest result to existing gates", async () => {
  const root = await mkdtemp(join(tmpdir(),"relay-collaboration-"));
  let threadCount=0, turnCount=0;
  const calls: {threadId:string; input:unknown}[]=[];
  const appServer={
    async listModels(){return [{id:"fixture",model:"fixture",displayName:"Fixture",isDefault:true,defaultReasoningEffort:"medium"}];},
    async startThread(){return {id:"native-thread-"+ ++threadCount};},
    async resumeThread(){return {};},
    async startTurn(input:{threadId:string;input:unknown}){
      calls.push(input);
      ++turnCount;
      return {id:"native-turn-"+turnCount,status:{type:"completed"},items:[{id:"item",type:"agentMessage",text:"result-"+turnCount}]};
    },
  } as unknown as CodexAppServerClient;
  try {
    const app=createApp({appServer,workspacePath:root});
    const post=(path:string,body:unknown)=>app.request(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
    const get=async(path:string)=>(await app.request(path)).json();
    const bot=(await (await post("/v1/bots",{name:"Clarifier",color:"#123456",instructions:""})).json()).bot;
    const stage={name:"Clarify",botId:bot.id,instructions:"Clarify",interactionMode:"collaborative",requireApproval:true};
    const created=await post("/v1/workflow/templates",{requestId:"template",name:"Collaborative",stages:[stage,{name:"Next",executorKind:"manual",instructions:"Next",requireApproval:true}]});
    expect(created.status).toBe(201);
    const t=(await created.json()).template;
    await post("/v1/workflow/templates/"+t.id+"/publish",{expectedRevision:t.revision});
    let run=(await (await post("/v1/workflow/runs",{requestId:"run",templateId:t.id,templateVersion:1,name:"R",workspacePath:root})).json()).run;
    const path="/v1/workflow/runs/"+run.id;
    const wait=async(state:string)=>{for(let i=0;i<100;i++){run=(await get(path)).run;if(run.state===state)return;await new Promise(r=>setTimeout(r,30));}expect(run.state).toBe(state);};
    await post(path+"/actions",{action:"start",expectedRevision:run.revision});
    await wait("waiting_collaboration");
    const attempt=run.stages[0].attempt, conversationId=run.stages[0].conversationId;
    expect(attempt).toMatchObject({phase:"waiting_collaboration",threadId:"native-thread-1",turnId:"native-turn-1",decision:null,resultDigest:null});
    expect(run.stages[1].state).toBe("pending");
    const chat="/v1/bot-conversations/"+conversationId;
    const submit="/v1/workflow/attempts/"+attempt.id+"/submit-collaboration";
    expect((await get(chat)).conversation.workflow.collaborationTurnId).toBe("native-turn-1");
    expect((await post(submit,{conversationId,expectedTurnId:"stale"})).status).toBe(409);
    const message={requestId:"clarify-more",text:"New requirement"};
    expect((await post(chat+"/messages",message)).status).toBe(201);
    await wait("waiting_collaboration");
    expect(run.stages[0].conversationId).toBe(conversationId);
    expect(run.stages[0].attempt).toMatchObject({id:attempt.id,threadId:"native-thread-1",turnId:"native-turn-2",phase:"waiting_collaboration"});
    expect(threadCount).toBe(1);
    expect(calls.map(c=>c.threadId)).toEqual(["native-thread-1","native-thread-1"]);
    expect(JSON.stringify(calls[1]!.input)).toContain("New requirement");
    expect((await post(chat+"/messages",message)).status).toBe(200);
    expect(turnCount).toBe(2);
    const materialPath="/v1/workflow/attempts/"+attempt.id+"/collaboration-material";
    const upload={conversationId,expectedTurnId:"native-turn-2",requestId:"doc-material",upload:{path:"requirements.txt",base64:Buffer.from("SYNTHETIC MATERIAL").toString("base64")}};
    expect((await post(materialPath,upload)).status).toBe(200);
    await wait("waiting_collaboration");
    expect(threadCount).toBe(1);
    expect(run.stages[0].attempt.turnId).toBe("native-turn-3");
    expect(JSON.stringify(calls[2]!.input)).toContain("requirements.txt");
    expect(JSON.stringify(calls[2]!.input)).toContain("snapshotPath");
    expect((await post(materialPath,upload)).status).toBe(200);
    expect(turnCount).toBe(3);
    // Pause makes even the idle collaboration non-writable and resume restores it.
    expect((await post(path+"/actions",{action:"pause",expectedRevision:run.revision})).status).toBe(200);
    await wait("paused");
    expect((await post(chat+"/messages",{requestId:"paused",text:"No"})).status).toBe(409);
    expect((await post(path+"/actions",{action:"resume",expectedRevision:run.revision})).status).toBe(200);
    await wait("waiting_collaboration");
    expect((await post(submit,{conversationId,expectedTurnId:"native-turn-3"})).status).toBe(200);
    await wait("waiting_review");
    expect(run.stages[0].attempt.resultText).toBe("result-3");
    expect(run.stages[0].attempt.resultDigest).toMatch(/^[a-f0-9]{64}$/);
    expect((await post(chat+"/messages",{requestId:"late",text:"No"})).status).toBe(409);
    const previousDigest=run.stages[0].attempt.resultDigest;
    expect((await post(path+"/decisions",{expectedRevision:run.revision,attemptId:attempt.id,decision:"reject",reason:"Please refine",resultDigest:previousDigest})).status).toBe(200);
    await wait("blocked");
    expect((await post(path+"/actions",{action:"retry",expectedRevision:run.revision})).status).toBe(200);
    await wait("waiting_collaboration");
    const rework=run.stages[0].attempt;
    expect(rework.id).not.toBe(attempt.id);
    expect(rework.threadId).toBe("native-thread-1");
    expect(run.stages[0].conversationId).toBe(conversationId);
    expect(threadCount).toBe(1);
    expect(JSON.stringify(calls[3]!.input)).toContain("Please refine");
    const history=(await get("/v1/workflow/stages/"+run.stages[0].id+"/attempts")).attempts;
    expect(history[0]).toMatchObject({id:attempt.id,conversationId,decision:"reject",resultDigest:previousDigest});
    expect((await post("/v1/workflow/attempts/"+rework.id+"/submit-collaboration",{conversationId,expectedTurnId:"native-turn-4"})).status).toBe(200);
    await wait("waiting_review");
    expect((await post(path+"/decisions",{expectedRevision:run.revision,attemptId:rework.id,decision:"approve",resultDigest:run.stages[0].attempt.resultDigest})).status).toBe(200);
    await wait("waiting_manual");
    expect(run.stages[0].state).toBe("accepted");
    expect(turnCount).toBe(4);
  } finally {await rm(root,{recursive:true,force:true});}
});
