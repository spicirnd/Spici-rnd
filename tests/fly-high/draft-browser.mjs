import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const browser = process.argv[2] || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const files = ['index.html','SpiciFlyHigh.js','core.mjs','screen.mjs','style.css'];
const assets = new Map(files.map(name=>['/fly-high/'+name,readFileSync('public/fly-high/'+name,'utf8')]));
assets.set('/fly-high-island/bridge.mjs',readFileSync('public/fly-high-island/bridge.mjs','utf8'));
assets.set('/fly-high/live.mjs',`
export function startLive(options) {
  window.testVoice=options;
  return ()=>{ window.voiceStops++; };
}`);
const mocks = `<script>
let active,release,opens=0,calls=0;
let notification,closed=0;
window.Notification=class {
  static async requestPermission(){return 'granted';}
  constructor(title,opts){notification={title,...opts};}
  close(){closed++;}
};
const check=b=>{if(!b)throw Error('fixture check failed')};
window.SpeechRecognition=class { start(){active=this} abort(){} };
Object.defineProperty(navigator,'contacts',{value:{
  select:async(fields,options)=>{
    check(fields.length===1&&fields[0]==='tel'&&options.multiple===false);
    if (++calls===2) return new Promise(resolve=>release=resolve);
    return [{tel:['+1 (202) 555-0123','5550123','+12025550124']}];
  }
}});
window.open=(url,target,flags)=>{
  const u=new URL(url);
  check(u.origin==='https://wa.me'&&u.pathname==='/12025550123'&&u.searchParams.get('text')==='హలో'&&flags.includes('noreferrer'));
  opens++;
};
window.addEventListener('DOMContentLoaded',async()=>{
  try {
  const q=id=>document.getElementById(id), click=id=>q(id).click();
  click('start');
  window.confirm=()=>true;
  click('wake');
  check(active.continuous);
  active.onresult({results:[[{transcript:'Take a note'}]]});
  check(!q('notes').open);
  active.onresult({results:[[{transcript:'Hey Fly High, take a note.'}]]});
  check(q('notes').open&&q('mic-state').textContent==='Mic off');
  active.onresult({results:[[{transcript:'Hey Fly High, find a video'}]]});
  check(!q('videos').open);
  q('online').click();
  q('command').value='व्हाट्सएप संदेश';document.querySelector('form').requestSubmit();
  check(q('composer').open&&!q('contact').hidden);
  await q('contact').onclick();
  check(q('numbers').length===3&&!q('phone').value);
  q('numbers').selectedIndex=1;q('numbers').onchange();
  click('draft-mic');active.onresult({results:[[{transcript:'హలో'}]]});active.onend();
  check(q('draft').value==='హలో'&&!q('command').value);
  click('handoff');check(!opens);
  q('mode').value='drive';q('mode').onchange();
  window.confirm=()=>false;click('handoff');check(!opens);
  window.confirm=()=>true;click('handoff');check(opens===1);
  check(!q('actions').textContent.includes('555')&&!q('actions').textContent.includes('హలో'));
  const pending=q('contact').onclick();
  click('stop');release([{tel:['+12025550123']}]);await pending;
  check(!q('draft').value&&!q('phone').value&&!q('numbers').length);
  document.title='PASS draft privacy';
  let panel,hidden=false;
  window.voiceStops=0;
  Object.defineProperty(document,'hidden',{get:()=>hidden});
  Object.defineProperty(window,'documentPictureInPicture',{value:{requestWindow:async()=>{
    panel=new EventTarget();
    panel.document=document.implementation.createHTMLDocument();
    Object.defineProperty(panel.document,'visibilityState',{value:'visible'});
    panel.close=()=>{panel.closed=true;panel.dispatchEvent(new Event('pagehide'));};
    return panel;
  }}});
  click('start');click('online');q('live-panel').hidden=false;
  const network=window.fetch;
  const desktopCalls=[];
  window.fetch=async (url,opts)=>{
    if(url!=='http://127.0.0.1:47831/v1/action')return network(url,opts);
    const data=JSON.parse(opts.body);
    desktopCalls.push(data);
    return Response.json({ok:true,platform:'windows',desktop:true,steps:2});
  };
  q('pair-code').value='ab'.repeat(16);
  await q('pair').onclick();
  check(!q('pair-code').value&&!q('desktop-drive').disabled);
  click('desktop-drive');
  check(q('mode').value==='drive');
  await q('live').onclick();window.testVoice.status('Listening');
  const voiceTask=(text,heard,steps)=>window.testVoice.answer(text,new AbortController().signal,'en',heard,steps);
  const task='Desktop, open Notepad and put it on the right.';
  check(window.testVoice.desktopDrive);
  await voiceTask(task,task,['open notepad','snap right']);
  check(desktopCalls.length===2&&desktopCalls[1].text==='open notepad then snap right');
  await voiceTask(task,task,['open notepad','type forged text']);
  await voiceTask('open calculator','open notepad');
  check(desktopCalls.length===2);
  await voiceTask('maximize window then restore window','Maximize window then restore window.');
  check(desktopCalls.length===3&&desktopCalls[2].action==='desktop_task');
  check(!q('pin-controls').hidden);
  await q('pin-live').onclick();
  hidden=true;document.dispatchEvent(new Event('visibilitychange'));
  check(!window.voiceStops&&panel.document.body.textContent.includes('Microphone on'));
  panel.close();check(window.voiceStops===1);
  hidden=false;await q('live').onclick();window.testVoice.status('Speaking');
  await q('pin-live').onclick();
  for(let i=0;i<2;i++)panel.document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
  check(window.voiceStops===2&&panel.closed&&q('preview').hidden);
  check(desktopCalls.at(-1).action==='stop'&&q('desktop-drive').disabled);
  window.fetch=network;
  click('start');click('online');q('mode').value='background';q('mode').onchange();
  await q('notify-ready').onclick();
  let taskSignal,resolveReply,requests=0;
  window.fetch=(url,opts)=>{
    check(url==='/api/voice/chat?stream=1');
    requests++;
    taskSignal=opts.signal;
    return new Promise(resolve=>{resolveReply=resolve;});
  };
  const ask=()=>{q('command').value='Private question';document.querySelector('form').requestSubmit();};
  const reply=text=>new Response('event: done\\ndata: '+JSON.stringify({reply:text})+'\\n\\n',
    {headers:{'content-type':'text/event-stream'}});
  window.confirm=()=>false;ask();check(requests===0);
  window.confirm=()=>true;ask();check(!q('task').hidden&&requests===1);
  hidden=true;document.dispatchEvent(new Event('visibilitychange'));
  check(!taskSignal.aborted&&!document.title.includes('Private'));
  resolveReply(reply('Synthetic result'));
  await new Promise(resolve=>setTimeout(resolve,30));
  check(q('task').hidden&&q('log').textContent.includes('Synthetic result')&&document.title.includes('Reply ready'));
  check(notification.body==='Your reply is ready.'&&notification.silent);
  hidden=false;document.dispatchEvent(new Event('visibilitychange'));
  check(closed===1);
  ask();click('cancel-task');check(taskSignal.aborted&&q('task').hidden);
  resolveReply(reply('Stale response'));
  await new Promise(resolve=>setTimeout(resolve,30));
  check(!q('log').textContent.includes('Stale response')&&!q('actions').textContent.includes('Private'));
  ask();click('pause');check(taskSignal.aborted);click('pause');
  ask();click('stop');check(taskSignal.aborted&&!q('log').children.length);
  check(q('notify-ready').getAttribute('aria-pressed')==='false');
  document.title='PASS background';
  click('start');click('online');q('assist').hidden=false;
  const source=document.querySelector('canvas');
  source.width=317;source.height=173;source.hidden=false;
  const ctx=source.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,317,173);
  q('command').value='Where is the button?';
  let shared;
  window.fetch=async(url,opts)=>{
    check(url==='/api/fly-high/assist');
    shared=JSON.parse(opts.body);
    return new Response('event: done\\ndata: {"text":"Done","box":[]}\\n\\n',
      {headers:{'content-type':'text/event-stream'}});
  };
  click('freeze');click('cover');q('cover-grid').firstChild.click();
  check(q('locate').disabled&&source.hidden&&!shared);
  click('cover');await q('locate').onclick();
  check(shared.kind==='locate'&&shared.text==='Where is the button?');
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(shared.jpeg),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
  const decoded=document.createElement('canvas');
  const pixels=decoded.getContext('2d');
  pixels.drawImage(bitmap,0,0);bitmap.close();
  check(pixels.getImageData(25,20,1,1).data[0]<5&&pixels.getImageData(120,80,1,1).data[0]>250);
  click('stop');check(q('still').width===1&&q('review').hidden&&q('cover-grid').hidden);
  document.title='PASS voice and drafts';
  } finally { navigator.sendBeacon('/done'); }
});
</script>`;
let apiCalls=0,waiting,finished=false;
const server=createServer((req,res)=>{
  if(req.url==='/wait'){if(finished)res.end();else waiting=res;return;}
  if(req.url==='/done'){finished=true;waiting?.end();res.end();return;}
  if(req.url==='/api/fly-high/live-ready') return res.writeHead(404).end();
  if(req.url.startsWith('/api/')) apiCalls++;
  const data=assets.get(req.url.split('?')[0]);
  if (!data) {res.writeHead(404).end();return;}
  const html=req.url.endsWith('.html');
  res.setHeader('Content-Type',(html?'text/html':req.url.includes('.css')?'text/css':'text/javascript')+';charset=utf-8');
  res.end(html ? data.replace('<script type="module"',mocks+'<script type="module"').replace('<main>','<img hidden src="/wait"><main>') : data);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const profile=mkdtempSync(join(tmpdir(),'fly-edge-'));
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-gpu','--disable-background-networking',
    '--no-first-run','--user-data-dir='+profile,'--dump-dom',
    'http://127.0.0.1:'+server.address().port+'/fly-high/index.html'],{windowsHide:true,timeout:30000});
  assert.ok(stdout.includes('<title>PASS voice and drafts</title>'),'Voice and draft workflow failed');
  assert.equal(apiCalls,0);
  console.log('PASS draft isolation, floating voice revocation, background consent, cancellation, JPEG redaction and Stop');
} finally { server.closeAllConnections();server.close(); }
