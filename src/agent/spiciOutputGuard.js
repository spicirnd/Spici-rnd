/**
 * Shared FreeLLMAPI Config, Stage-1 Smart Router & Strict Output Guard
 * Used by both spiciAgent.js (Text Chat) and voice.js (Voice API).
 */

function cleanEnvKey(val) {
  let s = String(val || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/^Bearer\s+/i, '').trim();
}

function normalizeFreeLlmV1Base(rawUrl) {
  let base = cleanEnvKey(rawUrl).replace(/\/+$/, '');
  if (!base) return '';
  base = base.replace(/\/(chat\/completions|voice\/token|images\/generations|models)$/i, '');
  base = base.replace(/\/+$/, '');
  if (!/\/v1$/i.test(base)) {
    base = `${base}/v1`;
  }
  return base;
}

function getFreeLlmConfig() {
  const rawUrl = cleanEnvKey(process.env.FREELLMAPI_BASE_URL || process.env.FREELLMAPI_URL || '');
  const apiKey = cleanEnvKey(process.env.FREELLMAPI_API_KEY || '');
  const v1Base = normalizeFreeLlmV1Base(rawUrl) || 'http://127.0.0.1:31415/v1';

  return {
    isConfigured: Boolean(apiKey || rawUrl),
    baseUrl: v1Base,
    completionsUrl: `${v1Base}/chat/completions`,
    voiceTokenUrl: `${v1Base}/voice/token`,
    imagesUrl: `${v1Base}/images/generations`,
    apiKey,
    chatModel: cleanEnvKey(process.env.FREELLMAPI_MODEL) || 'auto',
    voiceModel: cleanEnvKey(process.env.FREELLMAPI_VOICE_MODEL || process.env.FREELLMAPI_MODEL) || 'auto'
  };
}

/**
 * Strictly reads ONLY message.content (NEVER reasoning_content).
 */
function extractCleanAssistantContent(dataOrContent) {
  const content =
    dataOrContent && typeof dataOrContent === 'object' && 'choices' in dataOrContent
      ? dataOrContent?.choices?.[0]?.message?.content
      : dataOrContent;

  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part && part.thought !== true && part.type !== 'thinking' && part.type !== 'reasoning')
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  if (
    content &&
    typeof content === 'object' &&
    content.thought !== true &&
    content.type !== 'thinking' &&
    content.type !== 'reasoning' &&
    typeof content.text === 'string'
  ) {
    return content.text;
  }
  return '';
}

const REASONING_LEAK_START_RE = /^(?:\s*(?:Here(?:'s| is) (?:a |my )?)?(?:thinking process|internal reasoning|chain of thought)\s*:|(?:\*\*)?(?:Thinking Process|Responding in [A-Za-z]+|Analyze (?:the )?(?:User )?(?:Input|Request)|Identify Key Requirements)(?:\*\*)?\s*:?|1\.\s*(?:\*\*)?Analyze\s+(?:the\s+)?(?:User\s+)?(?:Input|Request)|Role:\s*@spici\b|Constraints:\s*|Request:\s*|Begin immediately with\b|CRITICAL:\s*Never speak\b|We need (?:to )?answer in\b|Let'?s analyze\b)/i;

const REASONING_INLINE_MARKER_RE = /(?:^|\n)\s*(?:(?:Here(?:'s| is) (?:a |my )?)?Thinking Process\s*:|1\.\s*(?:\*\*)?Analyze (?:the )?(?:User )?(?:Input|Request)|2\.\s*(?:\*\*)?Identify (?:Key )?(?:Requirements|Constraints)|3\.\s*(?:\*\*)?(?:Formulate|Draft)\s+(?:Response|Answer)|Role:\s*@spici\b|Constraints:\s*(?:\n|-)|Request:\s*["']|Begin immediately with\b|Draft \d+\s*:|Possible sentences\s*:)/im;

function hasLeakedReasoningMarkers(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  return REASONING_LEAK_START_RE.test(s) || REASONING_INLINE_MARKER_RE.test(s);
}

function stripEmptyMarkdownSections(text) {
  let out = String(text || '');
  // Remove markdown ## headings whose body until the next heading or EOF is empty/whitespace only
  out = out.replace(/(?:^|\n)\s*#{1,6}\s*[^\n]+\s*(?=\n\s*(?:#{1,6}\s+|\*\*[A-Za-z& ]+\*\*\s*$)|\s*$)/g, '');
  // Remove standalone **Section Heading** lines whose body until the next heading or EOF is empty
  out = out.replace(/(?:^|\n)\s*\*\*(?:Direct Answer|Ancient Insight|Ancient & Textual Insight|Modern Science|Historical & Archaeological Evidence|Critical Validation|Key Breakdown|References)\*\*\s*:?\s*(?=\n\s*(?:#{1,6}\s+|\*\*(?:Direct Answer|Ancient Insight|Ancient & Textual Insight|Modern Science|Historical & Archaeological Evidence|Critical Validation|Key Breakdown|References)\*\*)|\s*$)/gi, '');
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function limitSentences(text, maxSentences = 4) {
  const s = String(text || '').trim();
  if (!s) return '';
  const matches = s.match(/[^.!?।]+[.!?।]+(?:\s|$)/g);
  if (!matches || matches.length <= maxSentences) return s;
  return matches.slice(0, maxSentences).join('').trim();
}

const VALID_EVIDENCE_TAG_RE = /\[\[\s*EVIDENCE\s*:\s*(SUPPORTED|PARTIAL|PHILOSOPHICAL|UNSUPPORTED)\s*\]\]/i;
const ANY_EVIDENCE_TAG_RE = /\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi;
const ANY_FOLLOWUPS_TAG_RE = /\[\[\s*FOLLOWUPS\s*:([\s\S]*?)\]\]\s*/gi;
const ANY_MCQ_FOLLOWUPS_TAG_RE = /\[\[\s*MCQ_FOLLOWUPS\s*:([\s\S]*?)\]\]\s*/gi;
const ANY_MAP_PLACE_TAG_RE = /\[\[\s*MAP_PLACE\s*:([\s\S]*?)\]\]/gi;

/**
 * Extracts and removes all `[[TAG_NAME: ...]]` blocks using balanced bracket counting
 * so nested JSON arrays (`]` inside JSON + `]]` closing tag -> `]]]`) never leave a stray `]`.
 */
function extractBalancedTagBlocks(rawText, tagName) {
  const src = String(rawText || '');
  const prefixRe = new RegExp(`\\[\\[\\s*${tagName}\\s*:`, 'gi');
  const payloads = [];
  let cleaned = '';
  let cursor = 0;
  let match;
  while ((match = prefixRe.exec(src)) !== null) {
    cleaned += src.slice(cursor, match.index);
    let i = match.index + 2; // after opening [[
    let depth = 2;
    let inStr = false;
    let escaped = false;
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inStr = false;
        }
      } else {
        if (ch === '"') {
          inStr = true;
        } else if (ch === '[') {
          depth++;
        } else if (ch === ']') {
          depth--;
        }
      }
      i++;
    }
    if (depth === 0) {
      const inner = src.slice(match.index + match[0].length, i - 2).trim();
      payloads.push(inner);
      while (i < src.length && /[ \t\r\n]/.test(src[i]) && src[i] === ' ') i++;
      cursor = i;
      prefixRe.lastIndex = i;
    } else {
      cleaned += src.slice(match.index, match.index + match[0].length);
      cursor = match.index + match[0].length;
    }
  }
  cleaned += src.slice(cursor);
  return { payloads, cleaned: cleaned.replace(/\n{3,}/g, '\n\n').trim() };
}

function normalizeMcqFollowupTags(rawText, { stripAll = false } = {}) {
  const src = String(rawText || '');
  if (!src) return '';
  const { payloads, cleaned } = extractBalancedTagBlocks(src, 'MCQ_FOLLOWUPS');
  if (stripAll) {
    return cleaned;
  }
  let parsedItems = [];
  for (const rawJson of payloads) {
    try {
      const arr = JSON.parse(rawJson);
      if (Array.isArray(arr)) {
        const valid = arr
          .filter((item) => item && typeof item.q === 'string' && Array.isArray(item.options) && item.options.length > 0)
          .slice(0, 3)
          .map((item) => ({
            q: String(item.q).replace(/\s+/g, ' ').trim(),
            options: item.options.map((o) => String(o).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4)
          }));
        if (valid.length) {
          parsedItems = valid;
          break;
        }
      }
    } catch {}
  }
  if (!parsedItems.length) return cleaned;
  const tag = `[[MCQ_FOLLOWUPS: ${JSON.stringify(parsedItems)}]]`;
  return cleaned ? `${cleaned}\n\n${tag}` : tag;
}

function stripRichUiTagsForVoice(rawText) {
  let out = String(rawText || '');
  for (const tag of ['MCQ_FOLLOWUPS', 'PLANNER_WIDGET', 'MEDIA_LIST', 'MAP_CAROUSEL']) {
    out = extractBalancedTagBlocks(out, tag).cleaned;
  }
  return out;
}

function normalizeEvidenceTags(rawText, { stripAll = false } = {}) {
  const src = String(rawText || '');
  if (!src) return '';
  if (stripAll) {
    return src.replace(ANY_EVIDENCE_TAG_RE, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  const match = src.match(VALID_EVIDENCE_TAG_RE);
  const cleaned = src.replace(ANY_EVIDENCE_TAG_RE, '').replace(/^\s*\n+/, '').trim();
  if (!match) return cleaned;
  const level = String(match[1] || '').toUpperCase();
  return cleaned ? `[[EVIDENCE:${level}]]\n${cleaned}` : `[[EVIDENCE:${level}]]`;
}

function normalizeFollowupTags(rawText, { stripAll = false } = {}) {
  const src = String(rawText || '');
  if (!src) return '';
  if (stripAll) {
    return src.replace(ANY_FOLLOWUPS_TAG_RE, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  let chosenItems = [];
  const matches = [...src.matchAll(ANY_FOLLOWUPS_TAG_RE)];
  for (const m of matches) {
    const parts = String(m[1] || '')
      .split('|')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (parts.length > 0) {
      chosenItems = parts.slice(0, 3);
      break;
    }
  }
  const cleaned = src.replace(ANY_FOLLOWUPS_TAG_RE, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!chosenItems.length) return cleaned;
  const tag = `[[FOLLOWUPS: ${chosenItems.join(' | ')}]]`;
  return cleaned ? `${cleaned}\n\n${tag}` : tag;
}

function stripFollowUpResetOpener(text) {
  let out = String(text || '').trim();
  const openerRe = /^(?:(?:namaste|namaskaram|నమస్తే|నమస్కారం|नमस्ते|hello|hi|hey|హలో|హాయ్|नमस्कार)(?:\s*🙏)?[!.,:\s-]*|(?:how\s+(?:can|may)\s+i\s+help\s+you|what\s+can\s+i\s+help\s+you\s+with|how\s+can\s+i\s+assist\s+you|మీకు\s+(?:ఏదైనా|ఎలా)\s+సహాయపడగలను|నేను\s+మీకు\s+ఎలా\s+సహాయపడగలను|मैं\s+आपकी\s+(?:क्या|कैसे)\s+मदद\s+कर\s+सकता\s+हूं)[!.,?\s-]*)+/i;
  const stripped = out.replace(openerRe, '').trim();
  return stripped.length >= 6 ? stripped : out;
}

function inspectAndSanitizeSpiciOutput(rawText, { isVoice = false, expectedLang = '', allowCodeSwitch = false, isFollowUpTurn = false } = {}) {
  let text = String(rawText || '');

  // 1. Strip XML thinking/reasoning blocks (both closed and unclosed)
  text = text
    .replace(/<(?:think|thought|reasoning)>[\s\S]*?<\/(?:think|thought|reasoning)>/gi, '')
    .replace(/<(?:think|thought|reasoning)>[\s\S]*$/gi, '')
    .trim();

  // 2. Detect and recover/strip leaked chain-of-thought or system prompt blocks
  let leaked = false;
  if (hasLeakedReasoningMarkers(text)) {
    leaked = true;
    const explicitFinal = text.match(
      /[\s\S]*?(?:^|\n)\s*(?:\*\*)?(?:Final Answer|Final Response|Final Output|Answer|Response|Output)(?:\*\*)?\s*:\s*([\s\S]+)$/i
    );
    if (explicitFinal && explicitFinal[1] && !hasLeakedReasoningMarkers(explicitFinal[1])) {
      text = explicitFinal[1].trim();
    } else {
      // If reasoning leaked without a clean Final Answer block, check if there is a clean trailing paragraph
      // that does not look like a draft inside thinking notes.
      const paragraphs = text.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
      const lastPara = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1] : '';
      const looksLikeDraftNote = /\b(?:Draft|Option|Possible|Constraint|Analyze|Identify|Need to|Let's|Sentence \d|Word count)\b/i.test(lastPara);
      if (lastPara && !hasLeakedReasoningMarkers(lastPara) && !looksLikeDraftNote && !/^\d+\.\s/.test(lastPara)) {
        text = lastPara.replace(/^["']|["']$/g, '').trim();
      } else {
        text = '';
      }
    }
  }

  // 3. Strip any accidental "Direct Answer" heading labels, raw tool tags, and empty filler lines
  text = text
    .replace(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?Direct Answer(?:\*\*)?\s*:?\s*/gi, '\n')
    .replace(/\[\[\s*(?:google_maps_places|live_web_search)\s*:[\s\S]*?\]\]/gi, '')
    .replace(/[^\n.]*No matching ancient verses[^\n.]*\.?/gi, '')
    .replace(/[^\n.]*No live scientific papers[^\n.]*\.?/gi, '')
    .replace(/[^\n.]*No specific references[^\n.]*\.?/gi, '')
    .replace(/[^\n.]*\bretrieved context\b[^\n.]*\.?/gi, '')
    .replace(/[^\n.]*\bSPICI[_ ]Library\b[^\n.]*\.?/gi, '')
    .replace(/[^\n.]*\bspici_knowledge_bundle(?:\.json)?\b[^\n.]*\.?/gi, '')
    .replace(/\n*\[Sources?:[^\]]*\]\s*/gi, '')
    .trim();

  // 4. Scrub leaked internal model / provider names
  text = text
    .replace(/\b(?:FreeLLMAPI|Gemini|Groq|OpenAI|OpenRouter|Nemotron|NVIDIA|Anthropic|Claude|Qwen|Llama|DeepSeek)\b/gi, 'Spici AI')
    .replace(/(?:నెమోట్రాన్|నెమotron|ఎన్విడియా)/g, 'స్పైసీ')
    .replace(/[\u0966-\u096F\u09E6-\u09EF\u0AE6-\u0AEF]/g, (ch) => String((ch.charCodeAt(0) - (ch >= '\u0AE6' ? 0x0AE6 : ch >= '\u09E6' ? 0x09E6 : 0x0966))))
    .trim();
  if (/[\u0C00-\u0C7F]{8,}/.test(text)) {
    text = text.replace(/[\u0900-\u097F\u0980-\u09FF\u0A80-\u0AFF]+/g, '');
  }

  // 5. Remove any headings left empty after stripping fillers and ensure Markdown headings start on new lines
  text = stripEmptyMarkdownSections(text);
  if (!isVoice && text) {
    text = text.replace(/([^\n])\s+(#{2,3}\s+)/g, '$1\n\n$2');
  }

  // 5b. Normalize or strip [[EVIDENCE:...]], [[MCQ_FOLLOWUPS:...]] & [[FOLLOWUPS:...]] tags (strip completely in voice mode)
  text = normalizeEvidenceTags(text, { stripAll: isVoice });
  text = normalizeMcqFollowupTags(text, { stripAll: isVoice });
  text = normalizeFollowupTags(text, { stripAll: isVoice });

  // 5c. On follow-up turns, strip accidental repeated greetings or reset openers
  if (isFollowUpTurn && text) {
    text = stripFollowUpResetOpener(text);
  }

  // 6. Voice-mode strict formatting cleanup
  if (isVoice && text) {
    text = stripRichUiTagsForVoice(text)
      .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
      .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '')
      .replace(/\[\[\s*MAP_PLACE\s*:([^|\]]+)\|([^|\]]*)\|[^\]]+\]\]/gi, '$1 ($2)')
      .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\bwww\.\S+/gi, '')
      .replace(/\bdoi:\s*\S+/gi, '')
      .replace(/\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/gi, '')
      .replace(/(?:^|\n|\s)(?:#{1,6}\s*|\*\*)?(?:Direct Answer|Ancient Insight|Ancient & Textual Insight|Ancient Knowledge & Evidence|Modern Science|Historical & Archaeological Evidence|Modern Science & Historical Evidence|Critical Validation|Evidence Analysis & Comparison|Key Breakdown|References|ప్రాచీన జ్ఞానం(?:\s*&\s*ఆధారాలు)?|ఆధునిక విజ్ఞానం(?:\s*&\s*చారిత్రక ఆధారాలు)?|ఆధారాల విశ్లేషణ(?:\s*&\s*పోలిక)?|ఆధారాలు|प्राचीन ज्ञान(?:\s*और\s*प्रमाण)?|आधुनिक विज्ञान(?:\s*और\s*ऐतिहासिक प्रमाण)?|प्रमाण विश्लेषण(?:\s*और\s*तुलना)?|संदर्भ)(?:\*\*)?\s*:?\s*/gi, ' ')
      .replace(/[*_`~#>|]+/g, '')
      .replace(/^\s*[-•●▪]\s+/gm, '')
      .replace(/^\s*\d+\.\s+/gm, '')
      .replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

    text = limitSentences(text, 5);
  }

  // 7. Detect degenerate token/character/sentence repetition loops
  const spacedRepRe = /(\S+(?:\s+\S+){0,2})(?:\s+\1){4,}/u;
  const unspacedRepRe = /([A-Za-z\u0900-\u0DFF]{2,16})\1{4,}/u;
  const sentenceRepRe = /([^\n]{12,180}?)(?:\s*\n+\s*|\s+)\1(?:\s*\n+\s*|\s+)\1/u;
  const degenerateRepetition = spacedRepRe.test(text) || unspacedRepRe.test(text) || sentenceRepRe.test(text);
  if (degenerateRepetition) {
    text = text
      .replace(/(\S+(?:\s+\S+){0,2})(?:\s+\1){3,}[\s\S]*/u, '')
      .replace(/[A-Za-z\u0900-\u0DFF]{0,16}([A-Za-z\u0900-\u0DFF]{2,16})\1{3,}[\s\S]*/u, '')
      .replace(/([^\n]{12,180}?)(?:\s*\n+\s*|\s+)\1(?:\s*\n+\s*|\s+)\1[\s\S]*/u, '$1')
      .trim();
    // Trim trailing partial/broken sentence left before loop
    const lastEnd = Math.max(text.lastIndexOf('.'), text.lastIndexOf('!'), text.lastIndexOf('?'), text.lastIndexOf('।'));
    if (lastEnd > 40) {
      text = text.slice(0, lastEnd + 1).trim();
    }
  }

  // 8. Detect CJK/Hangul/foreign script corruption & non-target language drift in Indian/English responses
  const langPrefix = String(expectedLang || '').toLowerCase();
  const isCodeSwitchMode = Boolean(allowCodeSwitch || langPrefix === 'tenglish' || langPrefix === 'hinglish');
  let scriptCorrupted = false;
  let languageDrifted = false;
  if (text && !isCodeSwitchMode) {
    const bodyWithoutRefs = text.split(/\n#{1,3}\s*(?:References|ఆధారాలు|संदर्भ)\b/i)[0] || text;
    const bodyNoUrls = bodyWithoutRefs.replace(/https?:\/\/\S+/gi, '').replace(/\[[A-Z]+-\d+\]/g, '');
    if (langPrefix.startsWith('te')) {
      const hasForeignScript = /[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0900-\u09FF\u0A00-\u0AFF\u0B00-\u0BFF\u0C80-\u0DFF\u0400-\u04FF\u0600-\u06FF]/.test(text);
      const hasMixedWord = /(?:[A-Za-z_’']+[\u0C00-\u0C7F]|[\u0C00-\u0C7F][A-Za-z_’']+)/.test(text);
      scriptCorrupted = hasForeignScript || hasMixedWord;
      const asciiWords = bodyNoUrls.match(/\b[A-Za-z]{3,}\b/g) || [];
      const teluguChars = (bodyNoUrls.match(/[\u0C00-\u0C7F]/g) || []).length;
      languageDrifted = teluguChars < 25 || asciiWords.length > Math.max(25, Math.floor(teluguChars * 0.25));
    } else if (langPrefix.startsWith('hi')) {
      const hasForeignScript = /[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0980-\u0AFF\u0B00-\u0DFF\u0400-\u04FF\u0600-\u06FF]/.test(text);
      const hasMixedWord = /(?:[A-Za-z_’']+[\u0900-\u097F]|[\u0900-\u097F][A-Za-z_’']+)/.test(text);
      scriptCorrupted = hasForeignScript || hasMixedWord;
      const asciiWords = bodyNoUrls.match(/\b[A-Za-z]{3,}\b/g) || [];
      const hindiChars = (bodyNoUrls.match(/[\u0900-\u097F]/g) || []).length;
      languageDrifted = hindiChars < 25 || asciiWords.length > Math.max(25, Math.floor(hindiChars * 0.25));
    } else if (langPrefix.startsWith('en')) {
      scriptCorrupted = /[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0400-\u04FF\u0600-\u06FF\u0C00-\u0C7F\u0900-\u097F]/.test(text);
    }
  } else if (text && isCodeSwitchMode) {
    // Even in Tenglish/Hinglish code-switching, block CJK/Hangul/Cyrillic/Arabic corruption
    scriptCorrupted = /[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0400-\u04FF\u0600-\u06FF]/.test(text);
  }

  return {
    text,
    leaked,
    scriptCorrupted,
    languageDrifted,
    degenerateRepetition
  };
}

function stripForeignScriptNoise(text, expectedLang = '') {
  const s = String(text || '');
  const lp = String(expectedLang || '').toLowerCase();
  if (lp.startsWith('te')) {
    return s
      .replace(/[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0900-\u09FF\u0A00-\u0AFF\u0B00-\u0BFF\u0C80-\u0DFF\u0400-\u04FF\u0600-\u06FF]+/g, '')
      .replace(/[A-Za-z_’']+(?=[\u0C00-\u0C7F])|(?<=[\u0C00-\u0C7F])[A-Za-z_’']+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  if (lp.startsWith('hi')) {
    return s
      .replace(/[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0980-\u0AFF\u0B00-\u0DFF\u0400-\u04FF\u0600-\u06FF]+/g, '')
      .replace(/[A-Za-z_’']+(?=[\u0900-\u097F])|(?<=[\u0900-\u097F])[A-Za-z_’']+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return s.replace(/[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF\u0400-\u04FF\u0600-\u06FF]+/g, '').replace(/\s{2,}/g, ' ').trim();
}

function sanitizeSpiciOutput(rawText, { isVoice = false } = {}) {
  return inspectAndSanitizeSpiciOutput(rawText, { isVoice }).text;
}

/**
 * Stage 1 Smart Router:
 * Routes ONLY short greetings, thanks, or bot-identity questions to `casual_fast`.
 * Routes ALL factual, spiritual, historical, scientific, comparison, and follow-up
 * expansion prompts ("explain in detail", "elaborate", "tell me more", "why", "how", "compare")
 * to `dual_analysis`.
 */
function classifySpiciStage1Route(queryText = '', { isBanterComment = false, media = null, teamMode = false, activeSkill = null } = {}) {
  if (isBanterComment) return 'casual_fast';
  const q = String(queryText || '')
    .replace(/@spici\b/gi, ' ')
    .replace(/\bfrist\b/gi, 'first')
    .replace(/\bhow\s+is\s+first\s+born\b/gi, 'who was born first')
    .trim();
  if (!q) return 'casual_fast';
  if (media || teamMode || activeSkill) return 'dual_analysis';

  const wordCount = q.split(/\s+/).filter(Boolean).length;

  const greetingRe = /^(?:hi+|hello+|hey+|yo+|sup+|namaste|namaskaram|నమస్తే|నమస్కారం|नमस्ते|హలో|హాయ్|good\s*(?:morning|afternoon|evening|night)|how are you|ela unnav|ela unnaru|kaise ho|kya haal)[\s!.,?🙏]*$/i;
  const thanksRe = /^(?:thanks?(?:\s+you)?|thx|ty|ok(?:ay)?|cool|great|nice|awesome|got\s*it|bye|goodbye|ధన్యవాదాలు|धन्यवाद|शुक्रिया)[\s!.,?🙏]*$/i;
  const identityOrFeatureRe = /^(?:(?:hi+|hello+|hey+|namaste|నమస్తే|नमस्ते)[\s,!.]*)?(?:(?:who|what)\s+are\s+you|what\s+can\s+you\s+do(?:\s+for\s+me)?|what\s+are\s+your\s+features|your\s+features|introduce\s+yourself|tell\s+me\s+about\s+yourself|how\s+do\s+you\s+work|what\s+is\s+spici|spici\s+(?:nee\s+)?features.*|నీ\s*ఫీచర్స్(?:\s*ఏంటో\s*చెప్పు)?|స్పైసీ\s*నీ\s*ఫీచర్స్.*|నీ\s*గురించి\s*చెప్పు|నువ్వు\s*ఎవరు|ఏం\s*చేయగలవు|तुम\s*कौन\s*हो|आप\s*क्या\s*कर\s*सकते\s*हैं|फीचर्स.*)[\s!.,?]*$/i;

  const factualOrExpansionRe = /\b(?:explain\s+in\s+detail|in\s+detail|elaborate|tell\s+me\s+more|more\s+details?|go\s+deeper|expand|why|how|compare|versus|vs|who\s+born\s+first|who\s+was\s+born\s+first|born\s+first|first\s+born|timeline|history|historical|evidence|science|scientific|spiritual|religion|religious|rama|ram|jesus|krishna|buddha|shiva|vedas?|gita|bible|quran|meditation|dhyana|yoga|ayurveda|code|coding|program|python|javascript|explain)\b/i;

  if (!factualOrExpansionRe.test(q) && (greetingRe.test(q) || thanksRe.test(q) || (wordCount <= 12 && identityOrFeatureRe.test(q)))) {
    return 'casual_fast';
  }

  return 'dual_analysis';
}

/**
 * Splits streamed LLM tokens into natural spoken clauses/sentences for ultra-low-latency TTS.
 * Emits immediately on sentence terminators (. ? ! ।) or after >=6 words on comma/semicolon pauses.
 */
function createVoiceClauseSplitter(onClause) {
  let buf = '';
  let emittedAny = false;

  const cleanClause = (s) => String(s || '')
    .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
    .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '')
    .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_`~#>|]+/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  const tryEmit = () => {
    while (buf.length > 0) {
      // Strip complete internal tags and inline reference-only links before checking punctuation boundaries
      buf = buf
        .replace(/\[\[\s*(?:EVIDENCE|FOLLOWUPS)\s*:[\s\S]*?\]\]\s*/gi, '')
        .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '');
      if (!buf.trim()) {
        buf = '';
        break;
      }
      // Hold incomplete [[EVIDENCE:...]] / [[FOLLOWUPS:...]] / [source](...) brackets before emitting
      if (/\[\[[^\]]*$/.test(buf) || /\[[^\]]*\]\([^)]*$/.test(buf)) {
        break;
      }
      // 1. Full sentence boundary (. ? ! । or newline) — never emit 1-2 word micro-fragments mid-turn
      const strongMatch = buf.match(/^([\s\S]*?(?:[.!?।]+|\n+))(?:\s+|$)/);
      if (strongMatch) {
        const candidate = strongMatch[1];
        const wordCount = cleanClause(candidate).split(/\s+/).filter(Boolean).length;
        if (wordCount >= 3) {
          buf = buf.slice(strongMatch[0].length);
          const cleaned = cleanClause(candidate);
          if (cleaned) {
            emittedAny = true;
            if (typeof onClause === 'function') onClause(cleaned);
          }
          continue;
        }
      }
      // 2. Only split an unpunctuated long run-on sentence at ~14+ words
      const words = cleanClause(buf).split(/\s+/).filter(Boolean);
      if (words.length >= 14) {
        const cutIdx = buf.lastIndexOf(' ');
        if (cutIdx > 10) {
          const head = buf.slice(0, cutIdx);
          buf = buf.slice(cutIdx + 1);
          const cleaned = cleanClause(head);
          if (cleaned) {
            emittedAny = true;
            if (typeof onClause === 'function') onClause(cleaned);
          }
          continue;
        }
      }
      break;
    }
  };

  return {
    push(delta) {
      if (!delta) return;
      buf += String(delta);
      tryEmit();
    },
    flush() {
      tryEmit();
      const rem = cleanClause(buf);
      buf = '';
      if (rem) {
        emittedAny = true;
        if (typeof onClause === 'function') onClause(rem);
      }
      return rem;
    }
  };
}

module.exports = {
  cleanEnvKey,
  normalizeFreeLlmV1Base,
  getFreeLlmConfig,
  extractCleanAssistantContent,
  inspectAndSanitizeSpiciOutput,
  sanitizeSpiciOutput,
  stripForeignScriptNoise,
  classifySpiciStage1Route,
  createVoiceClauseSplitter
};
