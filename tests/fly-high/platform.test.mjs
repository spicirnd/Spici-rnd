import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, unlinkSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {intent, localCommands} from '../../public/fly-high/core.mjs';

test('Apple companion ships the current offline command set only',()=>{
  const commands=JSON.parse(readFileSync('native/fly-high/apple/commands.json','utf8'));
  const allowed=['stop','pause','resume','mute','unmute','clear','te','en','hi'];
  assert.deepEqual(commands,localCommands(allowed));
  for (const phrase of ['stop','ఆపు','रुको']) assert.equal(commands[phrase],'stop');
});

test('Android build exports only local commands in all three languages',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fly-commands-'));
  const file=join(dir,'commands.json');
  try {
    execFileSync(process.execPath,['native/fly-high/android/export.mjs',file]);
    const commands=JSON.parse(readFileSync(file,'utf8'));
    for (const [key,id] of Object.entries(commands)) {
      assert.equal(intent(key),id);
      assert.ok(['en','hi','te','pause','mute','clear','stop'].includes(id));
    }
    for (const phrase of ['stop','ఆపు','रुको']) assert.equal(commands[phrase],'stop');
    assert.equal(commands['open whatsapp'],undefined);
  } finally { unlinkSync(file); rmdirSync(dir); }
});

test('Android and tab guide permission boundaries',()=>{
  const xml=readFileSync('native/fly-high/android/app/src/main/AndroidManifest.xml','utf8');
  const names=Array.from(xml.matchAll(/<uses-permission android:name="android\.permission\.(\w+)"/g),m=>m[1]);
  assert.deepEqual(names.sort(),['FOREGROUND_SERVICE','FOREGROUND_SERVICE_MICROPHONE','POST_NOTIFICATIONS','RECORD_AUDIO']);
  assert.match(xml,/<service[^>]*android:exported="false"/);
  const extension=JSON.parse(readFileSync('native/fly-high/tab-guide/manifest.json','utf8'));
  assert.deepEqual(extension.permissions,['activeTab','scripting']);
  assert.equal(extension.host_permissions,undefined);
  assert.equal(extension.content_scripts,undefined);
});
