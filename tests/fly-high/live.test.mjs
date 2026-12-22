import test from 'node:test';
import assert from 'node:assert/strict';
import {startLive,validateSession} from '../../public/fly-high/live.mjs';

test('accepts only supported Live models and temporary token names',()=>{
  for (const model of ['models/gemini-4-live','models/gemini-3.8-live']) {
    assert.equal(validateSession({model,token:'authTokens/test'}).model,model);
    assert.throws(()=>validateSession({model,token:'not-ephemeral'}));
  }
  assert.throws(()=>validateSession({model:'other',token:'authTokens/test'}));
});

test('live setup, speech interruption and teardown',async t=>{
  const previous = new Map();
  function install(name,value) {
    previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{configurable:true,value});
  }
  t.after(()=>{for(const [key,desc] of previous) {
    if (desc) Object.defineProperty(globalThis,key,desc);
    else delete globalThis[key];
  }});
  const sent = [];
  let socket, port, signal, stopped=0, closed=0;
  const track = {stop(){stopped++;}};
  install('navigator',{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})}});
  install('AudioContext',class {
    sampleRate=16000;
    audioWorklet={addModule:async()=>{}};
    async resume(){}
    async close(){closed++;}
    createMediaStreamSource(){return {connect(){}};}
  });
  install('AudioWorkletNode',class {
    constructor(){this.port=port={close(){}};}
    disconnect(){}
  });
  install('WebSocket',class {
    readyState=1;
    constructor(){socket=this;}
    send(data){sent.push(JSON.parse(data));}
    close(){closed++;}
  });
  install('fetch',async()=>({ok:true,json:async()=>({model:'models/gemini-4-live',token:'authTokens/test'})}));
  const cancel=startLive({language:'te',answer:(text,s)=>{signal=s;return new Promise(()=>{});},
    command:()=>false,status:()=>{},ended:assert.fail});
  await new Promise(resolve=>setImmediate(resolve));
  socket.onopen();
  const frame=()=>port.onmessage({data:new ArrayBuffer(1280)});
  frame();
  assert.equal(sent.length,1);
  const emit=data=>socket.onmessage({data:JSON.stringify(data)});
  emit({setupComplete:{}});
  frame();
  assert.equal(sent[1].realtimeInput.audio.mimeType,'audio/pcm;rate=16000');
  emit({toolCall:{functionCalls:[{name:'spici_langgraph_query',id:'1',args:{query:'hello'}}]}});
  emit({serverContent:{interrupted:true}});
  assert.ok(signal.aborted);
  cancel();cancel();frame();
  assert.equal(stopped,1);
  assert.equal(closed,2);
  assert.equal(sent.length,2);
});
