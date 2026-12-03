import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { Readable } from 'node:stream';
import { createGateway } from './server.mjs';

async function withGateway(fetcher, run) {
  const server = createGateway({upstream:'https://backend.example',publicOrigin:'http://127.0.0.1',secret:'x'.repeat(64),fetcher});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url = 'http://127.0.0.1:'+server.address().port;
  // Gateway validates the configured Host, independent of the ephemeral port.
  const request = (path,options={})=>new Promise((resolve,reject)=>{
    const req=http.request(url+path,{method:'GET',signal:options.signal,headers:{host:'127.0.0.1',...options.headers}},res=>resolve(new Response(Readable.toWeb(res),{status:res.statusCode,headers:res.headers})));
    req.on('error',reject);req.end();
  });
  try {await run(request);} finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test('AI SSE sends the first event before the upstream closes', {timeout:5000}, async()=>{
  let controller;
  const stream = new ReadableStream({start(c){controller=c;c.enqueue(new TextEncoder().encode('data: first\\n\\n'.replaceAll('\\n','\n')));}});
  await withGateway(async()=>new Response(stream,{headers:{'content-type':'text/event-stream','connection':'x-hop','x-hop':'remove-me'}}),async request=>{
    const response=await request('/api/ai',{signal:AbortSignal.timeout(3000)});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('x-accel-buffering'),'no');
    assert.equal(response.headers.get('x-hop'),null);
    const reader=response.body.getReader();
    const first=await reader.read();
    assert.equal(new TextDecoder().decode(first.value),'data: first\n\n');
    controller.enqueue(new TextEncoder().encode('data: second\n\n'));
    controller.close();
    const second=await reader.read();
    assert.equal(new TextDecoder().decode(second.value),'data: second\n\n');
    assert.equal((await reader.read()).done,true);
  });
});
test('PDF partial content keeps its byte length and range headers',async()=>{
  const bytes=new Uint8Array([1,2,3,4]);
  await withGateway(async(_url,options)=>{
    assert.equal(options.headers.get('range'),'bytes=0-3');
    return new Response(bytes,{status:206,headers:{'content-type':'application/pdf','content-length':'4','content-range':'bytes 0-3/20','accept-ranges':'bytes'}});
  },async request=>{
    const response=await request('/api/books/example/pdf',{headers:{range:'bytes=0-3'}});
    assert.equal(response.status,206);
    assert.equal(response.headers.get('content-length'),'4');
    assert.equal(response.headers.get('content-range'),'bytes 0-3/20');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);
  });
});
