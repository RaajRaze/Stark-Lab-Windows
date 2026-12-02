'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Store, DEFAULTS } = require('../src/main/store');
const { TimerStore } = require('../src/main/timerStore');
const { FileFolder } = require('../src/main/fileFolder');
const { SCRIPTS, wholeNumber, unavailableSystem } = require('../src/main/systemControl');
const { parseWindowsBattery } = require('../src/core/system');

const temp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `stark-${name}-`));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('settings are kept in a file and survive a restart', () => {
  const dir = temp('store');
  try {
    const file = path.join(dir, 'settings.json');
    const store = new Store(file, DEFAULTS);
    assert.equal(store.get('followUp'), true);
    store.set('voiceRate', 0.9);
    store.set('routines', [{ id: 'a', name: 'Study mode', steps: ['louder'] }]);
    const again = new Store(file, DEFAULTS);
    assert.equal(again.get('voiceRate'), 0.9);
    assert.equal(again.get('routines')[0].name, 'Study mode');
    assert.equal(again.get('use3D'), true, 'defaults fill anything not saved');
    fs.writeFileSync(file, '{ not json');
    assert.equal(new Store(file, DEFAULTS).get('voiceRate'), 1, 'a damaged file falls back to defaults');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('timers fire on time, in order, can be cancelled, and are remembered', async () => {
  const dir = temp('timers');
  try {
    const store = new Store(path.join(dir, 's.json'), DEFAULTS);
    const fired = [];
    const timers = new TimerStore(store, { onFire: (timer, late) => fired.push([timer.label, late]) });
    timers.start();
    timers.add('timer', 'b', new Date(Date.now() + 160));
    timers.add('timer', 'a', new Date(Date.now() + 60));
    const doomed = timers.add('alarm', 'x', new Date(Date.now() + 100));
    timers.cancel([doomed.id]);
    assert.deepEqual(timers.list().map((t) => t.label), ['a', 'b']);
    await sleep(300);
    assert.deepEqual(fired.map(([label]) => label), ['a', 'b']);
    assert.ok(fired.every(([, late]) => late < 200), 'each went off close to its time');
    assert.equal(timers.list().length, 0);
    assert.equal(timers.silence(), true, 'it was ringing');
    assert.equal(timers.silence(), false);

    const keep = timers.add('alarm', 'gym', new Date(Date.now() + 3_600_000));
    assert.deepEqual(new TimerStore(new Store(path.join(dir, 's.json'), DEFAULTS)).list().map((t) => t.id), [keep.id]);
    timers.cancel([keep.id]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a timer that came due while the app was closed goes off at once and says how late', async () => {
  const dir = temp('late');
  try {
    const store = new Store(path.join(dir, 's.json'), DEFAULTS);
    store.set('timers', [{ id: 'old', kind: 'timer', label: null, fireDate: new Date(Date.now() - 120_000).toISOString() }]);
    const fired = [];
    new TimerStore(store, { onFire: (timer, late) => fired.push(late) }).start();
    await sleep(50);
    assert.equal(fired.length, 1);
    assert.ok(fired[0] >= 119_000 && fired[0] < 125_000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the files folder lists only plain, safe files inside it', async () => {
  const root = temp('files');
  const outside = temp('outside');
  try {
    const folder = path.join(root, 'Files');
    fs.mkdirSync(path.join(folder, 'Work', 'A', 'B', 'C', 'D', 'E', 'F'), { recursive: true });
    const write = (relative, text = 'x') => fs.writeFileSync(path.join(folder, relative), text);
    write('Budget.xlsx'); write('Notes.txt'); write('.hidden.txt'); write('setup.exe'); write('run.bat'); write('evil.js');
    write('Work/Plan.docx'); write('Work/A/B/C/D/E/F/Too Deep.txt'); write('desktop.ini');
    fs.writeFileSync(path.join(outside, 'Secret.txt'), 'secret');
    // Windows needs admin rights for file links but not for folder junctions, so a refused file link is skipped.
    let fileLink = true;
    try { fs.symlinkSync(path.join(outside, 'Secret.txt'), path.join(folder, 'innocent.txt')); } catch { fileLink = false; }
    fs.symlinkSync(outside, path.join(folder, 'Escape'), process.platform === 'win32' ? 'junction' : 'dir');

    const store = new Store(path.join(root, 's.json'), DEFAULTS);
    const opened = [];
    const files = new FileFolder(store, { openPath: async (p) => { opened.push(p); return ''; } });
    assert.equal(files.list(), null, 'no folder chosen yet');
    files.setFolder(folder);
    const names = files.list().map((entry) => entry.relativePath.split(path.sep).join('/'));
    assert.deepEqual(names, ['Budget.xlsx', 'Notes.txt', 'Work/Plan.docx']);
    assert.equal(files.info().count, 3);

    await files.open({ name: 'Notes.txt', relativePath: 'Notes.txt' });
    assert.equal(path.basename(opened[0]), 'Notes.txt');
    if (fileLink) await assert.rejects(files.open({ name: 'innocent.txt', relativePath: 'innocent.txt' }), /won’t open/);
    await assert.rejects(files.open({ name: 'setup.exe', relativePath: 'setup.exe' }), /won’t open/);
    await assert.rejects(files.open({ name: 'Secret.txt', relativePath: path.join('..', '..', path.basename(outside), 'Secret.txt') }), /won’t open|isn’t there/);
    assert.equal(opened.length, 1);

    files.setEnabled(false);
    assert.equal(files.list(), null, 'switched off');
    files.setEnabled(true);
    files.setFolder(path.join(root, 'gone'));
    assert.throws(() => files.list(), /isn’t there any more/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('every system command is fixed text; numbers are checked and passed separately', () => {
  for (const [name, script] of Object.entries(SCRIPTS)) {
    assert.ok(!script.includes('${'), `${name} has no placeholders`);
    // Round trip through the encoding PowerShell is given.
    assert.equal(Buffer.from(Buffer.from(script, 'utf16le').toString('base64'), 'base64').toString('utf16le'), script);
  }
  assert.match(SCRIPTS.setBrightness, /\$env:STARK_LEVEL/);
  assert.match(SCRIPTS.setBrightness, /-lt 5 -or \$level -gt 100/, 'the script checks the range itself too');
  assert.equal(wholeNumber(50, 5, 100), '50');
  for (const bad of [4, 101, NaN, 'abc', '1; Stop-Computer', Infinity]) assert.throws(() => wholeNumber(bad, 5, 100), String(bad));
  assert.equal(wholeNumber('7.6', 0, 100), '8');
});

test('Windows battery readings', () => {
  assert.deepEqual(parseWindowsBattery('{"EstimatedChargeRemaining":82,"BatteryStatus":1,"EstimatedRunTime":252}'), { percent: 82, state: 'discharging', minutes: 252 });
  assert.deepEqual(parseWindowsBattery('{"EstimatedChargeRemaining":40,"BatteryStatus":6,"EstimatedRunTime":71582788}'), { percent: 40, state: 'charging', minutes: 0 });
  assert.deepEqual(parseWindowsBattery('[{"EstimatedChargeRemaining":100,"BatteryStatus":3}]'), { percent: 100, state: 'charged', minutes: 0 });
  assert.deepEqual(parseWindowsBattery('{"EstimatedChargeRemaining":80,"BatteryStatus":2}'), { percent: 80, state: 'pluggedIn', minutes: 0 });
  for (const none of ['', 'null', 'garbage', '{}', '[]']) assert.equal(parseWindowsBattery(none), null, none);
});

test('away from Windows, settings say so instead of pretending', async () => {
  const system = unavailableSystem();
  await assert.rejects(system.setDarkMode(true), /works on Windows/);
  assert.equal(await system.getBrightness(), null);
  assert.equal(await system.battery(), null);
});
