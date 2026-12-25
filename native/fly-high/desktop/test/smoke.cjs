// Exercise the real Electron renderers against a fresh, temporary profile.
const { app, BrowserWindow, session } = require("electron");
const { mkdtempSync } = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const root = mkdtempSync(path.join(tmpdir(), "spici-desktop-test-"));
app.setPath("userData", root);
app.setPath("sessionData", root);
app.setPath("documents", root);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("mute-audio");
app.on("browser-window-created", (_, win) => {
  win.setOpacity(0);
  win.setSkipTaskbar(true);
  win.webContents.on("console-message", details => {
    if (details.level === "error") fail(Error(details.message));
  });
});
function fail(error) {
  console.error(error.stack || error);
  app.exit(1);
}
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
setTimeout(() => fail(Error("Desktop did not load")), 25000);
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["https://*/*","http://*/*"] },
    (_, callback) => callback({ cancel: true }));
  const find = name => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith("/" + name + ".html"));
  let win;
  for(let i=0;i<150 && !win;i++) { await wait(100); win=find("fly-high"); }
  assert.ok(win && find("bar"), "Dashboard and floating bar loaded");
  await wait(500);
  const run = expression => win.webContents.executeJavaScript(expression);
  const state = await run('pilot.send("state")');
  assert.equal(state.provider, "local");
  assert.equal(state.review, "matters");
  assert.equal(state.studio.persist, false);
  assert.ok(!state.active && !state.shareDesktop && !state.rememberChats && !state.analyticsSupported);
  assert.ok(await run('document.querySelector("strong img").naturalWidth > 0 && document.title === "Fly High"'));
  assert.ok(await run('["home","voice","models","tasks","history","home"].every(id => {document.querySelector("[data-tab="+id+"]").click();return !document.getElementById(id).hidden;})'));
  assert.ok(await run('typeof current === "object" && !!current && typeof action === "function"'));
  assert.ok(await find("bar").webContents.executeJavaScript('document.querySelector("#command img").naturalWidth > 0 && typeof tr === "function"'));
  await run('pilot.send("main")');
  await wait(300);
  await run('pilot.send("local")');
  for (let i=0;i<40 && !find("setup");i++) await wait(100);
  const setup = find("setup");
  assert.ok(setup,"Desktop model setup opened");
  await wait(800);
  assert.ok(await setup.webContents.executeJavaScript('!!document.querySelector("#next") && /Ollama|model|Private on/i.test(document.body.innerText)'));
  setup.close();
  await wait(150);
  await run('pilot.send("stop")');
  console.log("PASS Electron startup, SPICI artwork, five pages, local defaults, approvals, bar, AI setup and Stop");
  app.quit();
});
require("../app/main.js");
