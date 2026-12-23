import {createServer} from 'node:http';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const browser=process.argv[2] || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const modules=new Map(['live.mjs','mic.js','screen.mjs'].map(file=>['/fly-high/'+file,readFileSync('public/fly-high/'+file)]));
const html=`<!doctype html><title>waiting</title>
<img src="/wait"><button></button><canvas hidden></canvas>
<script type="module">
import {startLive} from '/fly-high/live.mjs';
import {screenPreview} from '/fly-high/screen.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const check=(ok,label)=>{if(!ok)throw Error(label)};
async function until(test,label){
  for(let n=0;n<100;n++){if(test())return;await delay(50);}
  throw Error(label);
}
const request=window.fetch.bind(window);
let frames=0,closed=false,encoding=0,stopLive,stopScreen,tone,paint,failed=false;
try {
  const ctx=new AudioContext({sampleRate:16000});
  tone=ctx.createOscillator();
  const output=ctx.createMediaStreamDestination();
  tone.connect(output);tone.start();await ctx.resume();
  const stream=output.stream;
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>stream}});
  window.fetch=async url=>{
    check(url==='/api/ai/live-token','unexpected endpoint');
    return Response.json({model:'models/gemini-4-live',token:'authTokens/test'});
  };
  window.WebSocket=class {
    readyState=1;bufferedAmount=0;
    constructor(){queueMicrotask(()=>this.onopen());}
    send(raw){
      const msg=JSON.parse(raw);
      if(msg.setup){this.onmessage({data:'{"setupComplete":{}}'});return;}
      const audio=msg.realtimeInput.audio;
      const bytes=atob(audio.data);
      if(audio.mimeType!=='audio/pcm;rate=16000'||bytes.length!==1280) failed=true;
      if([...bytes].some(c=>c.charCodeAt(0)!==0)) frames++;
    }
    close(){closed=true;}
  };
  stopLive=startLive({language:'te',hasHistory:false,status:()=>{},ended:()=>{failed=true;},command:()=>false});
  await until(()=>frames>=3||failed,'worklet frame timeout');
  check(!failed&&frames>=3,'worklet setup or sample failure');
  stopLive();const finalFrames=frames;
  await delay(150);
  check(closed&&stream.getTracks().every(t=>t.readyState==='ended')&&frames===finalFrames,'audio not stopped');
  tone.stop();await ctx.close();

  const source=document.createElement('canvas');
  source.width=320;source.height=180;
  const pen=source.getContext('2d');
  let color='red';
  paint=setInterval(()=>{pen.fillStyle=color;pen.fillRect(0,0,320,180);},65);
  const display=source.captureStream(10);
  const encode=HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob=function(callback,type,quality){
    if(type==='image/jpeg')encoding++;
    return encode.call(this,callback,type,quality);
  };
  const preview=document.querySelector('canvas'),button=document.querySelector('button');
  stopScreen=screenPreview(button,preview,()=>{failed=true;},document,{getDisplayMedia:async()=>display});
  await button.onclick();
  await until(()=>!preview.hidden,'first preview timeout');
  const pixel=()=>preview.getContext('2d').getImageData(100,50,1,1).data;
  check(pixel()[0]>220,'first frame');
  await delay(1150);
  check(encoding===1,'static frame repeated');
  color='blue';
  await until(()=>pixel()[2]>220,'changed frame timeout');
  check(encoding===2&&!failed,'unexpected encoding count');
  stopScreen();
  check(preview.hidden&&display.getTracks().every(t=>t.readyState==='ended'),'screen not stopped');
  document.title='PASS media';
} catch (e) {document.title='FAIL '+e.name+' '+e.message.slice(0,80);}
finally {
  clearInterval(paint);stopScreen?.();stopLive?.();
  await request('/done');
}
</script>`;
let waiting;
const server=createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self'");
  res.setHeader('Permissions-Policy','microphone=(), camera=(), display-capture=()');
  if(req.url==='/wait'){waiting=res;return;}
  if(req.url==='/done'){waiting?.end();res.end();return;}
  if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!modules.has(req.url)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','application/javascript');res.end(modules.get(req.url));
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const profile=mkdtempSync(join(tmpdir(),'fly-media-'));
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-gpu','--disable-background-networking',
    '--no-first-run','--mute-audio','--autoplay-policy=no-user-gesture-required','--user-data-dir='+profile,
    '--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{windowsHide:true,timeout:26000});
  assert.equal(stdout.match(/<title>([^<]*)<\/title>/)?.[1],'PASS media');
  console.log('PASS real AudioWorklet PCM, change-gated JPEG and track release');
} finally {server.closeAllConnections();server.close();}
