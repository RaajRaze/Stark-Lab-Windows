'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { walk, BUILT_IN } = require('../src/main/apps');
const { VoiceInput, SCRIPT, friendly } = require('../src/main/voice');
const { registerIpc } = require('../src/main/ipc');
const { match } = require('../src/core/matcher');

function startMenuLookalike() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stark-startmenu-'));
  const make = (relative) => {
    const full = path.join(root, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'x');
  };
  make('Google Chrome.lnk');
  make('Microsoft Office/Word.lnk');
  make('Microsoft Office/Excel.lnk');
  make('Microsoft Office/Uninstall Office.lnk');
  make('Steam/Steam.lnk');
  make('Steam/Steam Support Website.lnk');
  make('Notes/readme.txt');
  make('A/B/C/D/E/F/Too Deep.lnk');
  return root;
}

test('Start Menu scan finds shortcuts in subfolders and skips uninstallers, help and links', () => {
  const root = startMenuLookalike();
  try {
    const found = [];
    walk(root, '.lnk', 0, found);
    const names = found.map((entry) => entry.name).sort();
    assert.deepEqual(names, ['Excel', 'Google Chrome', 'Steam', 'Word']);
    assert.ok(found.every((entry) => entry.kind === 'path' && path.isAbsolute(entry.target)));
    assert.ok(!names.includes('Too Deep'), 'folders more than four levels down are not searched');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Start Menu scan survives a missing folder', () => {
  const found = [];
  assert.doesNotThrow(() => walk(path.join(os.tmpdir(), 'stark-does-not-exist'), '.lnk', 0, found));
  assert.deepEqual(found, []);
});

test('scanned apps can be matched by what a person would say', () => {
  const root = startMenuLookalike();
  try {
    const found = [];
    walk(root, '.lnk', 0, found);
    assert.equal(match([...found, ...BUILT_IN], 'chrome').app.name, 'Google Chrome');
    assert.equal(match([...found, ...BUILT_IN], 'word').app.name, 'Word');
    assert.equal(match([...found, ...BUILT_IN], 'notepad').app.name, 'Notepad');
    assert.equal(match([...found, ...BUILT_IN], 'settings').app.name, 'Settings');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('built-in Windows apps are fixed targets, and no shell or script host is among them', () => {
  for (const entry of BUILT_IN) {
    assert.ok(['program', 'uri'].includes(entry.kind), entry.name);
    assert.match(entry.target, entry.kind === 'uri' ? /^[a-z.\-]+:$/ : /^[a-z0-9]+\.exe$/, entry.name);
  }
  const names = BUILT_IN.map((entry) => entry.name.toLowerCase()).join(' ');
  assert.ok(!/powershell|command prompt|cmd|terminal|registry|regedit/.test(names));
});

test('the speech script is fixed text with nothing the user says in it', () => {
  assert.ok(!SCRIPT.includes('${'), 'no template placeholders');
  assert.ok(SCRIPT.includes('System.Speech.Recognition.SpeechRecognitionEngine'));
  assert.ok(SCRIPT.includes('DictationGrammar'));
  // It is passed to PowerShell encoded, so it must survive that round trip exactly.
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), SCRIPT);
});

test('voice errors are explained in plain words', () => {
  assert.match(friendly('SetInputToDefaultAudioDevice: No audio input device'), /microphone/i);
  assert.match(friendly('Exception: no recognizer installed for culture'), /Time & language/);
  assert.match(friendly('something odd'), /type instead/);
});

test('voice input says clearly that it needs Windows when run elsewhere', async () => {
  const voice = new VoiceInput();
  if (process.platform === 'win32') return;
  assert.equal(voice.available, false);
  await assert.rejects(voice.listen(), /needs Windows/);
  assert.doesNotThrow(() => voice.cancel());
});

test('the bridge answers asks, listens and info, and survives a failing engine', async () => {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => handlers.set(name, fn) };
  const engine = { reply: async (text) => { if (text === 'boom') throw new Error('broken'); return { text: `ok ${text}` }; } };
  const voice = { available: true, listen: async () => 'hello', cancel() {} };
  registerIpc({ ipcMain, engine, voice, info: () => ({ platform: 'test' }) });

  assert.deepEqual(await handlers.get('stark:ask')({}, 'hi'), { text: 'ok hi' });
  assert.equal((await handlers.get('stark:ask')({}, 'boom')).failed, true);
  assert.equal((await handlers.get('stark:ask')({}, 'x'.repeat(5000))).text.length, 3 + 500);
  assert.deepEqual(await handlers.get('stark:listen')({}), { text: 'hello' });
  assert.deepEqual(await handlers.get('stark:info')({}), { platform: 'test' });
});
