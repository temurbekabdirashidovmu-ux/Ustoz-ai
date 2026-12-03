import {sameOrigin,getKey,takeQuota,json,MODEL,paidSearchEnabled} from '../../../lib/service';
import {tutorEffort,needsFreshSearch} from '../../../lib/tutor-search.mjs';
import {runTutor} from '../../../lib/tutor-runtime.mjs';
export async function POST(req:Request){
 if(!sameOrigin(req))return json({error:'Bu saytdan savol yuboring.'},403);
 try{
  const text=await req.text();if(text.length>65536)return json({error:'Savol juda uzun.'},413);
  let data:any;try{data=JSON.parse(text);}catch{return json({error:'Savol formati xato.'},400);}
  if(!data||typeof data!=='object'||!Array.isArray(data.messages)||!data.messages.length||data.messages.some((m:any)=>!m||typeof m.text!=='string'||!['student','teacher'].includes(m.role)))return json({error:'Savol formati xato.'},400);
  if(data.webSearch!==undefined&&typeof data.webSearch!=='boolean')return json({error:'Qidiruv sozlamasi xato.'},400);
  const question=data.messages.at(-1)?.role==='student'?data.messages.at(-1).text:'';
  if(!question.trim())return json({error:'Savol yozing.'},400);
  if(question.length>12000)return json({error:'Savolni 12 000 belgigacha qisqartiring.'},413);
  const key=await getKey();if(!key)return json({error:'AI hali sozlanmagan. Sayt egasi /sozlash sahifasida kalitni bir marta kiritsin.'},503);
  if(!await takeQuota())return json({error:'Saytning bugungi 100 ta AI so‘rov limiti tugadi. Ertaga qayta urinib ko‘ring.'},429);
  const webSearch=data.webSearch!==false&&needsFreshSearch(question);
  const result=await runTutor({data,key,model:MODEL,webSearch,allowSearch:paidSearchEnabled()});
  if(!result.ok)return json({error:result.error},502);
  const {ok,...answer}=result;
  return json({...answer,thinkingLevel:answer.model===MODEL?tutorEffort(question):null,...(answer.searchUnavailable?{searchNotice:'Google qidiruvidan tasdiqlangan natija olinmadi. Javob internetdan tekshirilmagan.',searchQuery:question.slice(0,1000)}:{})});
 }catch{return json({error:'AI xizmatiga ulanishda xato. Qayta urinib ko‘ring.'},502);}
}
