import test from 'node:test';
import assert from 'node:assert/strict';
import { intent, converse, internationalNumber } from '../../public/fly-high/core.mjs';
import { screenPreview } from '../../public/fly-high/screen.mjs';

test('draft commands and international handoff numbers',()=>{
  for (const text of ['draft message','వాట్సాప్ సందేశం','व्हाट्सएप संदेश']) assert.equal(intent(text),'compose');
  assert.equal(internationalNumber('+1 (202) 555-0123'),'12025550123');
  for (const value of ['+123','0123456789','+12025550123?text=x','1-202-555-0123 ext 9','+12025550123123456',null]) {
    assert.equal(internationalNumber(value),'');
  }
});

test('exact local commands and latency',()=>{
  for (const text of [' Stop! ','రద్దు','रुको।','cancel']) assert.equal(intent(text),'stop');
  assert.equal(intent('do not stop'),'chat');
  assert.equal(intent('open whatsapp and send'),'chat');
  const timings = [];
  for (let i=0;i<10000;i++) {
    const start=performance.now();
    intent(i%2?'ఆపు':'switch mode');
    timings.push(performance.now()-start);
  }
  console.log('matcher p95 ms',timings.sort((a,b)=>a-b)[9499].toFixed(5));
});

test('split SSE, multilingual reply, ignores tool events',async t=>{
  const events = ['event: tool\ndata: {"text":"ignore"}\n\nevent: cla','use\ndata: {"text":"హాయ్"}\n\n','event: done\ndata: {"reply":"नमस्ते"}\n\n'];
  t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({
    start(c){for(const event of events)c.enqueue(new TextEncoder().encode(event));c.close();}
  }),{headers:{'Content-Type':'text/event-stream'}}));
  const seen=[];
  assert.equal(await converse('hello',[],'te',new AbortController().signal,x=>seen.push(x)),'नमस्ते');
  assert.deepEqual(seen,[1]);
});

test('late screen grant closes tracks',async()=>{
  const attrs = new Map();
  const button = {setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k)};
  let grant, stopped = false;
  const doc = {createElement:()=>({getContext:()=>({})})};
  const media = {getDisplayMedia:()=>new Promise(resolve=>{grant=resolve;})};
  const stop = screenPreview(button,{},assert.fail,doc,media);
  const pending = button.onclick();
  stop();
  grant({getTracks:()=>[{stop(){stopped=true;}}]});
  await pending;
  assert.equal(stopped,true);
});

test('plans are bounded and reject mixed unsafe steps',async()=>{
  const {plan} = await import('../../public/fly-high/core.mjs');
  assert.deepEqual(plan('change theme then open whatsapp'),['theme','whatsapp']);
  assert.deepEqual(plan('open whatsapp then send'),[]);
  assert.deepEqual(plan(Array(6).fill('change theme').join(' then ')),[]);
});

test('MCP is off by default and checks HTTPS origin and host',async()=>{
  const {guard,handle} = await import('../../src/fly-high/mcp.js');
  const origin = 'https://example.test';
  const headers = {origin,host:'example.test'};
  const req = {secure:true,get:k=>headers[k],method:'POST',is:()=>true};
  const res = {sendStatus:x=>x,set(){},json:x=>x};
  const old = process.env.FLY_HIGH_MCP_ORIGIN;
  try {
    delete process.env.FLY_HIGH_MCP_ORIGIN;
    assert.equal(guard(req,res,assert.fail),404);
    process.env.FLY_HIGH_MCP_ORIGIN = origin;
    let accepted=false;
    guard(req,res,()=>{accepted=true;});
    assert.ok(accepted);
    headers.origin='https://other.test';
    assert.equal(guard(req,res,assert.fail),403);
    headers.origin=origin;
    req.secure=false;
    assert.equal(guard(req,res,assert.fail),403);
    req.body={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'preview_actions',arguments:{command:'open whatsapp'}}};
    assert.equal((await handle(req,res)).result.content[0].text,'{"steps":["whatsapp"]}');
    req.body.params.name='send';
    assert.equal((await handle(req,res)).error.code,-32602);
  } finally {
    if (old===undefined) delete process.env.FLY_HIGH_MCP_ORIGIN;
    else process.env.FLY_HIGH_MCP_ORIGIN=old;
  }
});

test('screen guide skips noise and bounds visible changes',async()=>{
  const {changedRegion} = await import('../../public/fly-high/screen.mjs');
  const a = new Uint8Array(32*18*4);
  const b = a.slice();
  b[0] = 20;
  b[3] = 255;
  assert.equal(changedRegion(a,b),null);
  b[(32*3+5)*4+2] = 80;
  b[(32*7+6)*4+1] = 50;
  assert.deepEqual(changedRegion(a,b),[5,3,2,5]);
});
