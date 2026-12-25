// Hears “Allow” or the other button while a question is open. Speech becomes
// text on this computer, even when a live model was listening before.
const { Speech } = require("../speech");

const bare = (text) =>
  String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const refusals = [
  "deny",
  "no",
  "nope",
  "cancel",
  "stop",
  "reject",
  "decline",
  "dont",
  "dont allow",
  "dont do it",
  "no thanks",
  "not now",
  "vaddu",
  "oddu",
  "kaadu",
  "kadu",
  "nahi",
  "nahin",
  "mat karo",
  "ruko",
  "aapu",
  "aagu",
  "వద్దు",
  "కాదు",
  "ఆపు",
  "ఆగు",
  "రద్దు",
  "नहीं",
  "नही",
  "रुको",
  "मत करो",
  "बंद करो",
];
const approvals = [
  "allow",
  "yes",
  "yeah",
  "yep",
  "ok",
  "okay",
  "ok continue",
  "okay continue",
  "continue",
  "accept",
  "proceed",
  "go ahead",
  "sure",
  "confirm",
  "approve",
  "carry on",
  "haan",
  "ha",
  "avunu",
  "sare",
  "అవును",
  "సరే",
  "అనుమతించు",
  "ఓకే",
  "కంటిన్యూ",
  "యాక్సెప్ట్",
  "हां",
  "हांजी",
  "ठीक है",
  "कर दो",
];
const carryOns = [
  "carry on",
  "continue",
  "resume",
  "go on",
  "keep going",
  "start again",
  "take over",
  "koni saaginchu",
  "konasaginchu",
  "కొనసాగించు",
  "కంటిన్యూ",
  "మళ్ళీ మొదలు పెట్టు",
  "जारी रखो",
  "aage badho",
  "chalu karo",
];
const hasPhrase = (said, list) =>
  list.some((p) => said === p || (" " + said + " ").includes(" " + p + " "));

// Saying no/deny always wins if both appear in one phrase.
function spokenAnswer(text, { yes, no }) {
  const said = bare(text);
  if (!said) return null;
  if (said === bare(no) || hasPhrase(said, refusals)) return false;
  if (said === bare(yes) || hasPhrase(said, approvals)) return true;
  return null;
}

function isCarryOn(text) {
  const said = bare(text);
  if (!said || hasPhrase(said, refusals)) return false;
  return hasPhrase(said, carryOns);
}

class Answer {
  constructor({ rate, words, transcribe, answer, level, match }) {
    this.controller = new AbortController();
    // Whatever was being said when the question appeared isn't an answer to it.
    this.quiet = 0;
    const { signal } = this.controller;
    this.level = level;
    this.speech = new Speech(
      () => {},
      async (audio) => {
        const text = await transcribe(audio, signal).catch(() => "");
        if (signal.aborted) return;
        const result = match ? match(text) : spokenAnswer(text, words);
        if (result !== null && result !== false) answer(result);
        else if (result === false && !match) answer(false);
      },
      undefined,
      rate,
    );
  }
  audio(bytes) {
    if (this.controller.signal.aborted) return;
    const data = Buffer.from(bytes);
    if (this.quiet < 8) {
      let peak = 0;
      for (let i = 0; i + 1 < data.length; i += 2)
        peak += data.readInt16LE(i) ** 2;
      this.quiet = peak / (data.length / 2) < 380 ** 2 ? this.quiet + 1 : 0;
      return;
    }
    this.speech.push(data);
  }
  close() {
    this.controller.abort();
    this.speech.reset();
  }
}
module.exports = { Answer, spokenAnswer, isCarryOn };
