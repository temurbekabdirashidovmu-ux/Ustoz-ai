import {parseTutorResponse,tutorRequest} from './tutor-search.mjs';
import {lookupEducation} from './tutor-public-search.mjs';
const retryable=new Set([400,403,404,408,429,500,502,503,504]);
export async function runTutor({data,key,model,webSearch,allowSearch=false,lookup=lookupEducation,fetcher=fetch,clock=Date.now,timeoutSignal=ms=>AbortSignal.timeout(ms)}){
 const started=clock(),budget=72000;
 const question=data.messages.at(-1)?.text||'';
 let evidence=[];
 if(webSearch&&!allowSearch){try{evidence=await lookup(question,{fetcher});}catch{}}
 const plans=[{model,search:webSearch&&allowSearch},{model:'gemini-3.5-flash-lite',search:false}];
 let lastError='AI xizmatida vaqtinchalik xato. Qayta urinib ko‘ring.';
 for(const [i,plan] of plans.entries()){
  const remaining=budget-(clock()-started);
  if(remaining<1000)break;
  try{
   const response=await fetcher('https://generativelanguage.googleapis.com/v1beta/interactions',{
    method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},
    body:JSON.stringify(tutorRequest({...data,webSearch:plan.search,externalEvidence:evidence},plan.model)),
    signal:timeoutSignal(Math.min(i===0?48000:23000,remaining))
   });
   if(!response.ok){
    lastError='AI xizmatida vaqtinchalik xato (HTTP '+response.status+'). Qayta urinib ko‘ring.';
    if(!retryable.has(response.status))break;
    // If grounding alone is unavailable, preserve the stronger model on retry.
    if(plan.search&&[400,403,404,429].includes(response.status))plans[1]={model,search:false};
    continue;
   }
   let result;try{result=await response.json();}catch{continue;}
   if(!result||typeof result!=='object')continue;
   // Do not present a truncated answer or a blocked response as complete.
   if(result.status==='incomplete'){lastError='AI javobi yakunlanmadi. Savolni qisqartirib qayta yuboring.';continue;}
   if(result.status&&result.status!=='completed'){lastError='AI javobi yakunlanmadi.';break;}
   const answer=parseTutorResponse(result);
   if(!answer.answer.trim())continue;
   const sources=answer.webSearchUsed?answer.sources:evidence.map(({title,url})=>({title,url}));
   return {ok:true,...answer,sources,webSearchUsed:answer.webSearchUsed||evidence.length>0,model:plan.model,fallbackUsed:i>0,searchUnavailable:webSearch&&!answer.webSearchUsed&&!evidence.length};
  }catch(error){
   if(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name))lastError='AI javobi kechikdi. Qayta urinib ko‘ring.';
  }
 }
 return {ok:false,error:lastError};
}
