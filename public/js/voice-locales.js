// Shared by the browser and the existing Express voice routes.
(() => {
  const names = {
    'te-IN': 'తెలుగు (Telugu)', 'hi-IN': 'हिन्दी (Hindi)', 'en-IN': 'English (India)',
    'ta-IN': 'தமிழ் (Tamil)', 'kn-IN': 'ಕನ್ನಡ (Kannada)', 'ml-IN': 'മലയാളം (Malayalam)',
    'mr-IN': 'मराठी (Marathi)', 'bn-IN': 'বাংলা (Bengali)', 'gu-IN': 'ગુજરાતી (Gujarati)',
    'pa-IN': 'ਪੰਜਾਬੀ (Punjabi)', 'or-IN': 'ଓଡ଼ିଆ (Odia)', 'ur-IN': 'اردو (Urdu)',
    'ar-SA': 'العربية (Arabic)', 'zh-CN': '中文 (Mandarin)', 'ja-JP': '日本語 (Japanese)',
    'ko-KR': '한국어 (Korean)', 'ru-RU': 'Русский (Russian)', 'es-ES': 'Español (Spanish)',
    'fr-FR': 'Français (French)', 'de-DE': 'Deutsch (German)', 'pt-BR': 'Português (Portuguese)',
    'it-IT': 'Italiano (Italian)', 'id-ID': 'Bahasa Indonesia', 'th-TH': 'ไทย (Thai)',
    'vi-VN': 'Tiếng Việt (Vietnamese)', 'tr-TR': 'Türkçe (Turkish)', 'nl-NL': 'Nederlands (Dutch)',
    'as-IN': 'অসমীয়া (Assamese)', 'brx-IN': 'Bodo', 'doi-IN': 'Dogri', 'ks-IN': 'Kashmiri',
    'kok-IN': 'Konkani', 'mai-IN': 'Maithili', 'mni-IN': 'Manipuri', 'ne-IN': 'नेपाली (Nepali)',
    'sa-IN': 'संस्कृतम् (Sanskrit)', 'sat-IN': 'Santali', 'sd-IN': 'Sindhi',
    'bho-IN': 'Bhojpuri', 'tcy-IN': 'Tulu', 'raj-IN': 'Rajasthani',
    'kha-IN': 'Khasi', 'grt-IN': 'Garo', 'lus-IN': 'Mizo',
    'trp-IN': 'Kokborok', 'nag-IN': 'Nagamese', 'njz-IN': 'Nyishi',
    'adi-IN': 'Adi', 'apt-IN': 'Apatani', 'njo-IN': 'Ao Naga',
    'njm-IN': 'Angami', 'lep-IN': 'Lepcha', 'sip-IN': 'Sikkimese',
    'lbj-IN': 'Ladakhi', 'bft-IN': 'Balti', 'bo-IN': 'Tibetan',
    'saz-IN': 'Saurashtra', 'gon-IN': 'Gondi', 'hoc-IN': 'Ho',
    'kru-IN': 'Kurukh', 'unr-IN': 'Mundari', 'hne-IN': 'Chhattisgarhi',
    'mag-IN': 'Magahi', 'awa-IN': 'Awadhi', 'bgc-IN': 'Haryanvi',
    'mwr-IN': 'Marwari', 'mtr-IN': 'Mewari', 'bhb-IN': 'Bhili',
    'sck-IN': 'Sadri', 'gbm-IN': 'Garhwali', 'kfy-IN': 'Kumaoni',
    'xnr-IN': 'Kangri', 'bfy-IN': 'Bagheli', 'kfr-IN': 'Kutchi',
    'gom-IN': 'Goan Konkani', 'kfa-IN': 'Kodava', 'bfz-IN': 'Mahasu Pahari',
    'bpy-IN': 'Bishnupriya Manipuri', 'spv-IN': 'Sambalpuri', 'dcc-IN': 'Deccani',
    'fa-IR': 'فارسی (Persian)', 'he-IL': 'עברית (Hebrew)', 'sw-KE': 'Kiswahili (Swahili)',
    'am-ET': 'Amharic', 'af-ZA': 'Afrikaans', 'zu-ZA': 'Zulu', 'yo-NG': 'Yoruba',
    'ha-NG': 'Hausa', 'ig-NG': 'Igbo', 'so-SO': 'Somali', 'ms-MY': 'Malay',
    'fil-PH': 'Filipino', 'si-LK': 'Sinhala', 'my-MM': 'Burmese', 'km-KH': 'Khmer',
    'lo-LA': 'Lao', 'mn-MN': 'Mongolian', 'uk-UA': 'Ukrainian', 'pl-PL': 'Polish',
    'el-GR': 'Greek', 'cs-CZ': 'Czech', 'sk-SK': 'Slovak', 'sv-SE': 'Swedish',
    'da-DK': 'Danish', 'nb-NO': 'Norwegian', 'fi-FI': 'Finnish', 'hu-HU': 'Hungarian',
    'ro-RO': 'Romanian', 'bg-BG': 'Bulgarian', 'hr-HR': 'Croatian', 'sr-RS': 'Serbian',
    'ca-ES': 'Catalan', 'eu-ES': 'Basque', 'cy-GB': 'Welsh', 'ga-IE': 'Irish',
    'en-US': 'English (US)', 'en-GB': 'English (UK)', 'es-MX': 'Español (Mexico)',
    'pt-PT': 'Português (Portugal)', 'fr-CA': 'Français (Canada)', 'zh-TW': 'Chinese (Taiwan)'
  };
  const codes = Object.keys(names);
  const labels = new Map();
  for (const code of codes) {
    const label = names[code].toLowerCase();
    labels.set(label, code);
    const english = label.match(/\(([a-z ]+)\)$/)?.[1];
    if (english) labels.set(english, code);
  }
  labels.set('english', 'en-IN');
  labels.set('chinese', 'zh-CN');
  labels.set('oriya', 'or-IN');
  labels.set('bangla', 'bn-IN');
  labels.set('meitei', 'mni-IN');
  function normalize(value) {
    const tag = String(value || '').trim().toLowerCase().replace(/_/g, '-');
    if (labels.has(tag)) return labels.get(tag);
    const exact = codes.find(code => code.toLowerCase() === tag);
    if (exact) return exact;
    const base = tag.split('-')[0];
    return codes.find(code => code.startsWith(base + '-')) || 'auto';
  }
  function saved() {
    try { return normalize(localStorage.getItem('spici_voice_preferred_lang')); }
    catch { return 'auto'; }
  }
  const scripts = [
    [/\p{Script=Telugu}/u, 'te-IN'], [/\p{Script=Devanagari}/u, 'hi-IN'],
    [/\p{Script=Tamil}/u, 'ta-IN'], [/\p{Script=Kannada}/u, 'kn-IN'],
    [/\p{Script=Malayalam}/u, 'ml-IN'], [/\p{Script=Bengali}/u, 'bn-IN'],
    [/\p{Script=Gujarati}/u, 'gu-IN'], [/\p{Script=Gurmukhi}/u, 'pa-IN'],
    [/\p{Script=Oriya}/u, 'or-IN'], [/\p{Script=Arabic}/u, 'ur-IN'],
    [/\p{Script=Hiragana}|\p{Script=Katakana}/u, 'ja-JP'], [/\p{Script=Hangul}/u, 'ko-KR'],
    [/\p{Script=Han}/u, 'zh-CN'], [/\p{Script=Cyrillic}/u, 'ru-RU'], [/\p{Script=Thai}/u, 'th-TH'],
    [/\p{Script=Meetei_Mayek}/u, 'mni-IN'], [/\p{Script=Ol_Chiki}/u, 'sat-IN'],
    [/\p{Script=Hebrew}/u, 'he-IL'], [/\p{Script=Greek}/u, 'el-GR'],
    [/\p{Script=Sinhala}/u, 'si-LK'], [/\p{Script=Khmer}/u, 'km-KH'],
    [/\p{Script=Myanmar}/u, 'my-MM'], [/\p{Script=Lao}/u, 'lo-LA'],
    [/\p{Script=Lepcha}/u, 'lep-IN'], [/\p{Script=Tibetan}/u, 'bo-IN'],
    [/\p{Script=Warang_Citi}/u, 'hoc-IN'], [/\p{Script=Saurashtra}/u, 'saz-IN'],
    [/\p{Script=Masaram_Gondi}|\p{Script=Gunjala_Gondi}/u, 'gon-IN']
  ];
  function detect(text, hint) {
    const locale = normalize(hint);
    const script = scripts.find(([pattern]) => pattern.test(text))?.[1];
    const shared = {
      hi: ['mr','brx','doi','ks','kok','mai','ne','sa','sd','bho','raj','hne','mag','awa','bgc','mwr','mtr','bhb','gbm','kfy','xnr','bfy','gom','bfz','sck','gon','hoc','kru','unr','sat'],
      ur: ['ar','fa','ks','sd','bft','dcc'], bn: ['as','mni','bpy','trp'], kn: ['tcy','kfa','kok'],
      bo: ['sip','lbj','bft'], or: ['spv','sat'], gu: ['kfr','bhb'], te: ['gon'],
      zh: ['ja','zh'], ru: ['uk','bg','sr','mn']
    };
    if (shared[script?.split('-')[0]]?.includes(locale.split('-')[0])) return locale;
    if (script === 'bn-IN' && /[ৰৱ]/.test(text)) return 'as-IN';
    return script || (locale === 'auto' ? '' : locale);
  }
  // Saved hints only disambiguate shared scripts, never lock the next turn.
  const TENGLISH_RE = /\b(?:namaskaram|ela|elaga|enti|emiti|evaru|ekkada|eppudu|enduku|nuvvu|meeru|nenu|naaku|neeku|cheppu|cheppandi|matladu|unnavu|unnaru|undhi|undi|ledu|kaadu|avunu|kavali|gurinchi|kosam|dhyanam|devudu|dharmam|telugu lo)\b|తెలుగులో\s*(?:మాట్లాడు|చెప్పు|చెప్పండి)/iu;
  const HINGLISH_RE = /\b(?:kaise ho|kya hai|batao|mujhe|hindi mein|hindi me|samjhao|kyunki)\b|हिन्दी\s*में|हिंदी\s*में/iu;
  function resolveTurn(text, providerLang, hint) {
    const sample = String(text || '').trim();
    const request = sample.match(/\b(?:reply|answer|speak|explain|talk)\s+(?:to me\s+)?in\s+([a-z]+)/i);
    const requested = request && labels.get(request[1].toLowerCase());
    if (requested) return requested;
    if (/\p{Script=Telugu}/u.test(sample)) return detect(sample, 'te-IN');
    if (TENGLISH_RE.test(sample)) return 'te-IN';
    if (HINGLISH_RE.test(sample)) return 'hi-IN';
    const provider = normalize(providerLang);
    if (provider !== 'auto') return detect(sample, provider);
    if (/অসমীয়া|[ৰৱ]/u.test(sample)) return 'as-IN';
    if (/मराठी|माझे|मला|आहे|तुम्ही|कसे|आम्ही/u.test(sample)) return 'mr-IN';
    if (/नेपाली|तपाईं|तिमी|कस्तो|छैन|गर्नुहोस्/u.test(sample)) return 'ne-IN';
    if (/हिन्दी|हिंदी|मुझे|आपका|कैसे|हैं/u.test(sample)) return 'hi-IN';
    return detect(sample) ? detect(sample, hint) : 'auto';
  }
  function chunks(text) {
    const parts = [];
    let rest = text.trim();
    while (rest.length > 190) {
      let at = rest.lastIndexOf(' ', 190);
      if (at < 80) at = /[\uD800-\uDBFF]/.test(rest[189]) ? 189 : 190;
      parts.push(rest.slice(0, at));
      rest = rest.slice(at).trimStart();
    }
    if (rest) parts.push(rest);
    return parts;
  }
  function localVoice(code) {
    const voices = window.speechSynthesis?.getVoices().filter(v => v.localService) || [];
    return voices.find(v => v.lang === code) || voices.find(v => v.lang.split(/[-_]/)[0] === code.split('-')[0]);
  }
  function speakLocal(text, code, done, failed) {
    const voice = localVoice(code);
    if (!voice || !window.SpeechSynthesisUtterance) { failed(); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    const stop = () => {
      clearTimeout(timer);
      utterance.onend = utterance.onerror = null;
      window.speechSynthesis.cancel();
    };
    const timer = setTimeout(() => { stop(); failed(); }, Math.max(15000, text.length * 240));
    utterance.onend = () => { clearTimeout(timer); done(); };
    utterance.onerror = () => { clearTimeout(timer); failed(); };
    try { window.speechSynthesis.speak(utterance); }
    catch { stop(); failed(); return; }
    return stop;
  }
  const api = { names, codes, normalize, saved, detect, resolveTurn, chunks, localVoice, speakLocal };
  if (typeof module !== 'undefined') module.exports = api;
  else {
    window.SpiciLocales = api;
    // Chromium populates its voice list asynchronously after the first request.
    window.speechSynthesis?.getVoices();
  }
})();
