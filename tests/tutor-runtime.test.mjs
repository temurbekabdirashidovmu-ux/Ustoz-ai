import test from 'node:test';
import assert from 'node:assert/strict';
import {runTutor} from '../lib/tutor-runtime.mjs';
const base={data:{messages:[{role:'student',text:'Savol'}]},key:'test-secret',model:'gemini-3.8-flash',webSearch:false};
test('incomplete answer triggers fallback',async()=>{
 const calls=[];
 const result=await runTutor({...base,fetcher:async(url,options)=>{
  calls.push(JSON.parse(options.body).model);
  return Response.json(calls.length===1?{status:'incomplete',output_text:'Partial'}:{status:'completed',output_text:'Complete'});
 }});
 assert.deepEqual(calls,['gemini-3.8-flash','gemini-3.5-flash-lite']);
 assert.equal(result.answer,'Complete');
 assert.equal(result.fallbackUsed,true);
});
test('network error triggers fallback',async()=>{
 let calls=0;
 const result=await runTutor({...base,fetcher:async()=>{
  if(++calls===1)throw new Error('network');
  return Response.json({output_text:'Answer'});
 }});
 assert.equal(result.ok,true);assert.equal(calls,2);
});
test('authentication failure is not retried',async()=>{
 let calls=0;
 const result=await runTutor({...base,fetcher:async()=>{
  calls++;return Response.json({error:'test-secret'},{status:401});
 }});
 assert.equal(result.ok,false);assert.equal(calls,1);
 assert.ok(!JSON.stringify(result).includes('test-secret'));
});
test('failed search does not claim verification',async()=>{
 const result=await runTutor({...base,webSearch:true,lookup:async()=>[],fetcher:async()=>Response.json({output_text:'Answer'})});
 assert.equal(result.searchUnavailable,true);
});
test('malformed response triggers fallback',async()=>{
 let calls=0;
 const result=await runTutor({...base,fetcher:async()=>++calls===1?new Response('not JSON'):Response.json({output_text:'Answer'})});
 assert.equal(result.ok,true);assert.equal(calls,2);
});

test('free-tier mode never requests paid grounding',async()=>{
 let sent;
 const result=await runTutor({...base,webSearch:true,lookup:async()=>[],fetcher:async(_url,options)=>{
  sent=JSON.parse(options.body);
  return Response.json({output_text:'Answer'});
 }});
 assert.equal(result.ok,true);
 assert.equal(result.searchUnavailable,true);
 assert.equal(sent.model,base.model);
 assert.equal('tools' in sent,false);
});
test('explicitly allowed grounding failure retries the stronger model without search',async()=>{
 const sent=[];
 const result=await runTutor({...base,webSearch:true,allowSearch:true,fetcher:async(_url,options)=>{
  sent.push(JSON.parse(options.body));
  return sent.length===1?Response.json({error:'unavailable'},{status:403}):Response.json({output_text:'Answer'});
 }});
 assert.equal(result.ok,true);
 assert.equal(result.model,base.model);
 assert.equal(result.searchUnavailable,true);
 assert.equal(sent[0].tools[0].type,'google_search');
 assert.equal('tools' in sent[1],false);
});

test('automatic lookup supplies source extracts and displays source links',async()=>{
 const sources=[{title:'Qora tuynuk',url:'https://uz.wikipedia.org/wiki/Qora_tuynuk',excerpt:'Fazo-vaqt hududi.',kind:'encyclopedia'}];
 let sent;
 const result=await runTutor({...base,webSearch:true,lookup:async()=>sources,fetcher:async(_url,options)=>{
  sent=JSON.parse(options.body);
  return Response.json({output_text:'Manba asosida javob'});
 }});
 assert.equal(result.ok,true);
 assert.equal(result.webSearchUsed,true);
 assert.equal(result.searchUnavailable,false);
 assert.deepEqual(JSON.parse(sent.input).externalEvidence,sources);
 assert.deepEqual(result.sources,[{title:sources[0].title,url:sources[0].url}]);
});
