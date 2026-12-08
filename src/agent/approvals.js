const db = require('../db/db');
const realtime = require('../services/realtime');
const connectors = require('./connectors');

async function requestApproval({ userId, sessionId = '', botId = 'coordinator', actionType, title, payload = {} }) {
  if (!userId) throw new Error('Authentication required for approvals.');
  const id = 'apr-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
  const record = await db.createAgentApproval({
    id,
    userId,
    sessionId,
    botId,
    actionType,
    title: String(title || actionType).slice(0, 140),
    payload
  });
  realtime.broadcast('sync', { event: 'approval_required', userId, approvalId: id, title: record.title });
  return record;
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
  realtime.broadcast('sync', { event: 'approval_resolved', userId, approvalId, status: 'rejected' });
  return updated;
}

module.exports = {
  requestApproval,
  listApprovals,
  approveAndExecute,
  rejectApproval
};
