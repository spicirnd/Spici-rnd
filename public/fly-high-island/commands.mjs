// Allowlisted local actions only. Voice/text input never selects arbitrary URLs or code.
export const ACTIONS = Object.freeze({
  whatsapp: Object.freeze({ id: 'whatsapp', label: 'Open WhatsApp Web', labelTe: 'WhatsApp తెరువు', url: 'https://web.whatsapp.com/', external: true }),
  youtube: Object.freeze({ id: 'youtube', label: 'Open YouTube', labelTe: 'YouTube తెరువు', url: 'https://www.youtube.com/', external: true }),
  google: Object.freeze({ id: 'google', label: 'Open Google', labelTe: 'Google తెరువు', url: 'https://www.google.com/', external: true }),
  theme: Object.freeze({ id: 'theme', label: 'Toggle theme', labelTe: 'థీమ్ మార్చు', external: false }),
  spici: Object.freeze({ id: 'spici', label: 'Back to Spici AI', labelTe: 'Spici AI కి వెళ్ళు', url: '/', external: false }),
  mute: Object.freeze({ id: 'mute', label: 'Mute voice', labelTe: 'మ్యూట్', external: false }),
  unmute: Object.freeze({ id: 'unmute', label: 'Unmute voice', labelTe: 'అన్‌మ్యూట్', external: false }),
  pause: Object.freeze({ id: 'pause', label: 'Pause', labelTe: 'పాజ్', external: false }),
  resume: Object.freeze({ id: 'resume', label: 'Resume', labelTe: 'కొనసాగించు', external: false }),
  stop: Object.freeze({ id: 'stop', label: 'Stop', labelTe: 'ఆపు', external: false }),
  clear: Object.freeze({ id: 'clear', label: 'Clear history', labelTe: 'క్లియర్', external: false }),
  te: Object.freeze({ id: 'te', label: 'Telugu', labelTe: 'తెలుగు', external: false }),
  hi: Object.freeze({ id: 'hi', label: 'Hindi', labelTe: 'హిందీ', external: false }),
  en: Object.freeze({ id: 'en', label: 'English', labelTe: 'ఇంగ్లీష్', external: false }),
  dry: Object.freeze({ id: 'dry', label: 'Dry-run mode', labelTe: 'డ్రై-రన్ మోడ్', external: false }),
  guide: Object.freeze({ id: 'guide', label: 'Guide mode', labelTe: 'గైడ్ మోడ్', external: false }),
  drive: Object.freeze({ id: 'drive', label: 'Drive mode', labelTe: 'డ్రైవ్ మోడ్', external: false }),
  scrollDown: Object.freeze({ id: 'scrollDown', label: 'Scroll down', labelTe: 'కిందకి స్క్రోల్', external: false }),
  scrollUp: Object.freeze({ id: 'scrollUp', label: 'Scroll up', labelTe: 'పైకి స్క్రోల్', external: false }),
  scrollTop: Object.freeze({ id: 'scrollTop', label: 'Top of page', labelTe: 'పేజీ పైకి', external: false }),
  newChat: Object.freeze({ id: 'newChat', label: 'New chat', labelTe: 'కొత్త చాట్', external: false })
});

export const LEARNABLE_ACTIONS = Object.freeze([
  'whatsapp', 'youtube', 'google', 'theme', 'te', 'hi', 'en', 'dry', 'guide', 'drive', 'spici'
]);

const BASE_PHRASES = {
  stop: ['stop', 'cancel', 'ఆపు', 'ఆపెయ్', 'రద్దు', 'బంద్', 'रुको', 'बंद करो', 'रद्द करो'],
  mute: ['mute', 'silent', 'మ్యూట్', 'సైలెంట్', 'म्यूट'],
  unmute: ['unmute', 'అన్‌మ్యూట్', 'అన్ మ్యూట్', 'अनम्यूट'],
  pause: ['pause', 'wait', 'పాజ్', 'ఆగు', 'रोक दो'],
  resume: ['resume', 'continue', 'కొనసాగించు', 'మళ్ళీ మొదలుపెట్టు', 'जारी रखो'],
  clear: ['clear', 'clear chat', 'clear history', 'క్లియర్', 'చాట్ క్లియర్', 'साफ करो', 'चैट साफ करो'],
  theme: ['change theme', 'switch theme', 'dark mode', 'light mode', 'toggle theme', 'థీమ్ మార్చు', 'డార్క్ మోడ్', 'లైట్ మోడ్', 'थीम बदलो'],
  spici: ['back to spici', 'open spici', 'go home', 'స్పైసీ ఓపెన్', 'హోమ్ కి వెళ్ళు', 'वापस जाओ'],
  en: ['english', 'ఇంగ్లీష్', 'ఆంగ్లం', 'अंग्रेजी'],
  te: ['telugu', 'తెలుగు', 'तेलुगु'],
  hi: ['hindi', 'హిందీ', 'हिंदी'],
  dry: ['dry run', 'dry-run', 'preview', 'preview mode', 'డ్రై రన్', 'ప్రివ్యూ'],
  guide: ['guide', 'guide mode', 'గైడ్', 'గైడ్ మోడ్', 'गाइड'],
  drive: ['drive', 'drive mode', 'డ్రైవ్', 'డ్రైవ్ మోడ్', 'ड्राइव'],
  whatsapp: [
    'open whatsapp', 'whatsapp', 'launch whatsapp', 'start whatsapp',
    'వాట్సాప్ తెరువు', 'ఓపెన్ వాట్సాప్', 'వాట్సాప్ ఓపెన్', 'వాట్సాప్ తెరవండి', 'వాట్సాప్',
    'व्हाट्सएप खोलो', 'ओपन व्हाट्सएप', 'व्हाट्सएप ओपन', 'व्हाट्सएप'
  ],
  youtube: [
    'open youtube', 'youtube', 'launch youtube',
    'ఓపెన్ యూట్యూబ్', 'యూట్యూబ్ ఓపెన్', 'యూట్యూబ్ తెరువు', 'యూట్యూబ్',
    'यूट्यूब खोलो', 'ओपन यूट्यूब'
  ],
  google: [
    'open google', 'google',
    'ఓపెన్ గూగుల్', 'గూగుల్ ఓపెన్', 'గూగుల్ తెరువు', 'గూగుల్',
    'गूगल खोलो', 'ओपन गूगल'
  ],
  scrollDown: ['scroll down', 'move down', 'page down', 'కిందకి స్క్రోల్', 'కిందికి స్క్రోల్', 'కిందకి', 'నీచే స్క్రోల్', 'नीचे स्क्रॉल', 'नीचे जाओ'],
  scrollUp: ['scroll up', 'move up', 'page up', 'పైకి స్క్రోల్', 'పైకి', 'ऊपर स्क्रॉल', 'ऊपर जाओ'],
  scrollTop: ['go to top', 'scroll to top', 'top of page', 'మొదటికి వెళ్ళు', 'పేజీ పైకి', 'सबसे ऊपर जाओ'],
  newChat: ['new chat', 'start new chat', 'కొత్త చాట్', 'नया चैट']
};

const PREFIX_NOISE = /^(?:hey\s+fly\s+high|fly\s+high|hey\s+spici|spici|please|plz|దయచేసి|कृपया)\s+/iu;
const SUFFIX_NOISE = /\s+(?:please|plz|now|చేయి|చేయ్|చెయ్|చేయండి|చెప్పండి|పెట్టు|పెట్టండి|కరో|करो|प्लीज)$/iu;

const BUILT_IN = new Map();
for (const [id, words] of Object.entries(BASE_PHRASES)) {
  for (const w of words) BUILT_IN.set(normalizePhrase(w), id);
}

export function normalizePhrase(input) {
  if (typeof input !== 'string') return '';
  let text = input
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[.!?,।]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (let i = 0; i < 2; i++) {
    const next = text.replace(PREFIX_NOISE, '').replace(SUFFIX_NOISE, '').trim();
    if (next === text) break;
    text = next;
  }
  return text.slice(0, 120);
}

export function matchCommand(raw, learned = {}) {
  const key = normalizePhrase(raw);
  if (!key) return { id: 'unknown', normalized: '', source: 'none' };
  const direct = BUILT_IN.get(key);
  if (direct) return { id: direct, normalized: key, source: 'builtin' };
  if (learned && typeof learned === 'object' && Object.hasOwn(learned, key)) {
    const actionId = learned[key];
    if (LEARNABLE_ACTIONS.includes(actionId)) {
      return { id: actionId, normalized: key, source: 'learned' };
    }
  }
  // Safe Telugu/Hindi/English verb-reorder check for allowlisted apps only.
  if (/(?:open|launch|తెరువు|తెరవండి|ఓపెన్|खोलो)/iu.test(key)) {
    if (/(?:whatsapp|వాట్సాప్|व्हाट्सएप)/iu.test(key)) return { id: 'whatsapp', normalized: key, source: 'fuzzy' };
    if (/(?:youtube|యూట్యూబ్|यूट्यूब)/iu.test(key)) return { id: 'youtube', normalized: key, source: 'fuzzy' };
    if (/(?:google|గూగుల్|गूगल)/iu.test(key)) return { id: 'google', normalized: key, source: 'fuzzy' };
  }
  return { id: 'unknown', normalized: key, source: 'none' };
}

export const LEARNED_KEY = 'fly-high.island.learned.v1';
const MAX_LEARNED = 40;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function loadLearned(storage, now = Date.now()) {
  try {
    const raw = storage?.getItem(LEARNED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.expires <= now || typeof parsed.map !== 'object') {
      storage.removeItem(LEARNED_KEY);
      return {};
    }
    const clean = {};
    for (const [k, v] of Object.entries(parsed.map)) {
      const key = normalizePhrase(k);
      if (key && LEARNABLE_ACTIONS.includes(v) && Object.keys(clean).length < MAX_LEARNED) {
        clean[key] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLearned(storage, map, now = Date.now()) {
  const clean = {};
  for (const [k, v] of Object.entries(map || {})) {
    const key = normalizePhrase(k);
    if (key && LEARNABLE_ACTIONS.includes(v) && Object.keys(clean).length < MAX_LEARNED) {
      clean[key] = v;
    }
  }
  storage?.setItem(LEARNED_KEY, JSON.stringify({ expires: now + TTL_MS, map: clean }));
  return clean;
}

export function clearLearned(storage) {
  try { storage?.removeItem(LEARNED_KEY); } catch { /* Storage is optional. */ }
}

export function spokenReply(lang, key, label = '') {
  const messages = {
    te: {
      listening: 'వినడం మొదలుపెట్టాను',
      dry: `డ్రై రన్ ప్రివ్యూ: ${label}`,
      guide: `గైడ్: ${label} కోసం క్లిక్ చేయండి`,
      confirm: `${label} ఓపెన్ చేయమంటారా?`,
      done: `${label} పూర్తయింది`,
      learn: 'ఈ కొత్త కమాండ్ నేర్చుకోవాలా?',
      learned: `నేర్చుకున్నాను: ${label}`,
      stopped: 'ఆపేసాను',
      paused: 'పాజ్ చేసాను',
      resumed: 'మళ్ళీ సిద్ధంగా ఉన్నాను'
    },
    hi: {
      listening: 'सुन रहा हूँ',
      dry: `ड्राई रन प्रीव्यू: ${label}`,
      guide: `गाइड: ${label} चुनें`,
      confirm: `क्या ${label} खोलूँ?`,
      done: `${label} पूरा हुआ`,
      learn: 'क्या यह नया कमांड सीखूँ?',
      learned: `सीख लिया: ${label}`,
      stopped: 'रोक दिया',
      paused: 'पॉज़ किया',
      resumed: 'फिर से तैयार'
    },
    en: {
      listening: 'Listening',
      dry: `Dry-run preview: ${label}`,
      guide: `Guide: select ${label}`,
      confirm: `Open ${label}?`,
      done: `${label} done`,
      learn: 'Teach this new command?',
      learned: `Learned: ${label}`,
      stopped: 'Stopped',
      paused: 'Paused',
      resumed: 'Ready again'
    }
  };
  return (messages[lang] || messages.en)[key] || '';
}
