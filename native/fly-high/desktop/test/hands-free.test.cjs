const test = require("node:test");
const assert = require("node:assert/strict");
const { Listener } = require("../app/wake");
const { desktopRequest } = require("../app/desktop-voice");
const { needsReview } = require("../app/controls/guard");
const { explicitAnswer, Answer, windowsAnswer } = require("../app/controls/answer");
const { recycleImage } = require("../app/explorer-image");
const { Gemini } = require("../app/gemini");

test("wake prefix is required when armed, including Telugu", () => {
  const listener = new Listener();
  for (const phrase of ["hey fly high", "Hey FlyHigh!", "హే ఫ్లై హై"]) {
    assert.equal(listener.hear(phrase, 1, true), "wake");
    assert.equal(listener.hear("scroll down", 2, true), undefined);
    assert.equal(listener.hear(phrase + " open file explorer", 3, true), "open files");
  }
  assert.equal(listener.hear("హే ఫ్లై హై, కిందకి స్క్రోల్ చేయి", 4, true), "scroll down");
  assert.equal(listener.hear("please hey fly high", 5, true), undefined);
});

test("routine commands are local without review", () => {
  for (const phrase of ["Open File Explorer", "ఫైల్ ఎక్స్‌ప్లోరర్ ఓపెన్ చేయి", "file explorer open cheyyi"]) {
    const task = desktopRequest(phrase, "win32");
    assert.deepEqual(task, { kind: "local", step: { action: "open", text: "files" } });
    assert.equal(needsReview(task.step), false);
  }
  for (const phrase of ["scroll down", "స్క్రోల్ డౌన్ చేయి", "కిందకి స్క్రోల్ చెయ్యి"]) {
    assert.deepEqual(desktopRequest(phrase, "win32"), { kind: "scroll", dy: 600 });
    assert.equal(needsReview({ action: "scroll", dy: 600 }), false);
  }
});

test("only standalone image commands select the recycle path", () => {
  for (const phrase of ["delete the selected image", "ఈ ఫోటోని డిలీట్ చేయి", "selected image delete chey"])
    assert.equal(desktopRequest(phrase, "win32")?.kind, "recycle_image");
  for (const phrase of ["don't delete this image", "type delete this image", "delete all pictures", "delete this image and open files"])
    assert.notEqual(desktopRequest(phrase, "win32")?.kind, "recycle_image");
});

test("one confirmation binds path, identity, window and cancellation", async () => {
  for (const mode of ["allow", "deny", "change", "replace", "focus", "stop", "multiple", "folder", "wrong type"]) {
    const controller = new AbortController();
    const file = "C:\\Pictures\\one.jpg";
    let approvals = 0;
    const trashed = [];
    const result = recycleImage({
      active: () => mode === "focus" && approvals ? 2 : 1,
      signal: controller.signal,
      select: async () => {
        if (mode === "multiple") throw Error();
        if (mode === "wrong type") return file + ".exe";
        return mode === "change" && approvals ? file + ".png" : file;
      },
      stat: async () => ({ isFile: () => mode !== "folder", ino: mode === "replace" && approvals ? 2n : 1n }),
      approve: async ({ step }) => {
        assert.equal(step.text, file);
        approvals++;
        if (mode === "stop") controller.abort();
        return mode !== "deny";
      },
      trash: async (target) => trashed.push(target),
    });
    if (["allow", "deny"].includes(mode)) await result;
    else await assert.rejects(result);
    assert.deepEqual(trashed, mode === "allow" ? [file] : []);
    assert.equal(approvals, ["multiple", "folder", "wrong type"].includes(mode) ? 0 : 1);
  }
});

test("only explicit speech answers a current prompt", async () => {
  assert.equal(explicitAnswer("Allow."), true);
  assert.equal(explicitAnswer("Deny"), false);
  assert.equal(explicitAnswer("అనుమతించు"), true);
  assert.equal(explicitAnswer("వద్దు"), false);
  for (const phrase of ["carry on", "say allow", "allow and delete", "yes", "do not allow"])
    assert.notEqual(explicitAnswer(phrase), true);
  const replies = [];
  const input = new Answer({ match: explicitAnswer, transcribe: async text => text, answer: value => replies.push(value) });
  await input.speech.submit("deny");
  const pending = input.speech.submit("allow");
  input.reset();
  await pending;
  const expired = input.speech.submit("allow");
  input.close();
  await expired;
  assert.deepEqual(replies, [false]);
});

test("Windows review accepts synthetic Deny without approving similar speech", {
  skip: process.platform !== "win32",
}, async () => {
  const { execFileSync } = require("node:child_process");
  const synth = `
    Add-Type -AssemblyName System.Speech
    $voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    $wav = [IO.MemoryStream]::new()
    $voice.SetOutputToWaveStream($wav)
    $voice.Speak($env:TEST_PHRASE)
    $voice.SetOutputToNull()
    [Console]::OpenStandardOutput().Write($wav.ToArray(), 0, $wav.Length)
  `;
  for (const [phrase, expected] of [
    ["Deny", false], ["Allow", true], ["Do not allow", false],
    ["Tonight", null], ["The night", null], ["Say allow", null],
  ]) {
    const audio = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", synth], {
      windowsHide: true, env: { ...process.env, TEST_PHRASE: phrase },
    });
    const result = await windowsAnswer(audio, new AbortController().signal);
    assert.equal(explicitAnswer(result), expected, phrase);
  }
});

function session() {
  return Object.assign(Object.create(Gemini.prototype), {
    streaming: true, voiceSession: true, seen: new Set(),
    status() {}, done() {}, cancel() {}, renewIfIdle() {},
  });
}

test("scroll once in the original foreground window only", async () => {
  const client = session();
  const actions = [];
  client.performDesktop = async task => { actions.push(task); return "Done"; };
  client.activeTarget = () => 1;
  for (const foreground of [1, 2]) {
    const turn = client.turn = { foreground, rounds: 0, desktop: desktopRequest("scroll down", "win32"), controller: new AbortController() };
    await client.localDesktop(turn, []);
    await client.localDesktop(turn, []);
  }
  assert.deepEqual(actions, [{ kind: "scroll", dy: 600 }]);
});

test("disconnect drops the pending turn and close cancels retries", async () => {
  const client = session();
  let connects = 0;
  client.connect = async () => { connects++; client.ready = true; };
  const controller = new AbortController();
  client.turn = { controller };
  client.fail("Gemini Live disconnected.");
  assert.equal(controller.signal.aborted, true);
  await new Promise(resolve => setTimeout(resolve, 1550));
  assert.equal(connects, 1);
  client.fail("Gemini Live disconnected.");
  client.close();
  await new Promise(resolve => setTimeout(resolve, 1550));
  assert.equal(connects, 1);
});
