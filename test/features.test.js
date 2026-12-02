'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { Words } = require('../src/core/words');
const { firstDuration } = require('../src/core/durations');
const { parseClock, parseAlarmTime, dateFor } = require('../src/core/clock');
const timers = require('../src/core/timers');
const files = require('../src/core/files');
const systemRules = require('../src/core/system');
const routines = require('../src/core/routines');
const { parse } = require('../src/core/commands');
const { createEngine, asksForMore } = require('../src/core/engine');

const NOW = new Date(2026, 11, 2, 14, 5, 0); // Wednesday 2 December 2026, 2:05 pm, local time.

// ---- Durations and times ------------------------------------------------------------------

test('durations in digits and words', () => {
  const cases = [['10 minutes', 600], ['a minute', 60], ['an hour', 3600], ['90 seconds', 90], ['ninety seconds', 90],
    ['1 hour 30 minutes', 5400], ['1 hour and 30 minutes', 5400], ['an hour and a half', 5400], ['2 and a half hours', 9000],
    ['half an hour', 1800], ['quarter of an hour', 900], ['twenty five minutes', 1500], ['twenty-five minutes', 1500],
    ['1.5 hours', 5400], ['45 secs', 45], ['2 hrs', 7200]];
  for (const [text, seconds] of cases) assert.equal(firstDuration(new Words(text).lower)?.seconds, seconds, text);
  for (const text of ['pasta', '10', 'banana minutes', '']) assert.equal(firstDuration(new Words(text).lower), null, text);
});

test('clock times and alarm dates', () => {
  assert.deepEqual(parseClock(['7', 'am']), { hour: 7, minute: 0, isAfternoon: false });
  assert.deepEqual(parseClock(['6', '30', 'pm']), { hour: 6, minute: 30, isAfternoon: true });
  assert.deepEqual(parseClock(['5:15', 'p.m']), { hour: 5, minute: 15, isAfternoon: true });
  assert.equal(parseClock(['25']), null);
  assert.equal(parseClock(['13', 'pm']), null);
  const at = (tokens) => dateFor(parseAlarmTime(tokens), NOW);
  assert.equal(at(['7', 'am']).toString(), new Date(2026, 11, 3, 7, 0).toString(), '7 am has passed, so tomorrow');
  assert.equal(at(['7']).toString(), new Date(2026, 11, 2, 19, 0).toString(), 'no am or pm: the next 7 o\'clock');
  assert.equal(at(['6', '30', 'pm']).toString(), new Date(2026, 11, 2, 18, 30).toString());
  assert.equal(at(['tomorrow', '9']).toString(), new Date(2026, 11, 3, 9, 0).toString());
  assert.equal(at(['in', '30', 'minutes']).getTime(), NOW.getTime() + 1800_000);
  assert.equal(parseAlarmTime(['later']), null);
});

// ---- Timers --------------------------------------------------------------------------------

const timerOf = (text) => { const c = parse(text); return c && c.type === 'timer' ? c.action : null; };

test('reads timers, alarms, lists, cancels and silences', () => {
  assert.deepEqual(timerOf('set a timer for 10 minutes'), { type: 'start', seconds: 600, label: null });
  assert.deepEqual(timerOf('Set a timer for ten minutes.'), { type: 'start', seconds: 600, label: null });
  assert.deepEqual(timerOf('set a 5 minute timer'), { type: 'start', seconds: 300, label: null });
  assert.deepEqual(timerOf('set a timer for 10 minutes for pasta'), { type: 'start', seconds: 600, label: 'pasta' });
  assert.deepEqual(timerOf('set a timer called tea for 3 minutes'), { type: 'start', seconds: 180, label: 'tea' });
  assert.deepEqual(timerOf('set a timer for 10'), { type: 'start', seconds: 600, label: null });
  assert.deepEqual(timerOf('set a timer'), { type: 'needsDuration' });
  assert.equal(timerOf('wake me up at 6:30 pm').type, 'alarm');
  assert.equal(timerOf('set an alarm for 7 am called gym').label, 'gym');
  assert.deepEqual(timerOf('set an alarm'), { type: 'needsAlarmTime' });
  assert.deepEqual(timerOf('cancel the pasta timer'), { type: 'cancel', kind: 'timer', label: 'pasta', all: false });
  assert.deepEqual(timerOf('cancel all timers'), { type: 'cancel', kind: 'timer', label: null, all: true });
  assert.deepEqual(timerOf('what timers do I have'), { type: 'list' });
  assert.deepEqual(timerOf('stop the alarm'), { type: 'silence' });
  for (const text of ['what is a timer', 'I set a timer yesterday', 'remind me to set a timer in 5 minutes', "don't set a timer", 'how do I set an alarm']) {
    assert.equal(timerOf(text), null, text);
  }
});

test('timer words', () => {
  assert.equal(timers.duration(90), '1 minute 30 seconds');
  assert.equal(timers.duration(3660), '1 hour 1 minute');
  assert.equal(timers.duration(86400), '24 hours');
  assert.equal(timers.clock(new Date(2026, 11, 3, 0, 5)), '12:05 am');
  assert.equal(timers.clock(new Date(2026, 11, 3, 12, 0)), '12:00 pm');
  assert.equal(timers.day(new Date(2026, 11, 3, 7), NOW), 'tomorrow');
});

function fakeTimers(initial = [], ringing = false) {
  const state = { list: [...initial], silenced: 0, failure: null };
  return {
    state,
    add: async (kind, label, fireDate) => {
      if (state.failure) throw state.failure;
      const timer = { id: `t${state.list.length + 1}`, kind, label, fireDate: fireDate.toISOString() };
      state.list.push(timer);
      return timer;
    },
    list: async () => [...state.list].sort((a, b) => new Date(a.fireDate) - new Date(b.fireDate)),
    cancel: async (ids) => { state.list = state.list.filter((t) => !ids.includes(t.id)); },
    silence: async () => { state.silenced += 1; return ringing; },
  };
}

function engineWith(extra = {}) {
  return createEngine({ apps: async () => [], openApp: async () => {}, openUrl: async () => {}, now: () => NOW, ...extra });
}

test('timers: set, say so after, refuse silly lengths, never guess which to cancel', async () => {
  const store = fakeTimers();
  const engine = engineWith({ timers: store });
  assert.equal((await engine.reply('set a timer for 10 minutes')).text, 'Timer set for 10 minutes.');
  assert.equal((await engine.reply('set a timer for 90 minutes for pasta')).text, 'Pasta timer set for 1 hour 30 minutes.');
  assert.equal((await engine.reply('set a timer for 30 hours')).text.startsWith('Timers can run'), true);
  assert.equal(store.state.list.length, 2);
  assert.match((await engine.reply('cancel the timer')).text, /^You have 2 running:/);
  assert.equal(store.state.list.length, 2, 'nothing cancelled on a guess');
  assert.equal((await engine.reply('cancel the pasta timer')).text, 'Cancelled the pasta timer.');
  assert.equal((await engine.reply('cancel the timer')).text, 'Cancelled the timer.');
  assert.equal((await engine.reply('cancel the timer')).text, 'You have no timers running.');
});

test('alarms report the clock time and day; failures are not claimed as success', async () => {
  const store = fakeTimers();
  const engine = engineWith({ timers: store });
  assert.equal((await engine.reply('set an alarm for 7 am')).text, 'Alarm set for 7:00 am tomorrow.');
  assert.equal((await engine.reply('set an alarm for 7')).text, 'Alarm set for 7:00 pm today.');
  assert.equal((await engine.reply('set an alarm in 30 minutes')).text, 'Alarm set for 2:35 pm today.');
  assert.match((await engine.reply('what timers do I have')).text, /^You have 3:/);
  store.state.failure = new Error('No room.');
  await assert.rejects(engine.reply('set a timer for 1 minute'), /No room/);
});

test('silencing and the plain stop word', async () => {
  const ringing = engineWith({ timers: fakeTimers([], true) });
  const quiet = engineWith({ timers: fakeTimers([], false) });
  assert.equal((await ringing.reply('stop the alarm')).text, 'Okay.');
  assert.match((await quiet.reply('stop the alarm')).text, /^Nothing is ringing/);
  const reply = await quiet.reply('stop');
  assert.equal(reply.text, 'Stopped.');
  assert.equal(reply.stop, true);
});

// ---- Files ---------------------------------------------------------------------------------

const BOOKS = ['Chemistry Textbook.pdf', 'Physics Textbook.pdf', 'Better Physics Textbook.pdf', 'Budget 2026.xlsx', 'Budget 2025.xlsx',
  'Notes.txt', 'Notes.docx', 'résumé.pdf'].map((name) => ({ name, relativePath: name }));

test('file matching ignores case, accents, extensions and small typos, and never guesses', () => {
  assert.equal(files.matchFile(BOOKS, 'chemistry textbook').entry.name, 'Chemistry Textbook.pdf');
  assert.equal(files.matchFile(BOOKS, 'CHEMISTRY TEXTBOOK').entry.name, 'Chemistry Textbook.pdf');
  assert.equal(files.matchFile(BOOKS, 'chemistry texbook').entry.name, 'Chemistry Textbook.pdf');
  assert.equal(files.matchFile(BOOKS, 'resume').entry.name, 'résumé.pdf');
  assert.equal(files.matchFile(BOOKS, 'notes dot txt').entry.name, 'Notes.txt');
  assert.equal(files.matchFile(BOOKS, 'budget').kind, 'ambiguous');
  assert.equal(files.matchFile(BOOKS, 'physic textbook').kind, 'ambiguous');
  assert.equal(files.matchFile(BOOKS, 'tax return').kind, 'notFound');
  assert.equal(files.matchFile(BOOKS, '').kind, 'notFound');
});

test('programs, scripts, installers and shortcuts are never opened', () => {
  for (const name of ['setup.exe', 'run.bat', 'x.cmd', 'evil.js', 'evil.vbs', 'a.ps1', 'b.msi', 'c.lnk', 'd.url', 'e.reg', 'f.hta',
    'g.scr', 'disk.iso', 'H.EXE', 'tool.jar', 'script.py']) assert.equal(files.isBlocked(name), true, name);
  for (const name of ['report.pdf', 'photo.jpg', 'notes.txt', 'sheet.xlsx', 'song.mp3', 'README', 'archive.zip']) assert.equal(files.isBlocked(name), false, name);
});

test('inside means inside, on Windows paths too', () => {
  const win = path.win32;
  assert.equal(files.isInside('C:\\Users\\me\\Books\\a.pdf', 'C:\\Users\\me\\Books', win), true);
  assert.equal(files.isInside('C:\\Users\\me\\Books\\sub\\a.pdf', 'C:\\Users\\me\\Books', win), true);
  assert.equal(files.isInside('C:\\Users\\me\\Books-old\\a.pdf', 'C:\\Users\\me\\Books', win), false);
  assert.equal(files.isInside('C:\\Users\\me\\Secrets\\a.pdf', 'C:\\Users\\me\\Books', win), false);
  assert.equal(files.isInside('D:\\a.pdf', 'C:\\Users\\me\\Books', win), false);
  assert.equal(files.isInside('C:\\Users\\me\\Books', 'C:\\Users\\me\\Books', win), false);
});

test('opening files: explicit, fallback after apps, no folder, and choices', async () => {
  const opened = [];
  const store = { list: async () => BOOKS, open: async (entry) => opened.push(entry.name) };
  const engine = engineWith({ files: store, apps: async () => [{ name: 'Notepad' }] });
  assert.equal((await engine.reply('open file chemistry textbook')).text, 'Opened Chemistry Textbook.pdf.');
  assert.equal((await engine.reply('open physics textbook')).text, 'Opened Physics Textbook.pdf.');
  assert.match((await engine.reply('open file budget')).text, /^More than one file matches/);
  assert.equal((await engine.reply('open notepad')).text, 'Opened Notepad.', 'an app always wins');
  assert.deepEqual(opened, ['Chemistry Textbook.pdf', 'Physics Textbook.pdf']);
  const none = engineWith({ files: { list: async () => null, open: async () => {} } });
  assert.equal((await none.reply('open file budget')).text, 'To open files, choose a folder for them in the control panel first.');
  assert.match((await none.reply('open photoshop')).text, /only open files from the folder you choose/);
});

// ---- System controls ------------------------------------------------------------------------

test('reads system commands and never shutdown, restart, sign out or sleep', () => {
  const system = (text) => { const c = parse(text); return c && c.type === 'system' ? c.action : null; };
  assert.deepEqual(system('turn on dark mode'), { kind: 'appearance', change: 'dark' });
  assert.deepEqual(system('light mode'), { kind: 'appearance', change: 'light' });
  assert.deepEqual(system('set the brightness to 70%'), { kind: 'brightness', change: 'set', level: 70 });
  assert.deepEqual(system('set the brightness to fifty'), { kind: 'brightness', change: 'set', level: 50 });
  assert.deepEqual(system('set the brightness to maximum'), { kind: 'brightness', change: 'set', level: 100 });
  assert.equal(system('set the brightness to 150'), null);
  assert.deepEqual(system('turn on do not disturb'), { kind: 'focus', on: true });
  assert.deepEqual(system('lock the screen'), { kind: 'lock' });
  assert.deepEqual(system('take a screenshot'), { kind: 'screenshot' });
  assert.deepEqual(system("what's my battery"), { kind: 'battery' });
  assert.deepEqual(system('louder'), { kind: 'volume', change: 'up' });
  for (const text of ['how do I turn on dark mode', "don't lock the screen", 'dim the lights', 'lock the door', 'shut down',
    'restart the pc', 'log out', 'sign out', 'put the pc to sleep', 'sleep', 'power off', 'reboot']) {
    assert.equal(parse(text), null, text);
  }
});

function fakePC(overrides = {}) {
  const pc = {
    dark: false, darkStuck: false, level: 50, levelStuck: false, notifications: true, volume: 40, muted: false,
    locks: 0, sleeps: 0, battery: { percent: 82, state: 'charging', minutes: 0 }, sets: [], ...overrides,
  };
  pc.api = {
    getDarkMode: async () => pc.dark,
    setDarkMode: async (on) => { if (!pc.darkStuck) pc.dark = on; },
    getBrightness: async () => pc.level,
    setBrightness: async (value) => { pc.sets.push(value); if (!pc.levelStuck) pc.level = value; },
    getNotifications: async () => pc.notifications,
    setNotifications: async (on) => { pc.notifications = on; },
    lock: async () => { pc.locks += 1; },
    sleepDisplay: async () => { pc.sleeps += 1; },
    screenshot: async () => 'STARK Screenshot 2026-12-02 at 14.05.00.png',
    battery: async () => pc.battery,
    getVolume: async () => pc.volume,
    setVolume: async (value) => { pc.volume = value; },
    setMuted: async (on) => { pc.muted = on; },
  };
  return pc;
}

test('dark mode is read back; a change that did not happen is reported', async () => {
  const pc = fakePC();
  const engine = engineWith({ system: pc.api });
  assert.equal((await engine.reply('turn on dark mode')).text, 'Dark mode is on.');
  assert.equal((await engine.reply('dark mode')).text, 'Dark mode is already on.');
  assert.equal((await engine.reply('toggle dark mode')).text, 'Light mode is on.');
  const stuck = engineWith({ system: fakePC({ darkStuck: true }).api });
  assert.equal((await stuck.reply('turn on dark mode')).text, 'I asked for dark mode, but Windows says it’s still light.');
});

test('brightness steps, limits and read-back', async () => {
  const pc = fakePC({ level: 50 });
  const engine = engineWith({ system: pc.api });
  assert.equal((await engine.reply('brightness up')).text, 'Brightness is 60 percent.');
  assert.equal((await engine.reply('set the brightness to 0')).text, 'Brightness is 5 percent. That is the lowest I’ll set, so the screen stays readable.');
  assert.ok(pc.sets.every((value) => value >= 5));
  assert.equal((await engine.reply('dim the screen')).text, 'Brightness is already as low as I’ll set it, 5 percent.');
  assert.equal((await engine.reply('what is the brightness')).text, 'Brightness is 5 percent.');
  const stuck = engineWith({ system: fakePC({ level: 50, levelStuck: true }).api });
  assert.equal((await stuck.reply('set the brightness to 90')).text, 'I asked for 90 percent, but the screen is at 50 percent.');
  const desktop = engineWith({ system: fakePC({ level: null }).api });
  assert.match((await desktop.reply('brightness up')).text, /^I can’t change the brightness/);
});

test('do not disturb, lock, sleep, screenshot, battery and volume', async () => {
  const pc = fakePC();
  const engine = engineWith({ system: pc.api });
  assert.match((await engine.reply('turn on do not disturb')).text, /^Do Not Disturb is on/);
  assert.equal(pc.notifications, false);
  assert.match((await engine.reply('turn off do not disturb')).text, /^Do Not Disturb is off/);
  assert.equal((await engine.reply('lock the screen')).text, 'Locking the screen.');
  assert.equal((await engine.reply('turn off the screen')).text, 'Putting the display to sleep.');
  assert.equal(pc.locks, 1);
  assert.equal(pc.sleeps, 1);
  assert.match((await engine.reply('take a screenshot')).text, /^Saved a screenshot to your Desktop/);
  assert.equal((await engine.reply("what's my battery")).text, 'Battery is at 82 percent and charging.');
  assert.equal((await engineWith({ system: fakePC({ battery: null }).api }).reply('battery')).text, 'This PC has no battery.');
  assert.equal((await engine.reply('set volume to 30')).text, 'Volume set to 30 percent.');
  assert.equal((await engine.reply('louder')).text, 'Volume 40 percent.');
  assert.equal((await engine.reply('mute')).text, 'Muted.');
  assert.equal(pc.muted, true);
});

test('battery wording', () => {
  const words = (s) => systemRules.describeBattery(s, timers.duration);
  assert.equal(words({ percent: 82, state: 'discharging', minutes: 252 }), 'Battery is at 82 percent, with about 4 hours 12 minutes left.');
  assert.equal(words({ percent: 61, state: 'discharging', minutes: 0 }), 'Battery is at 61 percent and not charging.');
  assert.equal(words({ percent: 100, state: 'charged', minutes: 0 }), 'Battery is at 100 percent and fully charged.');
});

// ---- Routines -------------------------------------------------------------------------------

test('routines run by name, each step reported, never another routine', async () => {
  const pc = fakePC();
  const saved = [{ id: 'a', name: 'Study mode', steps: ['set volume to 30', 'turn on dark mode', 'do a backflip', 'start study mode'] }];
  const engine = engineWith({ system: pc.api, routines: async () => saved });
  const reply = await engine.reply('run study mode');
  assert.equal(reply.text, 'Study mode: Volume set to 30 percent. Dark mode is on. I skipped “do a backflip” because it isn’t a command I know. I skipped “start study mode” because it isn’t a command I know.');
  assert.equal(routines.match('study mode please', saved)?.name, 'Study mode');
  assert.equal(routines.match('study', saved), null, 'the whole name must be said');
});

test('a routine is checked before saving', () => {
  const rules = { parse, findApp: (name) => (name === 'notepad' ? 'found' : 'notFound'), knownSite: () => null };
  assert.deepEqual(routines.problems({ id: 'x', name: 'Morning', steps: ['open notepad', 'set volume to 20'] }, [], rules), []);
  assert.match(routines.problems({ id: 'x', name: 'lock the screen', steps: ['open notepad'] }, [], rules)[0], /clashes with a command/);
  assert.match(routines.problems({ id: 'x', name: '', steps: ['open notepad'] }, [], rules)[0], /name with letters/);
  assert.match(routines.problems({ id: 'x', name: 'Morning', steps: [] }, [], rules)[0], /at least one/);
  assert.match(routines.problems({ id: 'x', name: 'Morning', steps: ['open photoshop'] }, [], rules)[0], /no installed app/);
  assert.match(routines.problems({ id: 'x', name: 'Morning', steps: ['open notepad'] }, [{ id: 'y', name: 'morning', steps: [] }], rules)[0], /Another routine/);
  assert.deepEqual(routines.stepsFrom('open notepad\n\n  louder \r\n'), ['open notepad', 'louder']);
});

// ---- Follow-up listening --------------------------------------------------------------------

test('replies that ask something back invite a follow-up; confirmations do not', async () => {
  const engine = engineWith({ timers: fakeTimers(), apps: async () => [{ name: 'Notepad' }] });
  assert.equal((await engine.reply('set a timer')).expectsFollowUp, true);
  assert.equal((await engine.reply('open notepad')).expectsFollowUp, false);
  assert.equal(asksForMore('How long?'), true);
  assert.equal(asksForMore('More than one. Say “open” and the full name.'), true);
  assert.equal(asksForMore('Opened Notepad.'), false);
});
