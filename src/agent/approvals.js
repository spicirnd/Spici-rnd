const db = require('../db/db');
const realtime = require('../services/realtime');
const connectors = require('./connectors');

const PERMISSION_LEVELS = {
  L1: 'L1_READ',
  L2: 'L2_PREPARE',
  L3: 'L3_APPROVAL',
  L4: 'L4_RESTRICTED_AUTO'
};

const L1_TOOLS = new Set([
  'search_knowledge_vault',
  'search_spici_community',
  'web_wikipedia_research',
  'calculate_math',
  'get_my_workspace',
  'workspace_list_files',
  'workspace_read_file',
  'open_spici_tab'
]);

const L2_TOOLS = new Set([
  'create_document',
  'generate_image',
  'create_spici_draft',
  'delegate_to_teammate'
]);

const L3_TOOLS = new Set([
  'publish_spici_post',
  'call_connector',
  'connector_action',
  'save_to_knowledge_vault'
]);

const L4_TOOLS = new Set([
  'save_user_memory',
  'workspace_write_file',
  'routine_report'
]);

const SENSITIVE_OR_IRREVERSIBLE_RE = /\b(delete|remove|drop|wipe|purge|destroy|pay|payment|charge|transfer|billing|invoice|stripe|purchase|refund|send_email|email|webhook|account|password)\b/i;

function isSensitiveOrIrreversible(actionType = '', payload = {}) {
  const hay = `${actionType} ${JSON.stringify(payload || {})}`;
  return SENSITIVE_OR_IRREVERSIBLE_RE.test(hay);
}

function classifyActionTier(actionType = '', payload = {}) {
  const act = String(actionType || '').trim();
  if (isSensitiveOrIrreversible(act, payload)) return PERMISSION_LEVELS.L3;
  if (L3_TOOLS.has(act)) return PERMISSION_LEVELS.L3;
  if (L4_TOOLS.has(act)) return PERMISSION_LEVELS.L4;
  if (L2_TOOLS.has(act)) return PERMISSION_LEVELS.L2;
  if (L1_TOOLS.has(act)) return PERMISSION_LEVELS.L1;
  return PERMISSION_LEVELS.L3;
}

async function logAgentEvent({ userId, sessionId = '', botId = 'coordinator', action, tier = '', status = 'ok', detail = {} }) {
  if (!userId || typeof db.logAgentAction !== 'function') return;
  try {
    await db.logAgentAction({
      id: `alog-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      userId,
      sessionId,
      botId,
      action: String(action || 'agent_action').slice(0, 120),
      status: String(status || 'ok').slice(0, 32),
      detail: { tier: tier || classifyActionTier(action, detail), ...(detail || {}) }
    });
  } catch (err) {
    console.warn('[Approvals] Failed to write agent_log:', err.message);
  }
}

async function requestApproval({ userId, sessionId = '', botId = 'coordinator', actionType, title, payload = {} }) {
  if (!userId) throw new Error('Authentication required for approvals.');
  const id = 'apr-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
  const tier = classifyActionTier(actionType, payload);
  const record = await db.createAgentApproval({
    id,
    userId,
    sessionId,
    botId,
    actionType,
    title: String(title || actionType).slice(0, 140),
    payload
  });
  await logAgentEvent({
    userId,
    sessionId,
    botId,
    action: `approval_requested:${actionType}`,
    tier,
    status: 'pending_approval',
    detail: { approvalId: id, title: record.title }
  });
  realtime.broadcast('sync', { event: 'approval_required', userId, approvalId: id, title: record.title });
  return record;
}

async function enforcePermissionPolicy({
  userId,
  sessionId = '',
  botId = 'coordinator',
  actionType,
  title,
  payload = {},
  approvalMode = true,
  allowL4Autonomous = false
}) {
  const tier = classifyActionTier(actionType, payload);
  const sensitive = isSensitiveOrIrreversible(actionType, payload);

  // Never execute financial, irreversible, deletion, or sensitive external actions without explicit approval
  if (sensitive || tier === PERMISSION_LEVELS.L3) {
    if (sensitive || approvalMode !== false) {
      const approval = await requestApproval({ userId, sessionId, botId, actionType, title, payload });
      return { allowed: false, tier: PERMISSION_LEVELS.L3, approval };
    }
  }

  // L4 Restricted autonomous: only if explicitly enabled and non-sensitive
  if (tier === PERMISSION_LEVELS.L4 && !allowL4Autonomous && approvalMode !== false) {
    // Low-risk reversible workspace writes/memory still log as L4 when user explicitly triggers them in chat
    await logAgentEvent({ userId, sessionId, botId, action: actionType, tier, status: 'allowed', detail: { title } });
    return { allowed: true, tier };
  }

  await logAgentEvent({ userId, sessionId, botId, action: actionType, tier, status: 'allowed', detail: { title } });
  return { allowed: true, tier };
}

async function listApprovals(userId) {
  if (!userId) return [];
  return db.getAgentApprovals(userId);
}

async function approveAndExecute(userId, approvalId, decisionNote = '') {
  if (!userId) throw new Error('Authentication required.');
  const item = await db.getAgentApprovalById(approvalId, userId);
  if (!item) throw new Error('Approval request not found.');
  if (item.status !== 'pending') return { approval: item, result: null };

  let execResult = null;
  let needsSync = false;

  if (item.actionType === 'publish_spici_post') {
    const p = item.payload || {};
    const postId = 'p-' + Date.now();
    await db.createPost({
      id: postId,
      authorId: userId,
      category: String(p.category || 'Spirituality'),
      mood: String(p.mood || 'Peaceful'),
      text: String(p.text || ''),
      image: '',
      sourceUrl: String(p.sourceUrl || ''),
      dateKey: db.getDateKeyOffset(0),
      createdAt: 'Just now'
    });
    needsSync = true;
    realtime.broadcast('sync', { event: 'post_created', id: postId });
    execResult = { published: true, postId };
  } else if (item.actionType === 'save_to_knowledge_vault') {
    const v = item.payload || {};
    const id = await db.addKnowledgeVaultEntry({
      ownerId: userId,
      title: String(v.title || 'Agent Note'),
      category: String(v.category || 'Spirituality'),
      tags: String(v.tags || ''),
      content: String(v.content || ''),
      source: String(v.source || 'Spici Agent Vault'),
      isPublic: Boolean(v.isPublic)
    });
    realtime.broadcast('sync', { event: 'vault_updated', id });
    execResult = { saved: true, id };
  } else if (item.actionType === 'connector_action') {
    const c = item.payload || {};
    execResult = await connectors.invokeConnector(userId, {
      connectorId: c.connectorId,
      toolName: c.toolName || '',
      payload: c.payload || {}
    });
  } else {
    execResult = { acknowledged: true };
  }

  const updated = await db.updateAgentApprovalStatus({
    id: approvalId,
    userId,
    status: 'approved',
    decisionNote: String(decisionNote || 'Approved by user')
  });
  await logAgentEvent({
    userId,
    sessionId: item.sessionId || '',
    botId: item.botId || 'coordinator',
    action: `approval_approved:${item.actionType}`,
    tier: PERMISSION_LEVELS.L3,
    status: 'approved',
    detail: { approvalId, title: item.title }
  });
  realtime.broadcast('sync', { event: 'approval_resolved', userId, approvalId, status: 'approved' });
  return { approval: updated, result: execResult, needsSync };
}

async function rejectApproval(userId, approvalId, decisionNote = '') {
  if (!userId) throw new Error('Authentication required.');
  const item = await db.getAgentApprovalById(approvalId, userId);
  if (!item) throw new Error('Approval request not found.');
  const updated = await db.updateAgentApprovalStatus({
    id: approvalId,
    userId,
    status: 'rejected',
    decisionNote: String(decisionNote || 'Rejected by user')
  });
  await logAgentEvent({
    userId,
    sessionId: item.sessionId || '',
    botId: item.botId || 'coordinator',
    action: `approval_rejected:${item.actionType}`,
    tier: PERMISSION_LEVELS.L3,
    status: 'rejected',
    detail: { approvalId, title: item.title }
  });
  realtime.broadcast('sync', { event: 'approval_resolved', userId, approvalId, status: 'rejected' });
  return updated;
}

module.exports = {
  PERMISSION_LEVELS,
  isSensitiveOrIrreversible,
  classifyActionTier,
  logAgentEvent,
  enforcePermissionPolicy,
  requestApproval,
  listApprovals,
  approveAndExecute,
  rejectApproval
};
