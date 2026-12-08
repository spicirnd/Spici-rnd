const db = require('../db/db');

const DEFAULT_SKILLS = [
  {
    slug: 'dharma-science',
    name: 'Dharma × Science Synthesis',
    category: 'Research',
    triggerCmd: '/dharma-science',
    instructions: '1. Search Knowledge Vault for spiritual principles. 2. Cross-check modern neuroscience/physics via Wikipedia if needed. 3. Present a crisp synthesis citing both sources.',
    requireApproval: false,
    builtIn: true
  },
  {
    slug: 'deep-research',
    name: 'Deep Research Brief',
    category: 'Research',
    triggerCmd: '/deep-research',
    instructions: '1. Gather facts from Knowledge Vault, community posts, and Wikipedia. 2. Save a clean structured Markdown brief into workspace file `reports/research-brief.md`. 3. Return a concise summary with the file path.',
    requireApproval: false,
    builtIn: true
  },
  {
    slug: 'post-writer',
    name: 'Feed Post Composer',
    category: 'Publishing',
    triggerCmd: '/post-writer',
    instructions: '1. Draft a thoughtful, concise Spirituality or Science feed post grounded in Vault notes. 2. Save as a private draft or request user approval before publishing.',
    requireApproval: true,
    builtIn: true
  },
  {
    slug: 'daily-brief',
    name: 'Daily R&D Focus Plan',
    category: 'Productivity',
    triggerCmd: '/daily-brief',
    instructions: '1. Inspect workspace and user memory. 2. Output a calm 3-step daily focus + breathwork routine tailored to the user.',
    requireApproval: false,
    builtIn: true
  }
];

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || ('skill-' + Date.now());
}

function parseSkillMarkdown(rawText, fallbackName = 'Custom Skill') {
  const txt = String(rawText || '').trim();
  let name = fallbackName;
  let triggerCmd = '';
  let category = 'Personal';
  let instructions = txt;

  const fmMatch = txt.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const fm = fmMatch[1];
    instructions = fmMatch[2].trim() || txt;
    const nameMatch = fm.match(/^name:\s*(.+)$/mi);
    const catMatch = fm.match(/^category:\s*(.+)$/mi);
    const trigMatch = fm.match(/^trigger:\s*(.+)$/mi);
    if (nameMatch) name = nameMatch[1].trim().replace(/^['"]|['"]$/g, '');
    if (catMatch) category = catMatch[1].trim().replace(/^['"]|['"]$/g, '');
    if (trigMatch) triggerCmd = trigMatch[1].trim().replace(/^['"]|['"]$/g, '');
  } else {
    const h1 = txt.match(/^#\s+(.+)$/m);
    if (h1) name = h1[1].trim();
  }

  const slug = slugify(name);
  if (!triggerCmd) triggerCmd = '/' + slug;
  if (!triggerCmd.startsWith('/')) triggerCmd = '/' + triggerCmd;

  return { slug, name, category, triggerCmd, instructions };
}

async function ensureSkills(userId) {
  if (!userId) {
    return DEFAULT_SKILLS.map((s) => ({ id: s.slug, ...s, enabled: true }));
  }
  const existing = await db.getAgentSkills(userId);
  const existingSlugs = new Set(existing.map((s) => s.slug));
  let changed = false;
  for (const def of DEFAULT_SKILLS) {
    if (!existingSlugs.has(def.slug)) {
      await db.upsertAgentSkill({
        id: `skill-${userId}-${def.slug}`,
        userId,
        slug: def.slug,
        name: def.name,
        category: def.category,
        triggerCmd: def.triggerCmd,
        instructions: def.instructions,
        requireApproval: def.requireApproval,
        builtIn: true,
        enabled: true
      });
      changed = true;
    }
  }
  return changed ? db.getAgentSkills(userId) : existing;
}

function matchSkillForMessage(skills = [], message = '', explicitSlug = '') {
  const active = skills.filter((s) => s.enabled);
  if (explicitSlug) {
    const found = active.find((s) => s.slug === explicitSlug || s.id === explicitSlug);
    if (found) return found;
  }
  const msg = String(message || '').trim();
  if (msg.startsWith('/')) {
    const cmd = msg.split(/\s+/)[0].toLowerCase();
    const matched = active.find((s) => (s.triggerCmd || '').toLowerCase() === cmd || ('/' + s.slug) === cmd);
    if (matched) return matched;
  }
  return null;
}

async function saveSkill(userId, payload = {}) {
  if (!userId) throw new Error('Authentication required.');
  const rawMd = String(payload.markdown || '').trim();
  const parsed = rawMd
    ? parseSkillMarkdown(rawMd, payload.name || 'Imported Skill')
    : {
        slug: slugify(payload.slug || payload.name),
        name: String(payload.name || '').trim().slice(0, 72),
        category: String(payload.category || 'Personal').trim().slice(0, 32),
        triggerCmd: String(payload.triggerCmd || ('/' + slugify(payload.slug || payload.name))).trim(),
        instructions: String(payload.instructions || '').trim()
      };
  if (!parsed.name || !parsed.instructions) {
    throw new Error('Skill name and instructions are required.');
  }
  if (!parsed.triggerCmd.startsWith('/')) parsed.triggerCmd = '/' + parsed.triggerCmd;
  const id = String(payload.id || `skill-${userId}-${parsed.slug}`);
  return db.upsertAgentSkill({
    id,
    userId,
    slug: parsed.slug,
    name: parsed.name,
    category: parsed.category,
    triggerCmd: parsed.triggerCmd,
    instructions: parsed.instructions,
    requireApproval: Boolean(payload.requireApproval),
    builtIn: Boolean(payload.builtIn),
    enabled: payload.enabled !== false
  });
}

async function toggleSkill(userId, skillId, enabled) {
  const skills = await ensureSkills(userId);
  const target = skills.find((s) => s.id === skillId || s.slug === skillId);
  if (!target) throw new Error('Skill not found.');
  return db.upsertAgentSkill({
    ...target,
    userId,
    enabled: Boolean(enabled)
  });
}

async function deleteSkill(userId, skillId) {
  await db.deleteAgentSkill(skillId, userId);
  return ensureSkills(userId);
}

module.exports = {
  DEFAULT_SKILLS,
  ensureSkills,
  parseSkillMarkdown,
  matchSkillForMessage,
  saveSkill,
  toggleSkill,
  deleteSkill
};
