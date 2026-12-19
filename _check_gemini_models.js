require('dotenv').config();
const fs = require('fs');

const key = (process.env.GEMINI_API_KEY || '').trim();
const prompt = 'రాముడి ముత్తాత పేరు ఏమిటి? ఒక్క చిన్న వాక్యంలో తెలుగులో మాత్రమే చెప్పు.';

(async () => {
  const lr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
  const ld = await lr.json().catch(() => ({}));
  const genModels = (ld.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter((n) => /gemini/i.test(n) && !/embedding|imagen|veo|tts|audio|live/i.test(n));

  console.log('AVAILABLE GEMINI TEXT MODELS:', genModels.join(', ') || JSON.stringify(ld).slice(0, 200));

  const toTest = genModels.filter((n) => /flash/i.test(n)).slice(0, 4);
  for (const m of toTest) {
    const t0 = Date.now();
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 120 }
          })
        }
      );
      const d = await r.json().catch(() => ({}));
      const txt = (d?.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought)
        .map((p) => p.text || '')
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      const err = d?.error?.message || '';
      console.log(`${r.status} | ${m.padEnd(28)} | ${String(Date.now() - t0).padStart(4)}ms | ${txt || err.slice(0, 110)}`);
    } catch (e) {
      console.log(`ERR | ${m.padEnd(28)} | ${Date.now() - t0}ms | ${e.message}`);
    }
  }

  console.log('\n=== spiciAgent.js (3045-3125) ===');
  const lines = fs.readFileSync('src/agent/spiciAgent.js', 'utf8').split(/\r?\n/);
  for (let i = 3044; i < Math.min(3125, lines.length); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
})();