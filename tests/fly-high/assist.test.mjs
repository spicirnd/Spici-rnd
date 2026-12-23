import test from 'node:test';
import assert from 'node:assert/strict';
import {once,EventEmitter} from 'node:events';
import express from 'express';
import planner from '../../src/fly-high/assist.js';
import {assist} from '../../public/fly-high/core.mjs';

test('only bounded user-visible responses and authorized capabilities',()=>{
  const {validateInput,validateOutput} = planner;
  const request = {kind:'plan',text:'a',language:'te'};
  assert.equal(validateInput(request),true);
  for (const extra of [{kind:'constructor'},{jpeg:'no'},{text:''},{text:'x'.repeat(801)},{language:'unknown'},{kind:'locate',jpeg:'bad'}]) {
    assert.equal(validateInput({...request,...extra}),false);
  }
  const result = {text:'Preview',steps:['theme','screen'],box:[]};
  assert.deepEqual(validateOutput('plan',{...result,thought:'private'}),result);
  for (const extra of [{text:'<think>hidden'},{box:[0,0,1,1]},{steps:['send']},{steps:Array(6).fill('theme')}]) {
    assert.equal(validateOutput('plan',{...result,...extra}),null);
  }
  assert.equal(validateOutput('translate',result),null);
  const locate={text:'Here',steps:[],box:[0,0,500,800]};
  assert.deepEqual(validateOutput('locate',locate),locate);
  for (const box of [[500,0,100,20],[0,0,100,1001],[0,0,0,0],['a',5,90,100]]) {
    assert.equal(validateOutput('locate',{...locate,box}),null);
  }
});

test('authenticated HTTP preview validates origin, applies quota, filters thoughts and closes streams',async t=>{
  const app=express();
  app.set('trust proxy','loopback');
  app.use(express.json());
  let charges=0,calls=0;
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const origin='https://127.0.0.1:'+server.address().port;
  planner.register(app,(req,res,next)=>req.get('test-user')?next():res.sendStatus(401),
    (_req,_res,next)=>next(),async()=>{ charges++;return true; },{FLY_HIGH_ASSIST_ORIGIN:origin,GEMINI_API_KEY:'test-only'});
  const local=fetch;
  const headers={'X-Forwarded-Proto':'https',Origin:origin,'test-user':'demo'};
  const endpoint='/api/fly-high/assist';
  const target=base+'/fly-high/assist';
  assert.equal((await local(target,{headers:{'X-Forwarded-Proto':'https'}})).status,401);
  assert.equal((await local(target,{headers:{...headers,'X-Forwarded-Proto':'http'}})).status,403);
  assert.equal((await local(target,{headers})).status,200);
  assert.equal((await local(target,{method:'POST',headers:{...headers,Origin:'https://other.test'}})).status,403);
  assert.equal(charges,0);
  let actions=['theme','whatsapp'];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if (url===endpoint) return local(target,{...opts,headers:{...opts.headers,...headers}});
    assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\//);
    calls++;
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[
      {thought:true,text:'private'}, {text:JSON.stringify({text:'Suggestion',steps:actions,box:[]})}
    ]}}]});
  });
  const ask=()=>assist({kind:'plan',language:'hi',text:'workflow'},new AbortController().signal,()=>{});
  assert.deepEqual(await ask(),{text:'Suggestion',steps:actions,box:[]});
  actions=['transfer'];
  await assert.rejects(ask);
  assert.equal(charges,2);
  assert.equal(calls,2);
});

test('timeouts and disconnects suppress late quota approvals and late plans',async t=>{
  let expire,handler,release,signal;
  const realTimer=globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
    if (ms!==25000) return realTimer(fn,ms,...args);
    expire=fn;
    return undefined;
  });
  const fetchStub=t.mock.method(globalThis,'fetch',(_url,options)=>{
    signal=options.signal;
    return new Promise(resolve=>{release=resolve;});
  });
  const router={get(){},post(...args){handler=args.at(-1);}};
  const req={is:()=>true,body:{kind:'plan',language:'en',text:'test workflow'}};
  for (const stage of ['quota','provider']) {
    for (const stop of ['timeout','close']) {
      const res=Object.assign(new EventEmitter(),{
        set(){},events:[],write(event){this.headersSent=true;this.events.push(event);},
        sendStatus(status){this.status=status;this.end();},end(){this.writableEnded=true;}
      });
      signal=null;
      const quota=()=>stage==='quota'?new Promise(resolve=>{release=resolve;}):true;
      planner.register(router,null,null,quota,{FLY_HIGH_ASSIST_ORIGIN:'https://example.test',GEMINI_API_KEY:'test-only'});
      const pending=handler(req,res);
      await new Promise(resolve=>setImmediate(resolve));
      if (stop==='timeout') expire();
      else {res.destroyed=true;res.emit('close');}
      await pending;
      assert.equal(res.listenerCount('close'),0);
      if (stage==='quota') {
        assert.equal(fetchStub.mock.callCount(),0);
        if (stop==='timeout') assert.equal(res.status,503);
        release(true);
      } else {
        assert.equal(signal.aborted,true);
        release(Response.json({candidates:[{finishReason:'STOP',content:{parts:[
          {text:JSON.stringify({text:'late',steps:['theme'],box:[]})}
        ]}}]}));
      }
      await new Promise(resolve=>setImmediate(resolve));
      assert.doesNotMatch(res.events.join(''),/event: (step|done)|late/);
      if (stop==='timeout') assert.ok(res.writableEnded);
    }
  }
});

test('no partial plan escapes a truncated or unexpected stream',async t=>{
  let action='screen';
  t.mock.method(globalThis,'fetch',async()=>new Response('event: step\ndata: '+JSON.stringify({action})+'\n\n',
    {headers:{'content-type':'text/event-stream'}}));
  const ask=()=>assist({kind:'plan'},new AbortController().signal,()=>{});
  await assert.rejects(ask);
  action='send';
  await assert.rejects(ask);
});
