const test = require("node:test");
const assert = require("node:assert/strict");
const { Listener } = require("../app/wake");
const { desktopRequest } = require("../app/desktop-voice");
const { needsReview } = require("../app/controls/guard");
const { explicitAnswer, Answer, windowsAnswer } = require("../app/controls/answer");
const { recycleImage } = require("../app/explorer-image");
const { Gemini } = require("../app/gemini");
const { LocalCommands, local, validate } = require("../app/commands");
const { instantVoiceTask } = require("../app/desktop-voice");
const { ControlChoice } = require("../app/control-choice");
const { Guard } = require("../app/controls/guard");
const { TaskFiles } = require("../app/task-files");

test("English and Telugu utterances resolve to the same desktop operation", () => {
  const parse = text => require("../app/task-plan").planRequest(text, "win32") ||
    desktopRequest(text, "win32") || local(text, "te", "win32");
  for (const [english, telugu] of [
    ["open chrome", "క్రోమ్ ఓపెన్ చేయ్"],
    ["open notepad", "నోట్‌ప్యాడ్ ఓపెన్ చేయ్"],
    ["new tab", "కొత్త ట్యాబ్ తెరువు"],
    ["next tab", "తర్వాతి ట్యాబ్"],
    ["previous tab", "ముందు ట్యాబ్"],
    ["zoom in", "జూమ్ ఇన్"],
    ["find", "ఈ పేజీలో వెతుకు"],
    ["open youtube in a new tab", "కొత్త ట్యాబ్‌లో యూట్యూబ్ తెరువు"],
    ["scroll down a page", "ఒక పేజీ కిందకి స్క్రోల్ చేయి"],
    ["scroll up half a page", "సగం పేజీ పైకి స్క్రోల్ చేయి"],
  ]) {
    assert.ok(parse(english), english);
    assert.deepEqual(parse(telugu), parse(english), telugu);
  }
  assert.deepEqual(parse("టైప్ చేయి File Explorer open chey"), { action: "type", text: "File Explorer open chey" });
  assert.deepEqual(parse("undo"), { kind: "local", step: { action: "press", text: "primary+z" } });
  assert.equal(parse("Notepad kholo aur Chrome kholo").steps.length, 2);
  assert.equal(parse("Aadha page neeche scroll karo").pages, 0.5);
  assert.equal(parse("Naye tab mein YouTube kholo").destination.site, "youtube");
});

test("only repeat a successful scroll in the same window for 15 seconds", () => {
  let window = 1, now = 0;
  const commands = new LocalCommands(() => now, () => window);
  const scroll = { action: "scroll", dy: -600 };
  commands.completed(scroll);
  assert.deepEqual(commands.peek("again"), scroll);
  assert.equal(commands.peek("ఇంకొంచెం").dy, -300);
  assert.equal(commands.peek("a little more").dy, -300);
  assert.deepEqual(commands.peek("another page"), scroll);
  assert.equal(commands.peek("scroll down 2").dy, 400);
  window++;
  assert.equal(commands.peek("again"), undefined);
  commands.completed(scroll);
  now = 15000;
  assert.equal(commands.peek("మళ్లీ"), undefined);
  assert.equal(commands.peek("one more page").pages, 1);
  commands.completed(scroll);
  commands.completed({ action: "click" });
  assert.equal(commands.peek("again"), undefined);
});

test("spoken choices require an existing native binding", () => {
  const choice = new ControlChoice();
  const task = desktopRequest("Review బటన్ మీద మౌస్ పెట్టు", "win32");
  assert.equal(task.gesture, "move");
  assert.equal(choice.match("కుడి వైపుది"), undefined);
  choice.offer(task, [{ id: "1", window: 4 }, { id: "2", window: 4 }]);
  assert.equal(choice.match("Right wala").position, "right");
  assert.equal(choice.match("కుడి వైపుది").position, "right");
  choice.remember({ window: 4, control: { id: "2", name: "Review", role: "button" } }, { x: 3, y: 5 });
  const click = choice.match("దానిపై క్లిక్ చేయి");
  assert.equal(click.anchor.id, "2");
  assert.ok(choice.accept(click));
  assert.equal(choice.accept(click), false);
});

test("hands-free guard prompts once for sensitive actions and rejects a switched window", async () => {
  let window = 1, switchWindow = false;
  const prompts = [];
  const guard = new Guard({
    access: { close() {} }, activeWindow: () => window, front: () => ({ id: "explorer.exe" }),
    reviewMode: () => "never", delay: async () => {}, read: async () => "same", patchMatches: () => true,
    approve: async proposal => {
      prompts.push(proposal.kind);
      if (switchWindow) window++;
      return true;
    },
  });
  const check = async () => {};
  for (const step of [{ action: "open", text: "files" }, { action: "scroll", dy: 600 }, { action: "press", text: "ctrl+tab" }])
    await guard.before(step, check);
  assert.deepEqual(prompts, []);
  for (const target of ["Send", "పంపు", "Upload", "Delete", "Pay", "Allow"]) {
    guard.reset();
    await guard.before({ action: "click", target, x: 1, y: 2 }, check);
  }
  assert.deepEqual(prompts, ["send", "send", "send", "delete", "pay", "agree"]);
  switchWindow = true;
  guard.reset();
  await assert.rejects(guard.before({ action: "press", text: "delete" }, check), e => e.changed && e.reviewed);
  assert.equal(prompts.length, 7);
});

test("reviewed file cannot be substituted by name or by a changed selection", async t => {
  let inode = 1;
  t.mock.method(require("node:fs/promises"), "lstat", async () => ({
    ino: inode, dev: 5, size: 5, mtimeMs: 3, ctimeMs: 4, isFile: () => true, isSymbolicLink: () => false,
  }));
  const files = new TaskFiles(() => "");
  const { signal } = new AbortController();
  await files.remember("one.jpg", signal);
  const bound = await files.snapshot("", signal);
  await files.recheck(bound, signal);
  inode++;
  await assert.rejects(files.recheck(bound, signal), /changed/);
  inode--;
  await files.remember("two.jpg", signal);
  await assert.rejects(files.recheck(bound, signal), /changed/);
});

test("Gemini dispatches completed routine transcripts once and drops interrupted speech", async () => {
  const actions = [];
  const client = Object.assign(session(), {
    direct: true, arm() {}, activeTarget: () => 5,
    desktopRequest: text => desktopRequest(text, "win32") || instantVoiceTask(local(text, "te", "win32")),
    performDesktop: async task => { actions.push(task.step ? validate([task.step])[0] : task); return "Done"; },
  });
  try {
    await client.receive({ started: true, transcript: "open Chrome" });
    assert.equal(actions.length, 0);
    await client.receive({ interrupted: true });
    for (const transcript of ["ఫైల్ ఎక్స్‌ప్లోరర్ ఓపెన్ చేయి", "తర్వాతి ట్యాబ్", "scroll down"]) {
      await client.receive({ started: true, transcript, ended: true });
      await client.receive({ ended: true });
    }
    assert.deepEqual(actions, [{ action: "open", text: "files" }, { action: "press", text: "ctrl+tab" }, { kind: "scroll", dy: 600 }]);
  } finally { client.close(); }
});

test("a declined step discards the turn and keeps active voice clients listening until close", () => {
  for (const Client of [require("../app/chat-completions"), require("../app/local-vision")]) {
    const client = new Client("", { voiceSession: true, cancel() {}, done() {}, error: assert.fail });
    const pending = new AbortController();
    client[Client.name === "LocalVision" ? "round" : "turn"] = pending;
    let received = 0;
    client.speech.push = () => received++;
    client.fail("Action cancelled");
    assert.equal(pending.signal.aborted, true);
    client.audio(Buffer.alloc(640));
    client.close();
    client.audio(Buffer.alloc(640));
    assert.equal(received, 1);
  }
});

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
