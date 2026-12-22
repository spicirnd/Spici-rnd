const models = new Set(['models/gemini-4-live','models/gemini-3.8-live']);
export function validateSession(session) {
  if (!models.has(session?.model) || typeof session.token !== 'string' ||
      !/^authTokens\/[^\s]{1,8192}$/.test(session.token)) throw Error();
  return session;
}

export function startLive({language,hasHistory,answer,status,ended,command}) {
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  const playing = new Set();
  let socket, ctx, stream, processor, turn, ready = false, cursor = 0;
  const timer = setTimeout(fail,20000);
  function flush() {
    turn?.abort();
    turn = null;
    for (const source of playing) source.stop();
    playing.clear();
    cursor = 0;
  }
  function close() {
    if (signal.aborted) return;
    lifecycle.abort();
    clearTimeout(timer);
    flush();
    if (processor) { processor.port.close(); processor.disconnect(); }
    stream?.getTracks().forEach(track=>track.stop());
    socket?.close();
    ctx?.close().catch(()=>{});
  }
  function fail() {
    if (signal.aborted) return;
    close();
    ended();
  }
  function play(data) {
    if (typeof data !== 'string' || data.length > 524288 || cursor > ctx.currentTime+20) throw Error();
    const bytes = Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const pcm = new Int16Array(bytes.buffer);
    const audio = ctx.createBuffer(1,pcm.length,24000);
    const channel = audio.getChannelData(0);
    for (let i=0;i<pcm.length;i++) channel[i] = pcm[i]/32768;
    const source = ctx.createBufferSource();
    source.buffer = audio;
    source.connect(ctx.destination);
    source.onended = ()=>{
      if (playing.delete(source) && !playing.size && !signal.aborted) status('Listening');
    };
    playing.add(source);
    cursor = Math.max(cursor,ctx.currentTime);
    source.start(cursor);
    cursor += audio.duration;
    status('Speaking');
  }
  function send(data) {
    if (!signal.aborted && socket.readyState === 1) socket.send(JSON.stringify(data));
  }
  async function query(call) {
    const text = call?.args?.query?.trim();
    if (call?.name !== 'spici_langgraph_query' || typeof call.id !== 'string' ||
        !text || text.length > 800 || turn) throw Error();
    if (command(text)) return;
    const current = turn = new AbortController();
    status('Thinking');
    try {
      const reply = await answer(text,current.signal);
      if (current.signal.aborted) return;
      send({toolResponse:{functionResponses:[{id:call.id,name:call.name,response:{reply}}]}});
    } catch {
      if (!current.signal.aborted) fail();
    } finally { if (turn === current) turn = null; }
  }
  function receive(event) {
    try {
      if (signal.aborted) return;
      const msg = JSON.parse(typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data));
      if (msg.error || msg.goAway) return fail();
      if (msg.setupComplete) {
        ready = true;
        clearTimeout(timer);
        status('Listening');
      }
      if (!ready) return;
      const content = msg.serverContent;
      if (content?.interrupted || msg.toolCallCancellation) { flush(); status('Listening'); return; }
      if (content?.inputTranscription?.text && command(content.inputTranscription.text)) return;
      for (const part of content?.modelTurn?.parts || []) {
        if (!part.thought && part.inlineData?.mimeType?.startsWith('audio/pcm')) play(part.inlineData.data);
      }
      const calls = msg.toolCall?.functionCalls;
      if (calls?.length === 1) query(calls[0]).catch(fail);
      else if (calls?.length) fail();
    } catch { fail(); }
  }
  async function connect() {
    ctx = new AudioContext({sampleRate:16000});
    await ctx.resume();
    if (signal.aborted || ctx.sampleRate !== 16000) throw Error();
    await ctx.audioWorklet.addModule('/fly-high/mic.js');
    if (signal.aborted) return;
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
    if (signal.aborted) { stream.getTracks().forEach(track=>track.stop()); return; }
    stream.getAudioTracks()[0].onended = fail;
    const res = await fetch('/api/ai/live-token',{method:'POST',signal,cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({language,hasExistingMessages:hasHistory})});
    if (!res.ok) throw Error();
    const {token,model} = validateSession(await res.json());
    if (signal.aborted) return;
    processor = new AudioWorkletNode(ctx,'fly-mic',{numberOfOutputs:0});
    ctx.createMediaStreamSource(stream).connect(processor);
    socket = new WebSocket('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token='+encodeURIComponent(token));
    socket.binaryType = 'arraybuffer';
    socket.onopen = ()=>send({setup:{model}});
    socket.onmessage = receive;
    socket.onclose = socket.onerror = fail;
    processor.port.onmessage = ({data})=>{
      if (!ready || signal.aborted || socket.bufferedAmount > 64000) return;
      send({realtimeInput:{audio:{mimeType:'audio/pcm;rate=16000',data:btoa(String.fromCharCode(...new Uint8Array(data)))}}});
    };
  }
  connect().catch(fail);
  return close;
}
