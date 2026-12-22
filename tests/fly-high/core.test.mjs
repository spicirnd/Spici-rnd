import test from 'node:test';
import assert from 'node:assert/strict';
import { intent, converse } from '../../public/fly-high/core.mjs';
import { screenPreview } from '../../public/fly-high/screen.mjs';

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
