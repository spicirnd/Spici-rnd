const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db/db');

const WORKSPACE_ROOT = process.env.VERCEL
  ? path.join('/tmp', 'spici-workspaces')
  : path.join(__dirname, '..', '..', 'data', 'workspaces');
const MAX_FILE_BYTES = 512 * 1024; // 512 KB per text/markdown/json workspace file

function safeUserDir(userId) {
  const cleanUser = String(userId || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_');
  const dir = path.resolve(WORKSPACE_ROOT, cleanUser);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function normalizeRelPath(filePath) {
  const raw = String(filePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();
  if (!raw || raw.includes('..') || raw.includes('\0')) {
    throw new Error('Invalid workspace file path.');
  }
  const segments = raw.split('/').filter(Boolean);
  if (!segments.length) throw new Error('Workspace file path cannot be empty.');
  const safeSegments = segments.map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, '_'));
  return safeSegments.join('/');
}

function resolveUserFile(userId, relPath) {
  const baseDir = safeUserDir(userId);
  const cleanRel = normalizeRelPath(relPath);
  const fullPath = path.resolve(baseDir, cleanRel);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    throw new Error('Access outside user workspace is forbidden.');
  }
  return { baseDir, cleanRel, fullPath };
}

function inferMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.md': 'text/markdown',
    '.txt': 'text/plain',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.js': 'text/javascript',
    '.html': 'text/html'
  };
  return map[ext] || 'text/plain';
}

async function ensureSeeded(userId) {
  if (!userId) return [];
  const existing = await db.getWorkspaceFiles(userId);
  if (existing.length > 0) return existing;

  await writeFile(userId, {
    filePath: 'README.md',
    content: [
      '# Spici AI Persistent Workspace',
      '',
      'This folder is your persistent agent workspace (modeled after Grok Bot workspaces).',
      'Your Spici teammates (`@coordinator`, `@dharma`, `@researcher`, `@verifier`, `@writer`) and background Routines save research briefs, experiment logs, and drafts here.',
      '',
      '- Use `notes/` for R&D observations and scripture-science comparisons.',
      '- Use `reports/` for automated Routine outputs.'
    ].join('\n'),
    summary: 'Workspace overview & guide',
    updatedByBot: 'coordinator'
  });

  return db.getWorkspaceFiles(userId);
}

async function listFiles(userId) {
  if (!userId) return [];
  return ensureSeeded(userId);
}

async function readFile(userId, filePath) {
  if (!userId) throw new Error('Authentication required for workspace.');
  const { cleanRel, fullPath } = resolveUserFile(userId, filePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Workspace file "${cleanRel}" not found.`);
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  return { filePath: cleanRel, content, sizeBytes: Buffer.byteLength(content, 'utf8') };
}

async function writeFile(userId, { filePath, content, projectId = '', summary = '', updatedByBot = 'coordinator' }) {
  if (!userId) throw new Error('Authentication required for workspace.');
  const text = String(content ?? '');
  const sizeBytes = Buffer.byteLength(text, 'utf8');
  if (sizeBytes > MAX_FILE_BYTES) {
    throw new Error('Workspace file exceeds 512 KB limit.');
  }
  const { cleanRel, fullPath } = resolveUserFile(userId, filePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, text, 'utf8');

  const autoSummary = String(summary || text.split('\n').find((l) => l.trim()) || cleanRel)
    .replace(/^#+\s*/, '')
    .trim()
    .slice(0, 140);

  const hash = crypto.createHash('sha256').update(`${userId}:${cleanRel}`).digest('hex').slice(0, 24);
  const id = 'ws-' + hash;
  const files = await db.upsertWorkspaceFile({
    id,
    userId,
    projectId: String(projectId || ''),
    filePath: cleanRel,
    mimeType: inferMimeType(cleanRel),
    sizeBytes,
    summary: autoSummary,
    updatedByBot: String(updatedByBot || 'coordinator')
  });

  return { filePath: cleanRel, sizeBytes, files };
}

async function deleteFile(userId, filePath) {
  if (!userId) throw new Error('Authentication required for workspace.');
  const { cleanRel, fullPath } = resolveUserFile(userId, filePath);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
  await db.deleteWorkspaceFile(userId, cleanRel);
  return db.getWorkspaceFiles(userId);
}

module.exports = {
  WORKSPACE_ROOT,
  ensureSeeded,
  listFiles,
  readFile,
  writeFile,
  deleteFile
};
