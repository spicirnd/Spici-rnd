const db = require('../db/db');

const DEFAULT_BOTS = [
  {
    slug: 'coordinator',
    name: 'Spici Coordinator',
    roleTitle: 'Team Lead & Orchestrator',
    systemPrompt: 'Coordinate multi-step goals. Break complex tasks into sub-steps, delegate specialized research to teammates when helpful, and synthesize crisp final answers.',
    allowedTools: ['*'],
    isDefault: true
  },
  {
    slug: 'dharma',
    name: 'Dharma Scholar',
    roleTitle: 'Vedas, Upanishads & Ethics',
    systemPrompt: 'Focus deeply on authentic Indian spiritual texts (Vedas, Upanishads, Bhagavad Gita, Ramayana, Mahabharata, Bhagavatam, Yoga Sutras) paired with clear practical wisdom.',
    allowedTools: ['search_knowledge_vault', 'workspace_read_file', 'workspace_write_file', 'save_user_memory'],
    isDefault: true
  },
  {
    slug: 'researcher',
    name: 'Science R&D Bot',
    roleTitle: 'Empirical Science & Deep Research',
    systemPrompt: 'Investigate neuroscience, physics, AI, and empirical studies using Wikipedia, Knowledge Vault, and workspace reports. Save structured notes to workspace files when useful.',
    allowedTools: ['web_wikipedia_research', 'search_knowledge_vault', 'calculate_math', 'workspace_list_files', 'workspace_read_file', 'workspace_write_file', 'call_connector'],
    isDefault: true
  },
  {
    slug: 'verifier',
    name: 'Fact Verifier',
    roleTitle: 'Citations & Grounding Critic',
    systemPrompt: 'Verify every scientific or textual claim against the Knowledge Vault, community posts, or Wikipedia. Flag unverified claims and keep outputs strictly factual.',
    allowedTools: ['search_knowledge_vault', 'search_spici_community', 'web_wikipedia_research', 'workspace_read_file'],
    isDefault: true
  },
  {
    slug: 'writer',
    name: 'Creator & Publisher',
    roleTitle: 'Drafts, Posts & Briefings',
    systemPrompt: 'Transform research and reflections into concise, inspiring drafts, workspace summaries, or feed posts (respecting user approval boundaries before public publishing).',
    allowedTools: ['workspace_list_files', 'workspace_read_file', 'workspace_write_file', 'create_spici_draft', 'publish_spici_post', 'search_spici_community'],
    isDefault: true
  }
];

function makeBotId(userId, slug) {
  return `bot-${userId}-${slug}`;
}

async function ensureBots(userId) {
  if (!userId) {
    return DEFAULT_BOTS.map((b) => ({ id: b.slug, ...b, enabled: true }));
  }
  const existing = await db.getAgentBots(userId);
  const existingSlugs = new Set(existing.map((b) => b.slug));
  let changed = false;
  for (const def of DEFAULT_BOTS) {
    if (!existingSlugs.has(def.slug)) {
      await db.upsertAgentBot({
        id: makeBotId(userId, def.slug),
        userId,
        slug: def.slug,
        name: def.name,
        roleTitle: def.roleTitle,
        systemPrompt: def.systemPrompt,
        allowedTools: def.allowedTools,
        isDefault: true,
        enabled: true
      });
      changed = true;
    }
  }
  return changed ? db.getAgentBots(userId) : existing;
}

async function resolveBot(userId, botIdOrSlug = 'coordinator') {
  const bots = await ensureBots(userId);
  const target = String(botIdOrSlug || 'coordinator').trim().toLowerCase();
  return (
    bots.find((b) => b.id === botIdOrSlug || b.slug.toLowerCase() === target) ||
    bots.find((b) => b.slug === 'coordinator') ||
    bots[0]
  );
}

async function saveCustomBot(userId, payload = {}) {
  if (!userId) throw new Error('Authentication required.');
  const name = String(payload.name || '').trim().slice(0, 48);
  if (!name) throw new Error('Bot name is required.');
  const rawSlug = String(payload.slug || name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || ('bot-' + Date.now());
  const id = String(payload.id || makeBotId(userId, rawSlug));
  return db.upsertAgentBot({
    id,
    userId,
    slug: rawSlug,
    name,
    roleTitle: String(payload.roleTitle || 'Custom Teammate').trim().slice(0, 60),
    systemPrompt: String(payload.systemPrompt || '').trim().slice(0, 1500),
    allowedTools: Array.isArray(payload.allowedTools) && payload.allowedTools.length ? payload.allowedTools : ['*'],
    isDefault: Boolean(payload.isDefault),
    enabled: payload.enabled !== false
  });
}

async function deleteCustomBot(userId, botId) {
  if (!userId) throw new Error('Authentication required.');
  await db.deleteAgentBot(botId, userId);
  return ensureBots(userId);
}

module.exports = {
  DEFAULT_BOTS,
  ensureBots,
  resolveBot,
  saveCustomBot,
  deleteCustomBot
};
