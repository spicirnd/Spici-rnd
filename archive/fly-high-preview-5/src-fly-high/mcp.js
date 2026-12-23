'use strict';
// Stateless, same-origin Streamable HTTP. Never passes commands to a device.
const version = '2025-06-18';
const tool = {
  name:'preview_actions', description:'Preview supported Fly High steps without executing them.',
  inputSchema:{type:'object',properties:{command:{type:'string',maxLength:800}},required:['command'],additionalProperties:false},
  annotations:{readOnlyHint:true}
};
function guard(req,res,next) {
  const origin = process.env.FLY_HIGH_MCP_ORIGIN;
  if (!origin) return res.sendStatus(404);
  const host = req.get('host');
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin) || req.get('origin') !== origin ||
      typeof host !== 'string' || host.toLowerCase() !== origin.slice(8).toLowerCase() || !req.secure) return res.sendStatus(403);
  if (req.method !== 'POST') return res.set('Allow','POST').sendStatus(405);
  if (!req.is('application/json')) return res.sendStatus(415);
  const protocol = req.get('mcp-protocol-version');
  if (protocol && protocol !== version) return res.sendStatus(400);
  res.set('Cache-Control','no-store');
  next();
}
async function dispatch(message,ready=true) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}};
  }
  const {jsonrpc,id,method,params} = message;
  const validId = Number.isSafeInteger(id) || (typeof id === 'string' && id.length <= 128);
  const reply = payload=>({jsonrpc:'2.0',id:validId?id:null,...payload});
  const fail = (code,message)=>reply({error:{code,message}});
  if (jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600,'Invalid request');
  if (params !== undefined && (!params || typeof params !== 'object' || Array.isArray(params))) return fail(-32602,'Invalid params');
  if (id === undefined) return null;
  if (!validId) return fail(-32600,'Invalid request');
  if (method === 'initialize') {
    if (params?.protocolVersion !== undefined && (typeof params.protocolVersion !== 'string' || params.protocolVersion.length > 32)) {
      return fail(-32602,'Invalid params');
    }
    return reply({result:{protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:'spici-fly-high',version:'0.2.0'}}});
  }
  if (method === 'ping') return reply({result:{}});
  if (!ready) return fail(-32002,'Initialize first');
  if (method === 'tools/list') return reply({result:{tools:[tool]}});
  if (method !== 'tools/call') return fail(-32601,'Unknown method');
  const keys = params ? Object.keys(params) : [];
  const args = params?.arguments;
  if (!keys.every(k=>k==='name' || k==='arguments') || params?.name !== tool.name ||
      !args || typeof args !== 'object' || Array.isArray(args) ||
      typeof args.command !== 'string' || args.command.length > 800 ||
      args.command.includes('\0') || Object.keys(args).length !== 1) return fail(-32602,'Invalid tool input');
  try {
    const {plan} = await import('../../public/fly-high/core.mjs');
    const steps = plan(args.command);
    return reply({result:{isError:!steps.length,content:[{type:'text',text:JSON.stringify({steps})}]}});
  } catch { return fail(-32603,'Planner unavailable'); }
}
async function handle(req,res) {
  const response = await dispatch(req.body);
  return response ? res.json(response) : res.status(202).end();
}

// Local editor transport. No server, account access or device actions.
async function stdio() {
  const {once} = require('node:events');
  let pending = '', initialized = false;
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    pending += chunk;
    let end;
    while ((end=pending.indexOf('\n'))!==-1) {
      if (end>65536) throw Error();
      const line=pending.slice(0,end);
      pending=pending.slice(end+1);
      let result;
      try {
        const message=JSON.parse(line);
        result=await dispatch(message,initialized);
        if (message?.method==='initialize' && result?.result) initialized=true;
      } catch {
        result={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};
      }
      if (result && !process.stdout.write(JSON.stringify(result)+'\n')) await once(process.stdout,'drain');
    }
    if (pending.length>65536) throw Error();
  }
}
if (require.main===module) stdio().catch(()=>{process.exitCode=1;});
module.exports = {guard,handle,dispatch};
