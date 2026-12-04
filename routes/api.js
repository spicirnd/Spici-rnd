const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const realtime = require('../realtime');
const spiciBot = require('../spiciBot');
const spiciAgent = require('../spiciAgent');

const router = express.Router();

async function requireAuth(req, res, next) {
  let user;
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    user = await db.findByUuid(req.session.userUuid);
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ success: false, error: 'Authentication check failed.' });
  }
  if (!user || !user.is_active) {
    req.session.userUuid = null;
    return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
  }
  req.currentUser = user;
  return next();
}

function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (!['admin', 'founder'].includes(req.currentUser.role) && req.currentUser.uuid !== 'shiva_spici') {
      return res.status(403).json({ success: false, error: 'Founder admin access required.' });
    }
    return next();
  });
}

async function sendSnapshot(res, userUuid, extra = {}, status = 200) {
  return res.status(status).json({
    success: true,
    ...extra,
    state: await db.getFullStateSnapshot(userUuid || null)
  });
}

// ── Real-Time SSE Stream ────────────────────────────────────────────────────
router.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);
  realtime.addClient(res);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
  });
});

// ── Health & Runtime Diagnostics (No secrets exposed) ───────────────────────
router.get('/health', (req, res) => {
  return res.json({
    ok: true,
    db: db.isCloud ? 'postgres' : 'sqlite',
    aiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    fallbackProviderConfigured: Boolean(process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY),
    customGeminiBaseUrl: Boolean(process.env.GEMINI_BASE_URL),
    render: Boolean(process.env.RENDER),
    serverTime: new Date().toISOString()
  });
});

// ── Full State Snapshot ─────────────────────────────────────────────────────
router.get('/state', async (req, res) => {
  try {
    const userUuid = (req.session && req.session.userUuid) || null;
    const user = userUuid ? await db.findByUuid(userUuid) : null;
    return res.json({
      success: true,
      currentUser: user ? db.formatUserForClient(user, true) : null,
      state: await db.getFullStateSnapshot(user ? user.uuid : null)
    });
  } catch (err) {
    console.error('State snapshot error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load state snapshot.' });
  }
});

// ── Database Management Overview (masks raw bcrypt hash; private fields require Founder session in prod)
router.get('/db/overview', async (req, res) => {
  try {
    const userUuid = (req.session && req.session.userUuid) || null;
    const viewer = userUuid ? await db.findByUuid(userUuid) : null;
    const isProd = Boolean(process.env.RENDER || process.env.NODE_ENV === 'production');
    const includePrivate = !isProd || Boolean(viewer && ['admin', 'founder'].includes(viewer.role));
    return res.json({
      success: true,
      ...(await db.getDbOverview(includePrivate)),
      liveClients: realtime.getClientCount(),
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    console.error('DB overview error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load database overview.' });
  }
});

// Founder-only downloadable JSON snapshot (all user profiles, posts, media URLs, follow graphs)
router.get('/admin/backup', requireAdmin, async (req, res) => {
  try {
    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.currentUser.username,
      overview: await db.getDbOverview(true),
      snapshot: await db.getFullStateSnapshot(req.currentUser.uuid)
    };
    res.setHeader('Content-Disposition', `attachment; filename="spici-backup-${Date.now()}.json"`);
    return res.json(payload);
  } catch (err) {
    console.error('Admin backup error:', err);
    return res.status(500).json({ success: false, error: 'Failed to export database backup.' });
  }
});

// ── Media Upload (Images & Videos shared across all users) ──────────────────
router.post('/upload', requireAuth, async (req, res) => {
  try {
    const dataUrl = String(req.body.dataUrl || '').trim();
    const match = dataUrl.match(/^data:(image|video)\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ success: false, error: 'Invalid image or video upload format.' });
    }
    const kind = match[1].toLowerCase();
    const rawExt = match[2].toLowerCase().replace(/[^a-z0-9]/g, '');
    const extMap = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', mp4: 'mp4', webm: 'webm', quicktime: 'mov', ogg: 'ogg' };
    const ext = extMap[rawExt] || (kind === 'video' ? 'mp4' : 'png');
    const buf = Buffer.from(match[3], 'base64');
    if (!buf.length || buf.length > 35 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: 'File must be under 35 MB.' });
    }
    const uploadsDir = path.join(__dirname, '..', 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const filename = `${kind}-${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;
    fs.writeFileSync(path.join(uploadsDir, filename), buf);
    return res.status(201).json({ success: true, url: `/uploads/${filename}`, kind });
  } catch (err) {
    console.error('Upload media error:', err);
    return res.status(500).json({ success: false, error: 'Failed to upload media.' });
  }
});

// ── Posts CRUD ──────────────────────────────────────────────────────────────
router.post('/posts', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, error: 'Post text cannot be empty.' });
    }
    const id = String(req.body.id || ('post-' + Date.now()));
    const category = String(req.body.category || 'Spirituality');
    const mood = String(req.body.mood || 'Peaceful');
    const image = String(req.body.image || '');
    const sourceUrl = String(req.body.sourceUrl || '');
    await db.createPost({
      id,
      authorId: req.currentUser.uuid,
      category,
      mood,
      text,
      image,
      sourceUrl,
      plainSummary: String(req.body.plainSummary || ''),
      dateKey: db.getDateKeyOffset(0),
      createdAt: 'Today • Just now'
    });
    if (spiciBot.hasSpiciMention(text)) {
      const aiText = await spiciAgent.runQuickSpiciMention({
        text,
        category,
        user: req.currentUser,
        post: { id, text, category, mood, sourceUrl, image, comments: [] }
      });
      await db.addPostComment(id, {
        id: 'c-ai-' + Date.now(),
        authorId: 'spici_ai',
        text: aiText,
        time: 'Spici AI • Just now'
      }, false);
    }
    realtime.broadcast('sync', { event: 'post_created', postId: id, by: req.currentUser.username });
    return await sendSnapshot(res, req.currentUser.uuid, { postId: id }, 201);
  } catch (err) {
    console.error('Create post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish post.' });
  }
});

// Guest / Live @SPICI mention preview endpoint (responds only when @SPICI is tagged)
router.post('/spici/ask', async (req, res) => {
  const text = String(req.body.text || '').trim();
  const category = String(req.body.category || 'Spirituality');
  if (!text) return res.status(400).json({ success: false, error: 'Prompt text is required.' });
  if (!spiciBot.hasSpiciMention(text)) {
    return res.json({ success: true, triggered: false, reply: null });
  }
  const reply = await spiciAgent.runQuickSpiciMention({ text, category });
  return res.json({
    success: true,
    triggered: true,
    reply
  });
});

// ── Spici LangGraph AI Agent Routes (Authenticated Post-Login Agent) ─────────
router.get('/agent/bootstrap', requireAuth, async (req, res) => {
  try {
    const [sessions, memory, vault] = await Promise.all([
      db.getAgentSessions(req.currentUser.uuid),
      db.getUserMemories(req.currentUser.uuid),
      db.getKnowledgeVault(req.currentUser.uuid)
    ]);
    return res.json({
      success: true,
      models: spiciAgent.MODEL_CATALOG,
      defaultModel: 'auto',
      sessions,
      memory,
      vault
    });
  } catch (err) {
    console.error('Agent bootstrap error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load AI agent workspace.' });
  }
});

router.post('/agent/chat', requireAuth, async (req, res) => {
  try {
    const message = String(req.body.message || '').trim();
    const media = req.body.media || null;
    if (!message && !media) {
      return res.status(400).json({ success: false, error: 'Message or media is required.' });
    }
    const result = await spiciAgent.runSpiciAgent({
      user: req.currentUser,
      sessionId: req.body.sessionId || null,
      message,
      history: Array.isArray(req.body.history) ? req.body.history : [],
      media,
      modelMode: String(req.body.modelMode || 'auto'),
      styleRule: String(req.body.styleRule || ''),
      tempMode: Boolean(req.body.tempMode),
      postContext: req.body.postContext || null,
      customApiKey: String(req.body.customApiKey || ''),
      networkProfile: req.body.networkProfile || null
    });
    const [sessions, memory, vault] = await Promise.all([
      db.getAgentSessions(req.currentUser.uuid),
      db.getUserMemories(req.currentUser.uuid),
      db.getKnowledgeVault(req.currentUser.uuid)
    ]);
    const payload = {
      success: true,
      ...result,
      sessions,
      memory,
      vault
    };
    if (result.needsSync) {
      payload.state = await db.getFullStateSnapshot(req.currentUser.uuid);
    }
    return res.json(payload);
  } catch (err) {
    console.error('Agent chat error:', err);
    return res.status(500).json({ success: false, error: 'Spici AI Agent encountered an error.' });
  }
});

router.post('/agent/chat/stream', requireAuth, async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const sendEvent = (event, data) => {
    try {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    } catch {}
  };

  // Prevent reverse proxies (Render / Cloudflare) or mobile carriers from closing idle SSE streams
  const streamHeartbeat = setInterval(() => {
    try {
      if (!res.writableEnded) res.write(': keepalive\n\n');
    } catch {
      clearInterval(streamHeartbeat);
    }
  }, 5000);
  req.on('close', () => clearInterval(streamHeartbeat));

  try {
    const message = String(req.body.message || '').trim();
    const media = req.body.media || null;
    if (!message && !media) {
      sendEvent('error', { error: 'Message or media is required.' });
      return res.end();
    }
    sendEvent('progress', { type: 'start', label: 'Connecting to Spici AI...' });
    const result = await spiciAgent.runSpiciAgent({
      user: req.currentUser,
      sessionId: req.body.sessionId || null,
      message,
      history: Array.isArray(req.body.history) ? req.body.history : [],
      media,
      modelMode: String(req.body.modelMode || 'auto'),
      styleRule: String(req.body.styleRule || ''),
      tempMode: Boolean(req.body.tempMode),
      postContext: req.body.postContext || null,
      customApiKey: String(req.body.customApiKey || ''),
      networkProfile: req.body.networkProfile || null,
      onProgress: (ev) => sendEvent('progress', ev)
    });
    const [sessions, memory, vault] = await Promise.all([
      db.getAgentSessions(req.currentUser.uuid),
      db.getUserMemories(req.currentUser.uuid),
      db.getKnowledgeVault(req.currentUser.uuid)
    ]);
    const payload = {
      success: true,
      ...result,
      sessions,
      memory,
      vault
    };
    if (result.needsSync) {
      payload.state = await db.getFullStateSnapshot(req.currentUser.uuid);
    }
    sendEvent('done', payload);
    if (!res.writableEnded) res.end();
    return;
  } catch (err) {
    console.error('Agent stream error:', err);
    sendEvent('error', { error: err.message || 'Spici AI failed.' });
    if (!res.writableEnded) res.end();
    return;
  } finally {
    clearInterval(streamHeartbeat);
  }
});

router.post('/agent/guest-chat', async (req, res) => {
  try {
    const message = String(req.body.message || '').trim();
    const media = req.body.media || null;
    if (!message && !media) {
      return res.status(400).json({ success: false, error: 'Message or media is required.' });
    }
    const result = await spiciAgent.runSpiciAgent({
      user: null,
      sessionId: null,
      message,
      history: Array.isArray(req.body.history) ? req.body.history : [],
      media,
      modelMode: String(req.body.modelMode || 'auto'),
      styleRule: String(req.body.styleRule || ''),
      tempMode: true,
      postContext: null,
      customApiKey: String(req.body.customApiKey || ''),
      networkProfile: req.body.networkProfile || null
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('Agent guest chat error:', err);
    return res.status(500).json({ success: false, error: 'Spici AI Agent encountered an error.' });
  }
});

router.get('/agent/sessions', requireAuth, async (req, res) => {
  try {
    const sessions = await db.getAgentSessions(req.currentUser.uuid);
    return res.json({ success: true, sessions });
  } catch (err) {
    console.error('Get agent sessions error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load sessions.' });
  }
});

router.post('/agent/sessions', requireAuth, async (req, res) => {
  try {
    const id = String(req.body.id || ('bs-' + Date.now())).trim();
    const title = String(req.body.title || 'New Chat').trim().slice(0, 64) || 'New Chat';
    const messages = Array.isArray(req.body.messages)
      ? req.body.messages.filter((m) => m && m.text && !m.statusText)
      : [];
    const session = await db.saveAgentSession({
      id,
      userId: req.currentUser.uuid,
      title,
      messages,
      modelMode: String(req.body.modelMode || 'auto'),
      updatedLabel: String(req.body.updatedLabel || 'Just now')
    });
    const sessions = await db.getAgentSessions(req.currentUser.uuid);
    return res.json({ success: true, session, sessions });
  } catch (err) {
    console.error('Save agent session error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save session.' });
  }
});

router.delete('/agent/sessions/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteAgentSession(req.params.id, req.currentUser.uuid);
    const sessions = await db.getAgentSessions(req.currentUser.uuid);
    return res.json({ success: true, sessions });
  } catch (err) {
    console.error('Delete agent session error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete session.' });
  }
});

router.post('/agent/vault', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const content = String(req.body.content || '').trim();
    if (!title || !content) {
      return res.status(400).json({ success: false, error: 'Title and content are required.' });
    }
    const isAdmin = ['admin', 'founder'].includes(req.currentUser.role) || req.currentUser.uuid === 'shiva_spici';
    const id = await db.addKnowledgeVaultEntry({
      ownerId: req.currentUser.uuid,
      title,
      category: String(req.body.category || 'Spirituality'),
      tags: String(req.body.tags || ''),
      content,
      source: String(req.body.source || `Vault • @${req.currentUser.username}`),
      isPublic: isAdmin || Boolean(req.body.isPublic)
    });
    realtime.broadcast('sync', { event: 'vault_updated', id });
    const vault = await db.getKnowledgeVault(req.currentUser.uuid);
    return res.status(201).json({ success: true, id, vault });
  } catch (err) {
    console.error('Add vault error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add vault entry.' });
  }
});

router.delete('/agent/vault/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = ['admin', 'founder'].includes(req.currentUser.role) || req.currentUser.uuid === 'shiva_spici';
    const ok = await db.deleteKnowledgeVaultEntry(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) return res.status(403).json({ success: false, error: 'Not authorized to remove this vault note.' });
    const vault = await db.getKnowledgeVault(req.currentUser.uuid);
    return res.json({ success: true, vault });
  } catch (err) {
    console.error('Delete vault error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete vault entry.' });
  }
});

router.delete('/agent/memory/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteUserMemory(req.params.id, req.currentUser.uuid);
    const memory = await db.getUserMemories(req.currentUser.uuid);
    return res.json({ success: true, memory });
  } catch (err) {
    console.error('Delete memory error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete memory.' });
  }
});

router.post('/posts/:id/ask-spici', requireAuth, async (req, res) => {
  try {
    const snap = await db.getFullStateSnapshot(req.currentUser.uuid);
    const post = (snap.posts || []).find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });
    const promptText = String(req.body.prompt || post.text || '').trim();
    const aiText = await spiciAgent.runQuickSpiciMention({
      text: promptText,
      category: post.category,
      user: req.currentUser,
      post
    });
    const comments = await db.addPostComment(post.id, {
      id: 'c-ai-' + Date.now(),
      authorId: 'spici_ai',
      text: aiText,
      time: 'Spici AI • Just now'
    }, false);
    realtime.broadcast('sync', { event: 'post_commented', postId: post.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Post Ask Spici error:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate Spici reply.' });
  }
});

router.post('/posts/:id/archive', requireAuth, async (req, res) => {
  try {
    const result = await db.toggleArchivePost(req.params.id, req.currentUser.uuid);
    if (!result) {
      return res.status(403).json({ success: false, error: 'Not authorized to archive this post.' });
    }
    realtime.broadcast('sync', { event: 'post_archived', postId: req.params.id, archived: result.archived });
    return await sendSnapshot(res, req.currentUser.uuid, result);
  } catch (err) {
    console.error('Archive post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to archive post.' });
  }
});

router.put('/posts/:id', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, error: 'Post text cannot be empty.' });
    }
    const ok = await db.updatePost(req.params.id, req.currentUser.uuid, {
      text,
      sourceUrl: String(req.body.sourceUrl || '')
    });
    if (!ok) {
      return res.status(403).json({ success: false, error: 'Not authorized to edit this post.' });
    }
    realtime.broadcast('sync', { event: 'post_updated', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Update post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update post.' });
  }
});

router.delete('/posts/:id', requireAuth, async (req, res) => {
  try {
    const isAdmin = ['admin', 'founder'].includes(req.currentUser.role) || req.currentUser.uuid === 'shiva_spici';
    const ok = await db.deletePost(req.params.id, req.currentUser.uuid, isAdmin);
    if (!ok) {
      return res.status(403).json({ success: false, error: 'Not authorized to delete this post.' });
    }
    realtime.broadcast('sync', { event: 'post_deleted', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete post.' });
  }
});

router.post('/posts/:id/react', requireAuth, async (req, res) => {
  try {
    const reactType = String(req.body.type || 'resonates');
    if (!['resonates', 'insightful', 'curious'].includes(reactType)) {
      return res.status(400).json({ success: false, error: 'Invalid reaction type.' });
    }
    const reactions = await db.reactPost(req.params.id, req.currentUser.uuid, reactType);
    if (!reactions) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_reacted', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { reactions });
  } catch (err) {
    console.error('React post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to react to post.' });
  }
});

router.post('/posts/:id/save', requireAuth, async (req, res) => {
  try {
    const saved = await db.savePost(req.params.id, req.currentUser.uuid);
    if (saved === null) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_saved', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { saved });
  } catch (err) {
    console.error('Save post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save post.' });
  }
});

router.post('/posts/:id/comment', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
    const asAi = Boolean(req.body.asAi);
    const comment = {
      id: 'c-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      authorId: asAi ? 'spici_ai' : req.currentUser.uuid,
      text,
      time: asAi ? 'Spici AI • Just now' : 'Just now'
    };
    const comments = await db.addPostComment(req.params.id, comment, !asAi);
    if (!comments) return res.status(404).json({ success: false, error: 'Post not found.' });
    realtime.broadcast('sync', { event: 'post_commented', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Comment post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add comment.' });
  }
});

router.post('/posts/:id/report', requireAuth, async (req, res) => {
  try {
    await db.reportPost(req.params.id, req.currentUser.uuid);
    realtime.broadcast('sync', { event: 'post_reported', postId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Report post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to report post.' });
  }
});

// ── Drafts ──────────────────────────────────────────────────────────────────
router.post('/drafts', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Draft text is required.' });
    const id = 'draft-' + Date.now();
    await db.createDraft({
      id,
      authorId: req.currentUser.uuid,
      category: String(req.body.category || 'Spirituality'),
      mood: String(req.body.mood || 'Peaceful'),
      text,
      updatedAt: 'Just now'
    });
    realtime.broadcast('sync', { event: 'draft_saved', draftId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { draftId: id }, 201);
  } catch (err) {
    console.error('Create draft error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save draft.' });
  }
});

router.delete('/drafts/:id', requireAuth, async (req, res) => {
  try {
    await db.deleteDraft(req.params.id, req.currentUser.uuid);
    realtime.broadcast('sync', { event: 'draft_deleted', draftId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Delete draft error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete draft.' });
  }
});

router.post('/drafts/:id/publish', requireAuth, async (req, res) => {
  try {
    const postId = await db.publishDraft(req.params.id, req.currentUser.uuid);
    if (!postId) return res.status(404).json({ success: false, error: 'Draft not found.' });
    realtime.broadcast('sync', { event: 'draft_published', postId });
    return await sendSnapshot(res, req.currentUser.uuid, { postId });
  } catch (err) {
    console.error('Publish draft error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish draft.' });
  }
});

// ── Reels ───────────────────────────────────────────────────────────────────
router.post('/reels', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const caption = String(req.body.caption || '').trim();
    if (!title || !caption) return res.status(400).json({ success: false, error: 'Title and caption are required.' });
    const id = 'reel-' + Date.now();
    await db.createReel({
      id,
      authorId: req.currentUser.uuid,
      realm: String(req.body.realm || 'Spirituality'),
      mode: String(req.body.mode || 'visual'),
      title,
      caption,
      credit: String(req.body.credit || ''),
      image: String(req.body.image || ''),
      videoUrl: String(req.body.videoUrl || '')
    });
    realtime.broadcast('sync', { event: 'reel_created', reelId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { reelId: id }, 201);
  } catch (err) {
    console.error('Create reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create reel.' });
  }
});

router.post('/reels/:id/like', requireAuth, async (req, res) => {
  try {
    const likes = await db.likeReel(req.params.id, req.currentUser.uuid);
    if (!likes) return res.status(404).json({ success: false, error: 'Reel not found.' });
    realtime.broadcast('sync', { event: 'reel_liked', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Like reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to like reel.' });
  }
});

router.post('/reels/:id/comment', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
    const comments = await db.commentReel(req.params.id, {
      id: 'rc-' + Date.now(),
      authorId: req.currentUser.uuid,
      text,
      time: 'Just now'
    });
    if (!comments) return res.status(404).json({ success: false, error: 'Reel not found.' });
    realtime.broadcast('sync', { event: 'reel_commented', reelId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
  } catch (err) {
    console.error('Comment reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to add reel comment.' });
  }
});

// ── Stories & Highlights ────────────────────────────────────────────────────
router.post('/stories', requireAuth, async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Story text is required.' });
    const id = 'st-' + Date.now();
    await db.createStory({
      id,
      userId: req.currentUser.uuid,
      tag: String(req.body.tag || 'Spirituality'),
      text,
      image: String(req.body.image || ''),
      time: 'Just now'
    });
    realtime.broadcast('sync', { event: 'story_created', storyId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { storyId: id }, 201);
  } catch (err) {
    console.error('Create story error:', err);
    return res.status(500).json({ success: false, error: 'Failed to post story.' });
  }
});

router.post('/highlights', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const text = String(req.body.text || '').trim();
    if (!title || !text) return res.status(400).json({ success: false, error: 'Title and text are required.' });
    const id = 'hl-' + Date.now();
    await db.createHighlight({
      id,
      userId: req.currentUser.uuid,
      title,
      tag: String(req.body.tag || 'Highlight'),
      text,
      image: String(req.body.image || '')
    });
    realtime.broadcast('sync', { event: 'highlight_created', highlightId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { highlightId: id }, 201);
  } catch (err) {
    console.error('Create highlight error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create highlight.' });
  }
});

// ── Follow, Notifications & Mutual DMs ──────────────────────────────────────
router.post('/users/:id/follow', requireAuth, async (req, res) => {
  try {
    const result = await db.toggleFollow(req.currentUser.uuid, req.params.id);
    if (!result) return res.status(400).json({ success: false, error: 'Could not update follow status.' });
    realtime.broadcast('sync', { event: 'follow_toggled', target: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid, result);
  } catch (err) {
    console.error('Toggle follow error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update follow status.' });
  }
});

router.post('/notifications/read', requireAuth, async (req, res) => {
  try {
    await db.markNotificationsRead(req.currentUser.uuid);
    realtime.broadcast('sync', { event: 'notifications_read', uuid: req.currentUser.uuid });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Mark notifications error:', err);
    return res.status(500).json({ success: false, error: 'Failed to mark notifications read.' });
  }
});

router.post('/dms', requireAuth, async (req, res) => {
  try {
    const peerId = String(req.body.peerId || '').trim();
    const text = String(req.body.text || '').trim();
    if (!peerId || !text) return res.status(400).json({ success: false, error: 'Recipient and message text are required.' });
    const key = [req.currentUser.uuid, peerId].sort().join('::');
    const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    await db.sendDm(key, req.currentUser.uuid, text, timeLabel);
    realtime.broadcast('sync', { event: 'dm_sent', dmKey: key });
    return await sendSnapshot(res, req.currentUser.uuid, {}, 201);
  } catch (err) {
    console.error('Send DM error:', err);
    return res.status(500).json({ success: false, error: 'Failed to send message.' });
  }
});

// ── Queries, Blogs, Newsletter & Admin ──────────────────────────────────────
router.post('/queries', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim();
    const topic = String(req.body.topic || 'General').trim();
    const message = String(req.body.message || '').trim();
    if (!name || !email || !message) {
      return res.status(400).json({ success: false, error: 'Name, email, and message are required.' });
    }
    const id = 'q-' + Date.now();
    await db.createQuery({
      id,
      name,
      email,
      topic,
      message,
      createdAt: new Date().toLocaleDateString('en-IN')
    });
    realtime.broadcast('sync', { event: 'query_created', queryId: id });
    return await sendSnapshot(res, (req.session && req.session.userUuid) || null, { queryId: id }, 201);
  } catch (err) {
    console.error('Create query error:', err);
    return res.status(500).json({ success: false, error: 'Failed to submit query.' });
  }
});

router.post('/queries/:id/answer', requireAdmin, async (req, res) => {
  try {
    const answer = String(req.body.answer || '').trim();
    if (!answer) return res.status(400).json({ success: false, error: 'Answer text is required.' });
    const ok = await db.answerQuery(req.params.id, answer, new Date().toLocaleDateString('en-IN'));
    if (!ok) return res.status(404).json({ success: false, error: 'Query not found.' });
    realtime.broadcast('sync', { event: 'query_answered', queryId: req.params.id });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Answer query error:', err);
    return res.status(500).json({ success: false, error: 'Failed to answer query.' });
  }
});

router.post('/blogs', requireAuth, async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    const summary = String(req.body.summary || '').trim();
    const content = Array.isArray(req.body.content) ? req.body.content : [String(req.body.content || '').trim()].filter(Boolean);
    if (!title || !summary || !content.length) {
      return res.status(400).json({ success: false, error: 'Title, summary, and content are required.' });
    }
    const id = 'blog-' + Date.now();
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
    await db.createBlog({
      id,
      slug,
      title,
      category: String(req.body.category || 'Personal Journal'),
      author: req.currentUser.display_name,
      date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      readTime: String(req.body.readTime || '2 min'),
      image: String(req.body.image || 'visual:lotus'),
      likes: 1,
      likedBy: [req.currentUser.uuid],
      summary,
      excerpt: summary,
      content,
      references: Array.isArray(req.body.references) ? req.body.references : []
    });
    realtime.broadcast('sync', { event: 'blog_created', blogId: id });
    return await sendSnapshot(res, req.currentUser.uuid, { blogId: id }, 201);
  } catch (err) {
    console.error('Create blog error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish blog.' });
  }
});

router.post('/blogs/:id/like', async (req, res) => {
  try {
    const userUuid = (req.session && req.session.userUuid) || null;
    const likes = await db.likeBlog(req.params.id, userUuid);
    if (likes === null) return res.status(404).json({ success: false, error: 'Blog not found.' });
    realtime.broadcast('sync', { event: 'blog_liked', blogId: req.params.id });
    return await sendSnapshot(res, userUuid, { likes });
  } catch (err) {
    console.error('Like blog error:', err);
    return res.status(500).json({ success: false, error: 'Failed to like blog.' });
  }
});

router.post('/newsletter', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    await db.addNewsletterSubscriber(email);
    realtime.broadcast('sync', { event: 'newsletter_subscribed', email });
    return await sendSnapshot(res, (req.session && req.session.userUuid) || null);
  } catch (err) {
    console.error('Newsletter error:', err);
    return res.status(500).json({ success: false, error: 'Failed to subscribe to newsletter.' });
  }
});

router.post('/admin/feature-post', requireAdmin, async (req, res) => {
  try {
    const postId = String(req.body.postId || '').trim();
    if (!postId) return res.status(400).json({ success: false, error: 'postId is required.' });
    await db.setFeaturedPost(postId);
    realtime.broadcast('sync', { event: 'post_featured', postId });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Feature post error:', err);
    return res.status(500).json({ success: false, error: 'Failed to feature post.' });
  }
});

router.post('/admin/dismiss-report', requireAdmin, async (req, res) => {
  try {
    const reportId = String(req.body.reportId || '').trim();
    if (!reportId) return res.status(400).json({ success: false, error: 'reportId is required.' });
    await db.dismissReport(reportId);
    realtime.broadcast('sync', { event: 'report_dismissed', reportId });
    return await sendSnapshot(res, req.currentUser.uuid);
  } catch (err) {
    console.error('Dismiss report error:', err);
    return res.status(500).json({ success: false, error: 'Failed to dismiss report.' });
  }
});

module.exports = router;
