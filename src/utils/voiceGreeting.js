const crypto = require('crypto');

/**
 * Extract a clean first name from a user record or raw name string.
 * Returns an empty string for guests or unidentifiable names.
 */
function extractFirstName(userOrName) {
  let raw = '';
  if (typeof userOrName === 'string') {
    raw = userOrName;
  } else if (userOrName && typeof userOrName === 'object') {
    raw = userOrName.display_name || userOrName.displayName || userOrName.name || userOrName.username || '';
  }

  const cleaned = String(raw || '')
    .replace(/^@+/, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .trim();

  if (!cleaned) return '';

  const firstToken = cleaned.split(/[\s._-]+/).filter(Boolean)[0] || '';
  const sanitized = firstToken.replace(/[^\p{L}\p{N}]/gu, '').trim();
  if (!sanitized) return '';

  const lower = sanitized.toLowerCase();
  if (lower === 'guest' || lower === 'anonymous' || lower === 'user') {
    return '';
  }

  return sanitized.slice(0, 32);
}

/**
 * Build deterministic greeting texts and cache key for a user or guest.
 */
function buildVoiceGreeting(userOrName) {
  const firstName = extractFirstName(userOrName);
  const isGuest = !firstName;
  const displayText = firstName ? `Namaste 🙏 ${firstName}` : 'Namaste 🙏';
  const spokenText = firstName ? `నమస్తే ${firstName}` : 'నమస్తే';

  let slug = 'guest';
  if (firstName) {
    const asciiSlug = firstName.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    slug = asciiSlug || `u-${crypto.createHash('sha256').update(firstName.toLowerCase()).digest('hex').slice(0, 12)}`;
  }
  const cacheKey = `sulafat_te_${slug}`;

  return {
    firstName,
    isGuest,
    displayText,
    spokenText,
    cacheKey
  };
}

/**
 * Build a standard 44-byte RIFF/WAVE PCM header.
 */
function buildWavHeader(pcmByteLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const buf = Buffer.alloc(44);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + pcmByteLength, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(pcmByteLength, 40);
  return buf;
}

/**
 * Build the Gemini Live instruction preventing a duplicate Namaste greeting.
 */
function buildNoDoubleGreetingInstruction(firstName) {
  const cleanName = extractFirstName(firstName);
  if (cleanName) {
    return `The user's name is ${cleanName}. The client has already greeted the user aloud with 'Namaste ${cleanName}'. Do NOT say Namaste or greet/introduce yourself again when the session opens. Wait silently for the user's first spoken message, then respond directly.`;
  }
  return `The client has already greeted the user aloud with 'Namaste'. Do NOT say Namaste or greet/introduce yourself again when the session opens. Wait silently for the user's first spoken message, then respond directly.`;
}

module.exports = {
  extractFirstName,
  buildVoiceGreeting,
  buildWavHeader,
  buildNoDoubleGreetingInstruction
};
