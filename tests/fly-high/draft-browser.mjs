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
const mocks = `<script>
let active,release,opens=0,calls=0;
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
window.onload=async()=>{
  const q=id=>document.getElementById(id), click=id=>q(id).click();
  click('start');q('online').click();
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
};
</script>`;
let apiCalls=0;
const server=createServer((req,res)=>{
  if(req.url.startsWith('/api/')) apiCalls++;
  const data=assets.get(req.url);
  if (!data) {res.writeHead(404).end();return;}
  const html=req.url.endsWith('.html');
  res.setHeader('Content-Type',(html?'text/html':req.url.endsWith('.css')?'text/css':'text/javascript')+';charset=utf-8');
  res.end(html ? data.replace('<script type="module"',mocks+'<script type="module"') : data);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const profile=mkdtempSync(join(tmpdir(),'fly-edge-'));
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-gpu','--disable-background-networking',
    '--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=3000','--dump-dom',
    'http://127.0.0.1:'+server.address().port+'/fly-high/index.html'],{windowsHide:true,timeout:30000});
  assert.ok(stdout.includes('<title>PASS draft privacy</title>'),'Draft workflow failed');
  assert.equal(apiCalls,0);
  console.log('PASS picker scope, dictation isolation, consent, redaction, Stop and late picker cancellation');
} finally { server.closeAllConnections();server.close(); }
