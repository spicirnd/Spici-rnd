import {readFileSync,mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import assert from 'node:assert/strict';

// Exercise the guide DOM on an isolated fixture, without registering an extension.
function exercise(start) {
  let root, now=0, clicks=0, prompts=0;
  const attach=Element.prototype.attachShadow;
  Element.prototype.attachShadow=function(options) {
    return root=attach.call(this,options);
  };
  performance.now=()=>now;
  const ad=document.querySelector('button');
  const cover=document.querySelector('aside');
  ad.onclick=()=>clicks++;
  function check(ok,label) { if (!ok) throw Error(label); }
  function open() {
    start();
    const filter=root.querySelector('select');
    filter.value='Skip ad';
    filter.dispatchEvent(new Event('change'));
    return [...root.querySelectorAll('button')].find(b=>b.textContent==='Use skip button');
  }
  try {
    for (const scenario of ['covered','declined','moved','disabled','renamed','expired','stopped','approved']) {
      ad.style.left='30px';
      ad.disabled=false;
      ad.textContent='Skip ad';
      cover.hidden=scenario!=='covered';
      prompts=0;
      window.confirm=()=>{
        prompts++;
        if (scenario==='moved') ad.style.left='100px';
        if (scenario==='disabled') ad.disabled=true;
        if (scenario==='renamed') ad.textContent='Skip ads';
        if (scenario==='expired') now+=120001;
        if (scenario==='stopped') window.stopFlyGuide();
        return scenario!=='declined';
      };
      const button=open();
      button.click();
      check(prompts===(scenario==='covered'?0:1),scenario+' prompt');
      check(clicks===(scenario==='approved'?1:0),scenario+' click');
      window.stopFlyGuide?.();
      button.click();
      check(prompts===(scenario==='covered'?0:1),scenario+' stale');
    }
    open();
    const escape=()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    escape();
    check(root.host.isConnected,'single escape');
    escape();
    check(!root.host.isConnected && !window.stopFlyGuide,'double escape');
    document.title='PASS';
  } catch (error) { document.title=error.message; }
}

const guide=readFileSync('native/fly-high/tab-guide/guide.js','utf8');
const page=`<!doctype html><meta charset="utf-8"><title>pending</title>
<button style="position:fixed;top:30px;width:160px;height:48px">Skip ad</button>
<aside style="position:fixed;left:30px;top:30px;width:40px;height:48px;background:black"></aside>
<script>(${exercise})(()=>{ ${guide} });</script>`;
const server=createServer((req,res)=>res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page));
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const browser=process.argv[2] || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const profile=mkdtempSync(join(tmpdir(),'fly-guide-'));
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-gpu','--disable-background-networking',
    '--no-first-run','--user-data-dir='+profile,'--dump-dom','http://127.0.0.1:'+server.address().port+'/'],
    {windowsHide:true,timeout:30000});
  assert.equal(stdout.match(/<title>(.*?)<\/title>/)?.[1],'PASS');
  console.log('PASS 8 skip scenarios, stale controls and double Escape');
} finally { server.closeAllConnections(); server.close(); }
