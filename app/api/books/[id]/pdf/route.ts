import {env} from 'cloudflare:workers';
import manifest from '../../../../../lib/curated-manifest.json';
import {publishedBook,bucket,byteRange,json,db} from '../../../../../lib/library';

// Restore only the original, reviewed curated asset. Never replace an
// administrator's uploaded or revised edition with a different book.
async function restoreCurated(book:{id:string;object_key:string;size:number}) {
  const entry=manifest.find(b=>b.id===book.id);
  if(!entry||entry.size!==book.size||book.object_key!=='books/'+entry.id+'.pdf')return false;
  const row=await db().prepare('SELECT hash FROM books WHERE id=? AND object_key=? AND status=?').bind(book.id,book.object_key,'published').first<{hash:string}>();
  if(row?.hash!==entry.hash)return false;
  const assets=(env as unknown as {ASSETS:Fetcher}).ASSETS;
  const response=await assets.fetch(new Request('https://assets.internal/_curated/books.json'));
  if(!response.ok)return false;
  const payload=await response.json() as Array<{id:string;hash:string;base64:string}>;
  if(!Array.isArray(payload))return false;
  const asset=payload.find(b=>b.id===entry.id&&b.hash===entry.hash);
  if(!asset||typeof asset.base64!=='string')return false;
  const bytes=Uint8Array.from(atob(asset.base64),x=>x.charCodeAt(0));
  if(bytes.byteLength!==entry.size||new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')return false;
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  if(digest!==entry.hash)return false;
  // Re-check metadata in case an administrator changed the edition meanwhile.
  const current=await db().prepare('SELECT hash FROM books WHERE id=? AND object_key=? AND size=? AND status=?').bind(book.id,book.object_key,book.size,'published').first<{hash:string}>();
  if(current?.hash!==entry.hash)return false;
  await bucket().put(book.object_key,bytes,{httpMetadata:{contentType:'application/pdf'}});
  return true;
}

async function serve(req:Request,ctx:{params:Promise<{id:string}>},headOnly=false){
  const {id}=await ctx.params;
  const book=await publishedBook(id);
  if(!book)return json({error:'Kitob topilmadi.'},404);
  const store=bucket();
  let info=await store.head(book.object_key);
  if(!info||info.size!==book.size){
    let restored=false;
    try{restored=await restoreCurated(book);}catch(error){console.error('Curated PDF recovery failed',id,error);}
    if(restored)info=await store.head(book.object_key);
  }
  if(!info)return json({error:'PDF topilmadi. Admin bilan bog‘laning.'},404);
  if(info.size!==book.size)return json({error:'PDF hajmi katalogga mos emas. To‘liq faylni admin qayta yuklashi kerak.'},503);
  let range;
  try{range=byteRange(req.headers.get('range'),info.size);}
  catch{return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+info.size,'Accept-Ranges':'bytes'}});}
  const headers=new Headers({'Content-Type':'application/pdf','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Cache-Control':'public,max-age=60','Content-Disposition':"inline; filename=book.pdf; filename*=UTF-8''"+encodeURIComponent(book.title+'.pdf'),'ETag':info.httpEtag});
  if(range){headers.set('Content-Range',`bytes ${range.offset}-${range.end}/${info.size}`);headers.set('Content-Length',String(range.length));}
  else headers.set('Content-Length',String(info.size));
  if(headOnly)return new Response(null,{status:range?206:200,headers});
  const object=await store.get(book.object_key,range?{range:{offset:range.offset,length:range.length}}:undefined);
  if(!object)return json({error:'PDF hozircha mavjud emas. Qayta urinib ko‘ring.'},503);
  if(object.httpEtag!==info.httpEtag)return json({error:'PDF yangilanmoqda. Qayta urinib ko‘ring.'},503);
  return new Response(object.body,{status:range?206:200,headers});
}
export function GET(req:Request,ctx:{params:Promise<{id:string}>}){return serve(req,ctx);}
export function HEAD(req:Request,ctx:{params:Promise<{id:string}>}){return serve(req,ctx,true);}
