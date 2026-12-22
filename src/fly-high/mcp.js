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
  if (!/^https:\/\/[^/]+$/.test(origin) || req.get('origin') !== origin ||
      req.get('host') !== origin.slice(8) || !req.secure) return res.sendStatus(403);
  if (req.method !== 'POST') return res.set('Allow','POST').sendStatus(405);
  if (!req.is('application/json')) return res.sendStatus(415);
  const protocol = req.get('mcp-protocol-version');
  if (protocol && protocol !== version) return res.sendStatus(400);
  res.set('Cache-Control','no-store');
  next();
}
async function handle(req,res) {
  const {jsonrpc,id,method,params} = req.body || {};
  const validId = Number.isSafeInteger(id) || (typeof id === 'string' && id.length <= 128);
  const reply = payload=>res.json({jsonrpc:'2.0',id:validId?id:null,...payload});
  const fail = (code,message)=>reply({error:{code,message}});
  if (jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600,'Invalid request');
  if (id === undefined) return res.status(202).end();
  if (!validId) return fail(-32600,'Invalid request');
  if (method === 'initialize') return reply({result:{protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:'spici-fly-high',version:'0.1.0'}}});
  if (method === 'ping') return reply({result:{}});
  if (method === 'tools/list') return reply({result:{tools:[tool]}});
  if (method !== 'tools/call') return fail(-32601,'Unknown method');
  const args = params?.arguments;
  if (params?.name !== tool.name || typeof args?.command !== 'string' ||
      args.command.length > 800 || Object.keys(args).length !== 1) return fail(-32602,'Invalid tool input');
  try {
    const {plan} = await import('../../public/fly-high/core.mjs');
    const steps = plan(args.command);
    return reply({result:{isError:!steps.length,content:[{type:'text',text:JSON.stringify({steps})}]}});
  } catch { return fail(-32603,'Planner unavailable'); }
}
module.exports = {guard,handle};
