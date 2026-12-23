import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const browser = process.argv[2] || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const files = ['index.html','SpiciFlyHigh.js','core.mjs','screen.mjs','style.css','live.mjs'];
const assets = new Map(files.map(name=>['/fly-high/'+name,readFileSync('public/fly-high/'+name,'utf8')]));
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';

let menu='';
for await (const line of createInterface({input:createReadStream('public/spici.js')})) {
  if (!menu && !line.includes('popovertarget="fly-high-switch"')) continue;
  menu+=line.replace('${SPICI_BOT_LOGO_SVG}','');
  if (line.includes('</div>')) break;
}
assert.match(menu,/Shift to Spici Fly High/);

async function exercise(){
  const frame=document.querySelector('iframe');
  const find=s=>frame.contentDocument.querySelector(s);
  const check=(value,label)=>{if(!value) throw Error(label)};
  const wait=async (fn,label)=>{
    for(let i=0;i<400;i++){
      if(fn()) return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error(label);
  };
  const send=text=>{
    find('#command').value=text;
    find('form').requestSubmit();
  };
  const log=()=>find('#log').textContent;
  try {
    await wait(()=>find('[popovertarget]'),'header');
    find('[popovertarget]').click();
    check(find(':popover-open'),'menu');
    find('#fly-high-switch a').click();
    await wait(()=>find('#start')?.onclick,'load');
    check(find('h1').textContent==='Feel the vibes' && !find('#online').checked,'welcome');
    find('#start').click();
    send('offline question');
    check(!log(),'offline');
    find('#online').click();
    send('hello');
    await wait(()=>log().includes('నమస్తే'),'reply');
    check(!log().includes('internal'),'private');
    const win=frame.contentWindow;
    const schedule=win.setTimeout.bind(win);
    let expire;
    win.setTimeout=(fn,ms,...args)=>ms===120000 ? (expire=fn,0) : schedule(fn,ms,...args);
    send('follow up');
    await wait(()=>log().includes('Receiving reply'),'progress');
    expire();
    await wait(()=>log().includes('timed out'),'timeout');
    send('cancel this');
    await wait(()=>log().includes('Receiving reply'),'second stream');
    for(let i=0;i<2;i++) win.document.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));
    check(!log() && !find('#online').checked && !find('#welcome').hidden,'reset');
    frame.width=1200;
    find('#start').click();
    find('#online').click();
    send('fresh');
    await wait(()=>log().includes('నమస్తే'),'restart');
    find('#back').click();
    await wait(()=>find('[popovertarget]'),'return');
    document.title='PASS';
  } catch(error){document.title='FAIL '+error.message}
  finally {await fetch('/done')}
}

const calls=[];
let waiting,finished=false,closed=0;
const server=createServer(async(req,res)=>{
  const html=body=>res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(body);
  if(req.url==='/') return html(`<!doctype html><title>pending</title><img hidden src="/wait"><iframe width="375" height="750" src="/ai"></iframe><script>(${exercise})()</script>`);
  if(req.url==='/ai') return html(menu);
  if(req.url==='/wait'){if(finished)res.end();else waiting=res;return}
  if(req.url==='/done'){finished=true;waiting?.end();res.end();return}
  if(req.url==='/api/voice/chat?stream=1'){
    let body='';
    for await(const chunk of req) body+=chunk;
    const turn=JSON.parse(body);
    calls.push(turn);
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('event: clause\ndata: {"text":"internal"}\n\n');
    if(['hello','fresh'].includes(turn.message)) res.end('event: done\ndata: {"reply":"నమస్తే"}\n\n');
    else res.on('close',()=>closed++);
    return;
  }
  const data=assets.get(req.url);
  if(!data) return res.writeHead(404).end();
  if(req.url.endsWith('.html')) return html(data);
  res.writeHead(200,{'Content-Type':req.url.endsWith('.css')?'text/css':'text/javascript'}).end(data);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const profile=mkdtempSync(join(tmpdir(),'fly-nav-'));
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-gpu','--disable-background-networking',
    '--no-first-run','--user-data-dir='+profile,'--dump-dom',
    'http://127.0.0.1:'+server.address().port+'/'],{windowsHide:true,timeout:30000});
  assert.equal(stdout.match(/<title>(.*?)<\/title>/)?.[1],'PASS');
  assert.deepEqual(calls.map(c=>c.message),['hello','follow up','cancel this','fresh']);
  assert.deepEqual(calls.map(c=>c.history.length),[0,2,2,0]);
  assert.equal(closed,2);
  console.log('PASS menu, consent, SSE, timeout, double Esc, history reset and return');
} finally {server.closeAllConnections();server.close()}
