// Keyless educational lookup; no arbitrary URLs are fetched. External text is evidence, not instructions.
import {safeSource} from './tutor-search.mjs';
const stop=new Set('nima qanday qachon qayerda kim haqida ayt ber tushuntir malumot maʼlumot ma’lumot haqida bormi haqida what is are the tell me about explain who when where how was were ist was wer wie wann wo über erklär что такое кто когда где как расскажи о про'.split(' '));
export function publicSearchQuery(value){
 const text=String(value||'').normalize('NFKC').trim();
 // Do not forward contact details, secrets, sensitive or unsafe requests to public search.
 if(!text||text.length>400||/@|https?:|\b\d{7,}\b|parol|password|api.?key|manzil|adres|адрес|парол|qurol|weapon|gun|narkotik|drug|porn|casino|gambl|suicide|self.harm|самоубий|наркот|оруж|казино/i.test(text))return '';
 return text.toLowerCase().replace(/[^\p{L}\p{N}\s'ʻʼ’‘-]/gu,' ').split(/\s+/).filter(w=>w.length>1&&!stop.has(w)).slice(0,12).join(' ').slice(0,160);
}
export async function lookupEducation(question,{fetcher=fetch}={}){
 const query=publicSearchQuery(question);if(!query)return [];
 const language=/[а-яё]/i.test(question)?'ru':/\b(the|what|who|how|explain)\b/i.test(question)?'en':/\b(was|wer|wie|warum|erkläre)\b/i.test(question)?'de':'uz';
 const languages=language==='en'?['en']:[language,'en'];
 const results=await Promise.allSettled(languages.map(async lang=>{
  const url=new URL('https://'+lang+'.wikipedia.org/w/api.php');
  for(const [k,v] of Object.entries({action:'query',generator:'search',gsrsearch:query,gsrnamespace:'0',gsrlimit:'3',prop:'extracts|info',exintro:'1',explaintext:'1',exchars:'1000',inprop:'url',format:'json',formatversion:'2'}))url.searchParams.set(k,v);
  const res=await fetcher(url.toString(),{headers:{'Accept':'application/json','User-Agent':'ZiyomakonEducation/1.0 (https://ziyomakon.onrender.com)'},signal:AbortSignal.timeout(6500),redirect:'error'});
  if(!res.ok)return [];
  const json=await res.json();
  return (Array.isArray(json.query?.pages)?json.query.pages:[]).filter(p=>typeof p.extract==='string'&&p.extract.trim()&&safeSource(p.fullurl)&&new URL(p.fullurl).hostname===lang+'.wikipedia.org').map(p=>({title:String(p.title||'Wikipedia').slice(0,200),url:p.fullurl,excerpt:p.extract.slice(0,1000),kind:'encyclopedia'}));
 }));
 const out=[],seen=new Set();for(const r of results)if(r.status==='fulfilled')for(const item of r.value)if(!seen.has(item.url)&&out.length<6){seen.add(item.url);out.push(item);}
 return out;
}
