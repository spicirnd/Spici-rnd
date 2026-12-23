import test from 'node:test';
import assert from 'node:assert/strict';
import {startLive,validateSession,turnLanguage} from '../../public/fly-high/live.mjs';

test('provider language hints stay within the three supported languages',()=>{
  assert.equal(turnLanguage('hi-IN','te'),'hi');
  assert.equal(turnLanguage('TE-in','en'),'te');
  assert.equal(turnLanguage('en','hi'),'en');
  for (const hint of ['fr','te-IN extra',null,{},'auto']) assert.equal(turnLanguage(hint,'hi'),'hi');
});

test('the microphone worklet emits exact 40 ms frames and clips samples',async t=>{
  let processor;
  const frames=[];
  globalThis.AudioWorkletProcessor=class {
    port={postMessage:(data,transfer)=>frames.push(structuredClone(data,{transfer}))};
  };
  globalThis.registerProcessor=(name,cls)=>{assert.equal(name,'fly-mic');processor=cls;};
  t.after(()=>{delete globalThis.AudioWorkletProcessor;delete globalThis.registerProcessor;});
  await import('../../public/fly-high/mic.js');
  const mic=new processor();
  for(let i=0;i<10;i++){
    const samples=new Float32Array(128).fill(i<5 ? -1.2 : 1.2);
    assert.equal(mic.process([[samples]]),true);
    assert.equal(frames.length,Math.floor((i+1)/5));
  }
  assert.equal(frames[0].byteLength,1280);
  assert.ok(new Int16Array(frames[0]).every(n=>n===-32767));
  assert.ok(new Int16Array(frames[1]).every(n=>n===32767));
});

test('accepts only supported Live models and temporary token names',()=>{
  for (const model of ['models/gemini-4-live','models/gemini-3.8-live']) {
    assert.equal(validateSession({model,token:'authTokens/test'}).model,model);
    assert.equal(validateSession({model,token:'auth_tokens/test'}).model,model);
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
  let socket, port, signal, stopped=0, closed=0, release, caption, language, audioStops=0;
  const commands=[];
  const track = {stop(){stopped++;}};
  install('navigator',{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})}});
  install('AudioContext',class {
    sampleRate=16000;
    currentTime=0;
    createBuffer(channels,length,rate){
      assert.equal(rate,24000);
      return {duration:length/rate,getChannelData:()=>new Float32Array(length)};
    }
    createBufferSource(){return {connect(){},start(){},stop(){audioStops++;}};}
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
  const cancel=startLive({language:'te',answer:(text,s,code)=>{
    signal=s;
    language=code;
    return new Promise(resolve=>{release=resolve;});
  },caption:text=>{caption=text;},command:text=>{commands.push(text);return false;},status:()=>{},ended:assert.fail});
  t.after(cancel);
  await new Promise(resolve=>setImmediate(resolve));
  socket.onopen();
  const frame=()=>port.onmessage({data:new ArrayBuffer(1280)});
  frame();
  assert.equal(sent.length,1);
  const emit=data=>socket.onmessage({data:JSON.stringify(data)});
  emit({setupComplete:{}});
  frame();
  assert.equal(sent[1].realtimeInput.audio.mimeType,'audio/pcm;rate=16000');
  emit({serverContent:{inputTranscription:{text:'నమ'}}});
  emit({serverContent:{inputTranscription:{text:'స్తే'}}});
  assert.equal(caption,'నమస్తే');
  emit({toolCall:{functionCalls:[{name:'spici_langgraph_query',id:'1',args:{query:'hello',language:'en-IN'}}]}});
  assert.equal(language,'en');
  emit({toolCallCancellation:{ids:['previous']}});
  assert.equal(signal.aborted,false);
  emit({serverContent:{interrupted:true}});
  assert.ok(signal.aborted);
  assert.equal(caption,'');
  release('stale answer');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,2);
  emit({toolCall:{functionCalls:[{name:'spici_langgraph_query',id:'2',args:{query:'नमस्ते',language:'hi-IN'}}]}});
  assert.equal(language,'hi');
  release('नमस्ते');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent[2].toolResponse.functionResponses[0].response.reply,'नमस्ते');
  const audio={inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAAAAA=='}};
  emit({serverContent:{modelTurn:{parts:[audio,{...audio,thought:true}]}}});
  emit({serverContent:{interrupted:true,inputTranscription:{text:'St'}}});
  emit({serverContent:{inputTranscription:{text:'op'}}});
  assert.equal(commands.at(-1),'Stop');
  assert.equal(audioStops,1);
  cancel();cancel();frame();
  assert.equal(caption,'');
  assert.equal(stopped,1);
  assert.equal(closed,2);
  assert.equal(sent.length,3);
});

test('live heard buffer restarts on playback and permits stop command while a query turn is active',async t=>{
  const previous=new Map();
  function install(name,value){
    previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{configurable:true,value});
  }
  t.after(()=>{for(const [k,d] of previous){if(d) Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  let socket,release,stopped=false;
  const commands=[];
  const track={stop(){}};
  install('navigator',{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})}});
  install('AudioContext',class{
    sampleRate=16000;currentTime=0;
    createBuffer(_c,len,rate){return {duration:len/rate,getChannelData:()=>new Float32Array(len)};}
    createBufferSource(){return {connect(){},start(){},stop(){}};}
    audioWorklet={addModule:async()=>{}};async resume(){}async close(){}
    createMediaStreamSource(){return {connect(){}};}
  });
  install('AudioWorkletNode',class{constructor(){this.port={close(){}};}disconnect(){}});
  install('WebSocket',class{readyState=1;constructor(){socket=this;}send(){}close(){}});
  install('fetch',async()=>({ok:true,json:async()=>({model:'models/gemini-4-live',token:'authTokens/test'})}));
  const cancel=startLive({
    language:'en',
    answer:()=>new Promise(resolve=>{release=resolve;}),
    command:text=>{commands.push(text);if(text==='stop'){stopped=true;return true;}return false;},
    status:()=>{},ended:assert.fail
  });
  t.after(cancel);
  await new Promise(resolve=>setImmediate(resolve));
  socket.onopen();
  const emit=data=>socket.onmessage({data:JSON.stringify(data)});
  emit({setupComplete:{}});
  emit({serverContent:{inputTranscription:{text:'st'}}});
  emit({serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAAAAA=='}}]}}});
  emit({serverContent:{inputTranscription:{text:'op'}}});
  assert.equal(stopped,false);
  assert.equal(commands.at(-1),'op');
  emit({toolCall:{functionCalls:[{name:'spici_langgraph_query',id:'t1',args:{query:'tell me something',language:'en-IN'}}]}});
  emit({toolCall:{functionCalls:[{name:'spici_langgraph_query',id:'t2',args:{query:'stop',language:'en-IN'}}]}});
  assert.equal(stopped,true);
  release('ignored');
});
