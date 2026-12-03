const express = require('express');
const db = require('../db');
const realtime = require('../realtime');
const spiciBot = require('../spiciBot');

const router = express.Router();

function requireAuth(req, res, next) {
  if (!req.session || !req.session.userUuid) {
    return res.status(401).json({ success: false, error: 'Please sign in first.' });
  }
  const user = db.findByUuid(req.session.userUuid);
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

function sendSnapshot(res, userUuid, extra = {}, status = 200) {
  return res.status(status).json({
    success: true,
    ...extra,
    state: db.getFullStateSnapshot(userUuid || null)
  });
}

// ── Real-Time SSE Stream ────────────────────────────────────────────────────
router.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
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

// ── Full State Snapshot ─────────────────────────────────────────────────────
router.get('/state', (req, res) => {
  const userUuid = (req.session && req.session.userUuid) || null;
  const user = userUuid ? db.findByUuid(userUuid) : null;
  return res.json({
    success: true,
    currentUser: user ? db.formatUserForClient(user, true) : null,
    state: db.getFullStateSnapshot(user ? user.uuid : null)
  });
});

// ── Database Management Overview (masks raw bcrypt hash; private fields require Founder session in prod)
router.get('/db/overview', (req, res) => {
  const userUuid = (req.session && req.session.userUuid) || null;
  const viewer = userUuid ? db.findByUuid(userUuid) : null;
  const isProd = Boolean(process.env.RENDER || process.env.NODE_ENV === 'production');
  const includePrivate = !isProd || Boolean(viewer && ['admin', 'founder'].includes(viewer.role));
  return res.json({
    success: true,
    ...db.getDbOverview(includePrivate),
    liveClients: realtime.getClientCount(),
    serverTime: new Date().toISOString()
  });
});

// Founder-only downloadable JSON snapshot (all user profiles, posts, media URLs, follow graphs)
router.get('/admin/backup', requireAdmin, (req, res) => {
  const payload = {
    exportedAt: new Date().toISOString(),
    exportedBy: req.currentUser.username,
    overview: db.getDbOverview(true),
    snapshot: db.getFullStateSnapshot(req.currentUser.uuid)
  };
  res.setHeader('Content-Disposition', `attachment; filename="spici-backup-${Date.now()}.json"`);
  return res.json(payload);
});

// ── Posts CRUD ──────────────────────────────────────────────────────────────
router.post('/posts', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) {
    return res.status(400).json({ success: false, error: 'Post text cannot be empty.' });
  }
  const id = String(req.body.id || ('post-' + Date.now()));
  const category = String(req.body.category || 'Spirituality');
  db.createPost({
    id,
    authorId: req.currentUser.uuid,
    category,
    mood: String(req.body.mood || 'Peaceful'),
    text,
    image: String(req.body.image || ''),
    sourceUrl: String(req.body.sourceUrl || ''),
    plainSummary: String(req.body.plainSummary || ''),
    dateKey: db.getDateKeyOffset(0),
    createdAt: 'Today • Just now'
  });
  if (spiciBot.hasSpiciMention(text)) {
    const aiText = spiciBot.generateReply(text, category);
    db.addPostComment(id, {
      id: 'c-ai-' + Date.now(),
      authorId: 'spici_ai',
      text: aiText,
      time: 'Spici AI • Just now'
    }, false);
  }
  realtime.broadcast('sync', { event: 'post_created', postId: id, by: req.currentUser.username });
  return sendSnapshot(res, req.currentUser.uuid, { postId: id }, 201);
});

// Guest / Live @SPICI mention preview endpoint (responds only when @SPICI is tagged)
router.post('/spici/ask', (req, res) => {
  const text = String(req.body.text || '').trim();
  const category = String(req.body.category || 'Spirituality');
  if (!text) return res.status(400).json({ success: false, error: 'Prompt text is required.' });
  if (!spiciBot.hasSpiciMention(text)) {
    return res.json({ success: true, triggered: false, reply: null });
  }
  return res.json({
    success: true,
    triggered: true,
    reply: spiciBot.generateReply(text, category)
  });
});

router.put('/posts/:id', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) {
    return res.status(400).json({ success: false, error: 'Post text cannot be empty.' });
  }
  const ok = db.updatePost(req.params.id, req.currentUser.uuid, {
    text,
    sourceUrl: String(req.body.sourceUrl || '')
  });
  if (!ok) {
    return res.status(403).json({ success: false, error: 'Not authorized to edit this post.' });
  }
  realtime.broadcast('sync', { event: 'post_updated', postId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.delete('/posts/:id', requireAuth, (req, res) => {
  const isAdmin = ['admin', 'founder'].includes(req.currentUser.role) || req.currentUser.uuid === 'shiva_spici';
  const ok = db.deletePost(req.params.id, req.currentUser.uuid, isAdmin);
  if (!ok) {
    return res.status(403).json({ success: false, error: 'Not authorized to delete this post.' });
  }
  realtime.broadcast('sync', { event: 'post_deleted', postId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.post('/posts/:id/react', requireAuth, (req, res) => {
  const reactType = String(req.body.type || 'resonates');
  if (!['resonates', 'insightful', 'curious'].includes(reactType)) {
    return res.status(400).json({ success: false, error: 'Invalid reaction type.' });
  }
  const reactions = db.reactPost(req.params.id, req.currentUser.uuid, reactType);
  if (!reactions) return res.status(404).json({ success: false, error: 'Post not found.' });
  realtime.broadcast('sync', { event: 'post_reacted', postId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid, { reactions });
});

router.post('/posts/:id/save', requireAuth, (req, res) => {
  const saved = db.savePost(req.params.id, req.currentUser.uuid);
  if (saved === null) return res.status(404).json({ success: false, error: 'Post not found.' });
  realtime.broadcast('sync', { event: 'post_saved', postId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid, { saved });
});

router.post('/posts/:id/comment', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
  const asAi = Boolean(req.body.asAi);
  const comment = {
    id: 'c-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    authorId: asAi ? 'spici_ai' : req.currentUser.uuid,
    text,
    time: asAi ? 'Spici AI • Just now' : 'Just now'
  };
  const comments = db.addPostComment(req.params.id, comment, !asAi);
  if (!comments) return res.status(404).json({ success: false, error: 'Post not found.' });
  realtime.broadcast('sync', { event: 'post_commented', postId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
});

router.post('/posts/:id/report', requireAuth, (req, res) => {
  db.reportPost(req.params.id, req.currentUser.uuid);
  realtime.broadcast('sync', { event: 'post_reported', postId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid);
});

// ── Drafts ──────────────────────────────────────────────────────────────────
router.post('/drafts', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ success: false, error: 'Draft text is required.' });
  const id = 'draft-' + Date.now();
  db.createDraft({
    id,
    authorId: req.currentUser.uuid,
    category: String(req.body.category || 'Spirituality'),
    mood: String(req.body.mood || 'Peaceful'),
    text,
    updatedAt: 'Just now'
  });
  realtime.broadcast('sync', { event: 'draft_saved', draftId: id });
  return sendSnapshot(res, req.currentUser.uuid, { draftId: id }, 201);
});

router.delete('/drafts/:id', requireAuth, (req, res) => {
  db.deleteDraft(req.params.id, req.currentUser.uuid);
  realtime.broadcast('sync', { event: 'draft_deleted', draftId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.post('/drafts/:id/publish', requireAuth, (req, res) => {
  const postId = db.publishDraft(req.params.id, req.currentUser.uuid);
  if (!postId) return res.status(404).json({ success: false, error: 'Draft not found.' });
  realtime.broadcast('sync', { event: 'draft_published', postId });
  return sendSnapshot(res, req.currentUser.uuid, { postId });
});

// ── Reels ───────────────────────────────────────────────────────────────────
router.post('/reels', requireAuth, (req, res) => {
  const title = String(req.body.title || '').trim();
  const caption = String(req.body.caption || '').trim();
  if (!title || !caption) return res.status(400).json({ success: false, error: 'Title and caption are required.' });
  const id = 'reel-' + Date.now();
  db.createReel({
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
  return sendSnapshot(res, req.currentUser.uuid, { reelId: id }, 201);
});

router.post('/reels/:id/like', requireAuth, (req, res) => {
  const likes = db.likeReel(req.params.id, req.currentUser.uuid);
  if (!likes) return res.status(404).json({ success: false, error: 'Reel not found.' });
  realtime.broadcast('sync', { event: 'reel_liked', reelId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.post('/reels/:id/comment', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ success: false, error: 'Comment text is required.' });
  const comments = db.commentReel(req.params.id, {
    id: 'rc-' + Date.now(),
    authorId: req.currentUser.uuid,
    text,
    time: 'Just now'
  });
  if (!comments) return res.status(404).json({ success: false, error: 'Reel not found.' });
  realtime.broadcast('sync', { event: 'reel_commented', reelId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid, { comments }, 201);
});

// ── Stories & Highlights ────────────────────────────────────────────────────
router.post('/stories', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ success: false, error: 'Story text is required.' });
  const id = 'st-' + Date.now();
  db.createStory({
    id,
    userId: req.currentUser.uuid,
    tag: String(req.body.tag || 'Spirituality'),
    text,
    image: String(req.body.image || ''),
    time: 'Just now'
  });
  realtime.broadcast('sync', { event: 'story_created', storyId: id });
  return sendSnapshot(res, req.currentUser.uuid, { storyId: id }, 201);
});

router.post('/highlights', requireAuth, (req, res) => {
  const title = String(req.body.title || '').trim();
  const text = String(req.body.text || '').trim();
  if (!title || !text) return res.status(400).json({ success: false, error: 'Title and text are required.' });
  const id = 'hl-' + Date.now();
  db.createHighlight({
    id,
    userId: req.currentUser.uuid,
    title,
    tag: String(req.body.tag || 'Highlight'),
    text,
    image: String(req.body.image || '')
  });
  realtime.broadcast('sync', { event: 'highlight_created', highlightId: id });
  return sendSnapshot(res, req.currentUser.uuid, { highlightId: id }, 201);
});

// ── Follow, Notifications & Mutual DMs ──────────────────────────────────────
router.post('/users/:id/follow', requireAuth, (req, res) => {
  const result = db.toggleFollow(req.currentUser.uuid, req.params.id);
  if (!result) return res.status(400).json({ success: false, error: 'Could not update follow status.' });
  realtime.broadcast('sync', { event: 'follow_toggled', target: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid, result);
});

router.post('/notifications/read', requireAuth, (req, res) => {
  db.markNotificationsRead(req.currentUser.uuid);
  realtime.broadcast('sync', { event: 'notifications_read', uuid: req.currentUser.uuid });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.post('/dms', requireAuth, (req, res) => {
  const peerId = String(req.body.peerId || '').trim();
  const text = String(req.body.text || '').trim();
  if (!peerId || !text) return res.status(400).json({ success: false, error: 'Recipient and message text are required.' });
  const key = [req.currentUser.uuid, peerId].sort().join('::');
  const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  db.sendDm(key, req.currentUser.uuid, text, timeLabel);
  realtime.broadcast('sync', { event: 'dm_sent', dmKey: key });
  return sendSnapshot(res, req.currentUser.uuid, {}, 201);
});

// ── Queries, Blogs, Newsletter & Admin ──────────────────────────────────────
router.post('/queries', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim();
  const topic = String(req.body.topic || 'General').trim();
  const message = String(req.body.message || '').trim();
  if (!name || !email || !message) {
    return res.status(400).json({ success: false, error: 'Name, email, and message are required.' });
  }
  const id = 'q-' + Date.now();
  db.createQuery({
    id,
    name,
    email,
    topic,
    message,
    createdAt: new Date().toLocaleDateString('en-IN')
  });
  realtime.broadcast('sync', { event: 'query_created', queryId: id });
  return sendSnapshot(res, (req.session && req.session.userUuid) || null, { queryId: id }, 201);
});

router.post('/queries/:id/answer', requireAdmin, (req, res) => {
  const answer = String(req.body.answer || '').trim();
  if (!answer) return res.status(400).json({ success: false, error: 'Answer text is required.' });
  const ok = db.answerQuery(req.params.id, answer, new Date().toLocaleDateString('en-IN'));
  if (!ok) return res.status(404).json({ success: false, error: 'Query not found.' });
  realtime.broadcast('sync', { event: 'query_answered', queryId: req.params.id });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.post('/blogs', requireAuth, (req, res) => {
  const title = String(req.body.title || '').trim();
  const summary = String(req.body.summary || '').trim();
  const content = Array.isArray(req.body.content) ? req.body.content : [String(req.body.content || '').trim()].filter(Boolean);
  if (!title || !summary || !content.length) {
    return res.status(400).json({ success: false, error: 'Title, summary, and content are required.' });
  }
  const id = 'blog-' + Date.now();
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
  db.createBlog({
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
  return sendSnapshot(res, req.currentUser.uuid, { blogId: id }, 201);
});

router.post('/blogs/:id/like', (req, res) => {
  const userUuid = (req.session && req.session.userUuid) || null;
  const likes = db.likeBlog(req.params.id, userUuid);
  if (likes === null) return res.status(404).json({ success: false, error: 'Blog not found.' });
  realtime.broadcast('sync', { event: 'blog_liked', blogId: req.params.id });
  return sendSnapshot(res, userUuid, { likes });
});

router.post('/newsletter', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
  }
  db.addNewsletterSubscriber(email);
  realtime.broadcast('sync', { event: 'newsletter_subscribed', email });
  return sendSnapshot(res, (req.session && req.session.userUuid) || null);
});

router.post('/admin/feature-post', requireAdmin, (req, res) => {
  const postId = String(req.body.postId || '').trim();
  if (!postId) return res.status(400).json({ success: false, error: 'postId is required.' });
  db.setFeaturedPost(postId);
  realtime.broadcast('sync', { event: 'post_featured', postId });
  return sendSnapshot(res, req.currentUser.uuid);
});

router.post('/admin/dismiss-report', requireAdmin, (req, res) => {
  const reportId = String(req.body.reportId || '').trim();
  if (!reportId) return res.status(400).json({ success: false, error: 'reportId is required.' });
  db.dismissReport(reportId);
  realtime.broadcast('sync', { event: 'report_dismissed', reportId });
  return sendSnapshot(res, req.currentUser.uuid);
});

module.exports = router;
