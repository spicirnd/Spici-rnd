const phrases = {
  stop: ['stop','cancel','ఆపు','రద్దు','रुको','बंद करो','रद्द करो'],
  mute: ['mute','మ్యూట్','म्यूट'],
  unmute: ['unmute','అన్‌మ్యూట్','अनम्यूट'],
  pause: ['pause','పాజ్','रोक दो'],
  resume: ['resume','కొనసాగించు','जारी रखो'],
  clear: ['clear chat','చాట్ క్లియర్','चैट साफ करो'],
  language: ['change language','భాష మార్చు','भाषा बदलो'],
  mode: ['switch mode','మోడ్ మార్చు','मोड बदलो'],
  en: ['english','ఇంగ్లీష్','अंग्रेजी'],
  te: ['telugu','తెలుగు','तेलुगु'],
  hi: ['hindi','హిందీ','हिंदी'],
  guide: ['guide','guide mode','గైడ్','गाइड'],
  dry: ['dry run','dry-run','preview'],
  drive: ['drive','drive mode'],
  background: ['background','background mode'],
  theme: ['change theme','switch theme'],
  screen: ['share screen','screen preview'],
  whatsapp: ['open whatsapp','వాట్సాప్ తెరువు','व्हाट्सएप खोलो'],
  compose: ['draft message','whatsapp draft','వాట్సాప్ సందేశం','व्हाट्सएप संदेश']
};
const matches = new Map(Object.entries(phrases).flatMap(([id, words]) => words.map(word => [word,id])));
export function localCommands(allowed) {
  return Object.fromEntries([...matches].filter(([,id])=>allowed.includes(id)));
}
export function intent(text) {
  return matches.get(text.trim().toLowerCase().replace(/[.!?।]+$/u,'').trim()) || 'chat';
}

export function internationalNumber(value) {
  if (typeof value !== 'string' || value.length>32) return '';
  const digits = value.trim().replace(/[ ()-]/g,'').replace(/^\+/,'');
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : '';
}

// Only display the voice route's public reply fields. No tool input comes from this stream.
export async function converse(message, history, language, signal, update) {
  const response = await fetch('/api/voice/chat?stream=1',{
    method:'POST', headers:{'Content-Type':'application/json',Accept:'text/event-stream'},
    body:JSON.stringify({message,history,language,preferredLanguage:language}),signal
  });
  let clauses = 0;
  for await (const [type,data] of events(response,signal)) {
    if (type === 'done' && typeof data.reply === 'string' && data.reply.trim()) return data.reply.slice(0,8000);
    if (type === 'clause' && typeof data.text === 'string') update(++clauses);
  }
}

async function* events(response,signal) {
  if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) throw Error();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done || signal.aborted) throw Error();
      buffer = (buffer + value).replace(/\r\n/g,'\n');
      if (buffer.length > 262144) throw Error();
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const event = buffer.slice(0,index);
        buffer = buffer.slice(index+2);
        const type = event.match(/^event: *(clause|done|step|status|error)$/m)?.[1];
        if (!type) continue;
        const data = JSON.parse(event.match(/^data: *(.*)$/m)?.[1]);
        if (type === 'error') throw Error();
        yield [type,data];
      }
    }
  } finally { await reader.cancel().catch(()=>{}); }
}

const operations = new Set(['theme','screen','whatsapp']);
export async function assist(body,signal,progress) {
  const response = await fetch('/api/fly-high/assist',{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'text/event-stream'},
    body:JSON.stringify(body),signal,redirect:'error',cache:'no-store'
  });
  const steps = [];
  for await (const [type,data] of events(response,signal)) {
    if (type === 'status') progress('Processing…');
    if (type === 'step') {
      if (body.kind !== 'plan' || !operations.has(data.action) || steps.length>=5) throw Error();
      steps.push(data.action);
      progress('Preview · '+steps.join(' → '));
    }
    if (type === 'done') {
      const {text,box} = data;
      if (typeof text !== 'string' || !text.trim() || text.length>800 || !Array.isArray(box)) throw Error();
      if (box.length && (body.kind!=='locate' || box.length!==4 ||
          !box.every(n=>Number.isInteger(n) && n>=0 && n<=1000) || box[0]>=box[2] || box[1]>=box[3])) throw Error();
      return {text,steps,box};
    }
  }
}
export function plan(text) {
  if (typeof text !== 'string' || text.length > 800) return [];
  const actions = text.split(/\s+(?:then|తర్వాత|फिर)\s+/iu).map(intent);
  return actions.length <= 5 && actions.every(action=>operations.has(action)) ? actions : [];
}

// Same-origin MCP only. The tool may confirm the local plan, never expand it.
export async function connectPlanner(signal) {
  const protocolVersion='2025-06-18';
  let sequence=0;
  async function rpc(method,params,abort=signal) {
    const id = method==='notifications/initialized' ? undefined : ++sequence;
    const response=await fetch('/api/fly-high/mcp',{
      method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal:abort,
      headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',
        'MCP-Protocol-Version':protocolVersion},
      body:JSON.stringify({jsonrpc:'2.0',id,method,params})
    });
    if (abort.aborted || !response.ok) throw Error();
    if (id===undefined && response.status===202) return;
    const message=await response.json();
    if (message.jsonrpc!=='2.0' || message.id!==id || message.error || !message.result) throw Error();
    return message.result;
  }
  const hello=await rpc('initialize',{protocolVersion,capabilities:{},clientInfo:{name:'Spici Fly High',version:'0.2.0'}});
  if (hello.protocolVersion!==protocolVersion || !hello.capabilities?.tools) throw Error();
  await rpc('notifications/initialized',{});
  const {tools}=await rpc('tools/list',{});
  const name='preview_actions';
  if (!tools.some(t=>t.name===name && t.annotations?.readOnlyHint===true)) throw Error();
  return async (command,abort)=>{
    const local=plan(command);
    if (signal.aborted || abort.aborted || !local.length) throw Error();
    const result=await rpc('tools/call',{name,arguments:{command}},abort);
    if (signal.aborted || abort.aborted || result.isError || result.content?.length!==1 || result.content[0].type!=='text') throw Error();
    const {steps}=JSON.parse(result.content[0].text);
    if (JSON.stringify(steps)!==JSON.stringify(local)) throw Error();
    return local;
  };
}
