// Load the unmodified unpacked extension in a disposable local Edge profile.
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {once,on} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const dir=resolve('native/fly-high/tab-guide');
const profile=mkdtempSync(join(tmpdir(),'fly-addon-'));
const browser=process.argv[2] || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const server=createServer((req,res)=>res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Guide test</title><button>Example</button>'));
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/';
const edge=spawn(browser,['--headless','--no-first-run','--disable-background-networking',
  '--disable-gpu','--user-data-dir='+profile,'--remote-debugging-port=0',
  '--disable-extensions-except='+dir,'--load-extension='+dir,url],{windowsHide:true,stdio:['ignore','ignore','pipe']});
const kill=setTimeout(()=>edge.kill(),25000);
let socket;
try {
  let output='';
  const endpoint=await new Promise((ok,fail)=>{
    edge.once('error',fail);
    edge.once('exit',()=>fail(Error('Edge stopped before startup')));
    edge.stderr.on('data',data=>{
      output=(output+data).slice(-4096);
      const match=output.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-f-]+)\s/);
      if (match) ok(match[1]);
    });
  });
  socket=new WebSocket(endpoint);
  await once(socket,'open');
  let id=0;
  async function call(method,params={},sessionId) {
    if (method!=='Target.getTargets') console.log('Checking',method);
    const messages=on(socket,'message',{signal:AbortSignal.timeout(7000)});
    socket.send(JSON.stringify({id:++id,method,params,sessionId}));
    for await (const [data] of messages) {
      const reply=JSON.parse(data);
      if (reply.id!==id) continue;
      if (reply.error) throw Error(reply.error.message);
      return reply.result;
    }
  }
  let worker,page;
  for (let n=0;n<40;n++) {
    const {targetInfos}=await call('Target.getTargets');
    worker=targetInfos.find(t=>t.type==='service_worker' && /^chrome-extension:\/\/[a-p]{32}\/action\.js$/.test(t.url));
    page=targetInfos.find(t=>t.type==='page' && t.url===url);
    if (worker && page) break;
    await delay(200);
  }
  assert.ok(worker && page,'Unpacked extension worker or fixture unavailable');
  const {sessionId}=await call('Target.attachToTarget',{targetId:worker.targetId,flatten:true});
  await call('Runtime.runIfWaitingForDebugger',{},sessionId);
  const {result}=await call('Runtime.evaluate',{expression:`(()=>{
    const manifest=chrome.runtime.getManifest();
    return {name:manifest.name,handler:chrome.action.onClicked.hasListeners(),
      permissions:manifest.permissions.sort(),origins:manifest.host_permissions||[]};
  })()`,returnByValue:true},sessionId);
  assert.deepEqual(result.value,{name:'Spici Fly High · Tab Guide',handler:true,
    permissions:['activeTab','scripting'],origins:[]});
  console.log('PASS unpacked guide, toolbar listener and declared permission scope');
} finally {
  if (socket?.readyState===WebSocket.OPEN) {
    socket.send(JSON.stringify({id:999,method:'Browser.close'}));
    socket.close();
  }
  if (edge.exitCode===null) await Promise.race([once(edge,'exit'),delay(1500)]);
  if (edge.exitCode===null) edge.kill();
  clearTimeout(kill);
  server.closeAllConnections();
  server.close();
}
