import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import express from 'express';
import mcp from '../../src/fly-high/mcp.js';
import {connectPlanner} from '../../public/fly-high/core.mjs';

test('editor stdio requires initialization and rejects unsupported actions without echoing text',()=>{
  const lines=[
    {id:1,method:'tools/list'},
    {id:2,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{}}},
    {method:'notifications/initialized'},
    {id:3,method:'tools/list'},
    {id:4,method:'tools/call',params:{name:'preview_actions',arguments:{command:'change theme then open whatsapp'}}},
    {id:5,method:'tools/call',params:{name:'preview_actions',arguments:{command:'send private-example'}}},
    {id:6,method:'tools/call',params:{name:'execute',arguments:{command:'open whatsapp'}}}
  ].map(m=>JSON.stringify({jsonrpc:'2.0',...m}));
  const run=spawnSync(process.execPath,['src/fly-high/mcp.js'],{input:lines.join('\n')+'\n',encoding:'utf8',timeout:8000});
  assert.equal(run.status,0);
  assert.equal(run.stderr,'');
  assert.ok(!run.stdout.includes('private-example'));
  const replies=run.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(replies.map(r=>r.id),[1,2,3,4,5,6]);
  assert.equal(replies[0].error.code,-32002);
  assert.equal(replies[2].result.tools.length,1);
  assert.deepEqual(JSON.parse(replies[3].result.content[0].text).steps,['theme','whatsapp']);
  assert.equal(replies[4].result.isError,true);
  assert.equal(replies[5].error.code,-32602);
});

test('browser MCP handshake, session rejection, plan equality and cancellation', async t=>{
  const app=express();
  app.set('trust proxy','loopback');
  app.use(express.json());
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const old=process.env.FLY_HIGH_MCP_ORIGIN;
  const host='127.0.0.1:'+server.address().port;
  const origin='https://'+host;
  process.env.FLY_HIGH_MCP_ORIGIN=origin;
  t.after(()=>{
    server.closeAllConnections();server.close();
    if(old===undefined) delete process.env.FLY_HIGH_MCP_ORIGIN;
    else process.env.FLY_HIGH_MCP_ORIGIN=old;
  });
  let signedIn=false,changed=false,calls=0;
  app.post('/api/fly-high/mcp',mcp.guard,(req,res,next)=>signedIn?next():res.sendStatus(401),(req,res)=>{
    if(req.body.method==='tools/call') {
      calls++;
      if(changed) req.body.params.arguments.command='open whatsapp then change theme';
    }
    return mcp.handle(req,res);
  });
  const local=globalThis.fetch;
  t.mock.method(globalThis,'fetch',(url,opts)=>{
    assert.equal(url,'/api/fly-high/mcp');
    assert.equal(opts.credentials,'same-origin');
    return local('http://'+host+url,{...opts,headers:{...opts.headers,Origin:origin,'X-Forwarded-Proto':'https'}});
  });
  const session=new AbortController();
  await assert.rejects(connectPlanner(session.signal));
  signedIn=true;
  const check=await connectPlanner(session.signal);
  const action=new AbortController();
  const command='change theme then open whatsapp';
  await assert.rejects(check('send message',action.signal));
  assert.equal(calls,0);
  assert.deepEqual(await check(command,action.signal),['theme','whatsapp']);
  changed=true;
  await assert.rejects(check(command,action.signal));
  action.abort();
  await assert.rejects(check(command,action.signal));
  session.abort();
  await assert.rejects(check(command,new AbortController().signal));
  assert.equal(calls,2);
});

test('dispatch rejects malformed envelopes, extra params keys and NUL commands without echoing',async()=>{
  assert.equal((await mcp.dispatch(null)).error.code,-32600);
  assert.equal((await mcp.dispatch([])).error.code,-32600);
  assert.equal((await mcp.dispatch({jsonrpc:'2.0',id:1,method:'ping',params:[]})).error.code,-32602);
  assert.equal((await mcp.dispatch({jsonrpc:'2.0',id:2,method:'initialize',params:{protocolVersion:'x'.repeat(33)}})).error.code,-32602);
  const extra=await mcp.dispatch({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'preview_actions',arguments:{command:'open whatsapp'},extra:1}});
  assert.equal(extra.error.code,-32602);
  const nul=await mcp.dispatch({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'preview_actions',arguments:{command:'secret\0cmd'}}});
  assert.equal(nul.error.code,-32602);
  assert.ok(!JSON.stringify(nul).includes('secret'));
});
