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

function explicitAnswer(text) {
  const value = bare(text);
  if (["allow", "అలౌ", "అనుమతించు", "అనుమతించండి"].includes(value)) return true;
  if (["deny", "no", "cancel", "do not allow", "dont allow", "disallow", "వద్దు", "డినై", "ఆపు", "రద్దు"].includes(value)) return false;
  return null;
}

// Small Windows installs lack Whisper. Use only the pending panel's WAV,
// never a second microphone or a transcript from the model.
function windowsAnswer(audio, signal) {
  const command = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Speech
    $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new([cultureinfo]'en-US')
    $phrases = [System.Speech.Recognition.Choices]::new([string[]]@('allow','deny','cancel','no','do not allow',"don't allow",'disallow','hello','a low','allow it','say allow','tonight','the night','denied','deny it','say deny'))
    $grammar = [System.Speech.Recognition.GrammarBuilder]::new()
    $grammar.Culture = $engine.RecognizerInfo.Culture
    $grammar.Append($phrases)
    $engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($grammar))
    $dictation = [System.Speech.Recognition.DictationGrammar]::new()
    $engine.LoadGrammar($dictation)
    $stream = [IO.MemoryStream]::new()
    [Console]::OpenStandardInput().CopyTo($stream)
    $stream.Position = 0
    $engine.SetInputToWaveStream($stream)
    $r = $engine.Recognize()
    if ($r -and $r.Text -in 'deny','cancel','no','do not allow',"don't allow",'disallow') { [Console]::Write('deny') }
    elseif ($r -and $r.Text -eq 'allow' -and $r.Confidence -ge 0.85 -and !$engine.Recognize()) { [Console]::Write('allow') }
    else {
      # Dictation can hear "deny" as "do not". The second pass can only refuse.
      $engine.SetInputToNull()
      $engine.UnloadGrammar($dictation)
      $stream.Position = 0
      $engine.SetInputToWaveStream($stream)
      $refusal = $engine.Recognize()
      if ($refusal -and $refusal.Text -eq 'deny' -and $refusal.Confidence -ge 0.85 -and !$engine.Recognize()) {
        [Console]::Write('deny')
      }
    }
  `;
  return new Promise((resolve, reject) => {
    const exe = require("node:path").join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
    const child = require("node:child_process").execFile(exe,
      ["-NoProfile", "-NonInteractive", "-Command", command],
      { windowsHide: true, timeout: 6000, signal },
      (error, output) => error ? reject(error) : resolve(output));
    child.stdin.on("error", reject);
    child.stdin.end(audio);
  });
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
        const version = this.version;
        const text = await transcribe(audio, signal).catch(() => "");
        if (signal.aborted || version !== this.version) return;
        const result = match ? match(text) : spokenAnswer(text, words);
        if (result !== null && result !== false) answer(result);
        else if (result === false) answer(false);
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
  reset() {
    this.version = (this.version || 0) + 1;
    this.quiet = 0;
    this.speech.reset();
  }
  close() {
    this.controller.abort();
    this.speech.reset();
  }
}
module.exports = { Answer, spokenAnswer, isCarryOn, explicitAnswer, windowsAnswer };
