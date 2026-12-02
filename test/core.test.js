'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { parse } = require('../src/core/commands');
const sites = require('../src/core/sites');
const math = require('../src/core/math');
const matcher = require('../src/core/matcher');
const { Words } = require('../src/core/words');
const { createEngine } = require('../src/core/engine');

test('Words: normalises punctuation, case and curly apostrophes', () => {
  assert.equal(new Words('  Open   Google Chrome!! ').phrase, 'open google chrome');
  assert.equal(new Words('What’s the time?').phrase, "what's the time");
  assert.equal(new Words('open youtube.com').phrase, 'open youtube.com');
});

test('Words: removes fillers and splits at a joiner', () => {
  const words = new Words('Hey Stark, could you open notepad please').removingOpenings(['hey stark', 'could you']);
  assert.equal(words.removingEndings(['please']).phrase, 'open notepad');
  const [left, right] = new Words('notepad and write hello').split('and');
  assert.equal(left.phrase, 'notepad');
  assert.equal(right.phrase, 'write hello');
  assert.equal(new Words('notepad and').split('and'), null);
});

test('parse: opening apps, with polite words', () => {
  assert.deepEqual(parse('open Notepad'), { type: 'openApp', names: ['notepad'] });
  assert.deepEqual(parse('Could you please launch the calculator app'), {
    type: 'openApp', names: ['the calculator app', 'calculator'],
  });
  assert.deepEqual(parse('open google chrome for me'), { type: 'openApp', names: ['google chrome'] });
});

test('parse: sentences that only mention a command do nothing', () => {
  assert.equal(parse("don't open Chrome"), null);
  assert.equal(parse('how do I open Chrome?'), null);
  assert.equal(parse('I like to open windows'), null);
  assert.equal(parse(''), null);
});

test('parse: websites and searches', () => {
  assert.deepEqual(parse('open youtube.com'), { type: 'openSite', address: 'youtube.com' });
  assert.deepEqual(parse('go to netflix'), { type: 'openSite', address: 'netflix.com' });
  assert.deepEqual(parse('go to the apple.com website'), null);
  assert.deepEqual(parse('search for black holes'), { type: 'search', site: 'web', query: 'black holes' });
  assert.deepEqual(parse('search youtube for lo-fi beats'), { type: 'search', site: 'youtube', query: 'lo-fi beats' });
  assert.deepEqual(parse('search for cats on youtube'), { type: 'search', site: 'youtube', query: 'cats' });
  assert.deepEqual(parse('play jazz on youtube'), { type: 'search', site: 'youtube', query: 'jazz' });
  assert.equal(parse('go to somewhere weird'), null);
});

test('parse: maps', () => {
  assert.deepEqual(parse('directions to heathrow airport'), { type: 'map', place: 'heathrow airport', directions: true });
  assert.deepEqual(parse('show me a map of paris'), { type: 'map', place: 'paris', directions: false });
  assert.deepEqual(parse('show me paris on the map'), { type: 'map', place: 'paris', directions: false });
});

test('parse: small talk and information', () => {
  assert.deepEqual(parse('what time is it'), { type: 'info', kind: 'time' });
  assert.deepEqual(parse("what's the date"), { type: 'info', kind: 'date' });
  assert.deepEqual(parse('what day is it today'), { type: 'info', kind: 'date' });
  assert.deepEqual(parse('help'), { type: 'info', kind: 'help' });
  assert.deepEqual(parse('tell me a joke'), { type: 'info', kind: 'joke' });
  assert.deepEqual(parse('hello'), { type: 'info', kind: 'hello' });
  assert.deepEqual(parse('stop'), { type: 'info', kind: 'stop' });
});

test('sites: only plain domains are accepted', () => {
  assert.equal(sites.recognise('apple.com'), 'apple.com');
  assert.equal(sites.recognise('Mail.Google.com'), 'mail.google.com');
  for (const bad of ['report.pdf', 'evil.com/path', 'http://x.com', 'a b.com', '.com', 'x..com', '-a.com', 'javascript:alert(1)']) {
    assert.equal(sites.recognise(bad), null, bad);
  }
  assert.equal(sites.siteUrl('apple.com'), 'https://apple.com/');
  assert.equal(sites.siteUrl('file.exe'), null);
});

test('sites: searches are always percent-encoded', () => {
  const url = sites.searchUrl('cats & dogs/../ "x"', 'web');
  assert.equal(new URL(url).hostname, 'www.google.com');
  assert.equal(new URL(url).searchParams.get('q'), 'cats & dogs/../ "x"');
  assert.ok(!url.includes(' '));
  assert.equal(new URL(sites.searchUrl('a+b', 'youtube')).searchParams.get('search_query'), 'a+b');
  assert.equal(sites.searchUrl('   ', 'web'), null);
  assert.equal(new URL(sites.mapUrl('St. Paul’s & co', true)).hostname, 'www.google.com');
});

test('math: spoken and written sums', () => {
  assert.equal(math.solve('what is 12 times 7').value, 84);
  assert.equal(math.solve("what's twenty five plus seven").value, 32);
  assert.equal(math.solve('10 divided by 4').value, 2.5);
  assert.equal(math.solve('2 + 3 * 4').value, 14);
  assert.equal(math.solve('(2 + 3) * 4').value, 20);
  assert.equal(math.solve('2 to the power of 10').value, 1024);
  assert.equal(math.solve('what is minus 3 plus 5').value, 2);
  assert.equal(math.format(1 / 3), '0.33333333');
});

test('math: nothing else is ever evaluated', () => {
  for (const text of ['open the door', 'require("fs").readFileSync("x")', 'process.exit()', '1 / 0', '3 +', '((2)', 'hello world 5']) {
    assert.equal(math.solve(text), null, text);
  }
});

const apps = [
  { name: 'Notepad' }, { name: 'Google Chrome' }, { name: 'Microsoft Word' }, { name: 'Microsoft Edge' },
  { name: 'Word Viewer' }, { name: 'Word' }, { name: 'Calculator' }, { name: 'Steam' }, { name: 'Steam' },
];

test('matcher: exact, partial and ambiguous names', () => {
  assert.equal(matcher.match(apps, 'notepad').app.name, 'Notepad');
  assert.equal(matcher.match(apps, 'CHROME').app.name, 'Google Chrome');
  assert.equal(matcher.match(apps, 'word').app.name, 'Word');
  assert.equal(matcher.match(apps, 'steam').app.name, 'Steam');
  assert.equal(matcher.match(apps, 'microsoft').kind, 'ambiguous');
  assert.equal(matcher.match(apps, 'photoshop').kind, 'notFound');
  assert.equal(matcher.match(apps, '').kind, 'notFound');
});

function rig(extra = {}) {
  const opened = { apps: [], urls: [] };
  const engine = createEngine({
    apps: async () => apps,
    openApp: async (app) => opened.apps.push(app.name),
    openUrl: async (url) => opened.urls.push(url),
    now: () => new Date('2026-12-02T14:05:00'),
    random: () => 0,
    ...extra,
  });
  return { engine, opened };
}

test('engine: opens an installed app and says so only afterwards', async () => {
  const { engine, opened } = rig();
  assert.equal((await engine.reply('open notepad')).text, 'Opened Notepad.');
  assert.deepEqual(opened.apps, ['Notepad']);
});

test('engine: a failure to open is not reported as success', async () => {
  const { engine } = rig({ openApp: async () => { throw new Error('blocked'); } });
  await assert.rejects(engine.reply('open notepad'), /blocked/);
});

test('engine: unknown apps, ambiguity, and well-known sites', async () => {
  const { engine, opened } = rig();
  assert.match((await engine.reply('open photoshop')).text, /couldn’t find an app called “photoshop”/);
  assert.match((await engine.reply('open microsoft')).text, /More than one app matches: Microsoft Word and Microsoft Edge/);
  assert.equal((await engine.reply('open netflix')).text, 'Opening netflix.com.');
  assert.deepEqual(opened.urls, ['https://netflix.com/']);
  assert.deepEqual(opened.apps, []);
});

test('engine: half a task is never done silently', async () => {
  const { engine, opened } = rig();
  const reply = await engine.reply('open notepad and write buy milk');
  assert.match(reply.text, /haven’t done anything/);
  assert.deepEqual(opened.apps, []);
});

test('engine: searches and maps open encoded https links only', async () => {
  const { engine, opened } = rig();
  await engine.reply('search for cats & dogs');
  await engine.reply('directions to the o2 arena');
  assert.equal(opened.urls.length, 2);
  for (const url of opened.urls) assert.equal(new URL(url).protocol, 'https:');
  assert.equal(new URL(opened.urls[0]).searchParams.get('q'), 'cats dogs');
});

test('engine: time, date, sums, jokes and the fallback', async () => {
  const { engine } = rig();
  assert.equal((await engine.reply('what time is it')).text, 'It’s 14:05.');
  assert.match((await engine.reply("what's the date")).text, /Wednesday, 2 December 2026/);
  assert.equal((await engine.reply('what is 6 times 7')).text, '6 × 7 is 42.');
  assert.match((await engine.reply('tell me a joke')).text, /dark mode/);
  assert.match((await engine.reply('why is the sky blue')).text, /can’t answer that in this version/);
  assert.equal((await engine.reply('stop')).stop, true);
});
