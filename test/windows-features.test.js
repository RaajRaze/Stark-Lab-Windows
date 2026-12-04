'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { EndpointDetector, ClapDetector, rms, resample, wav } = require('../src/core/audio');
const speech = require('../src/core/speech');
const { youtube, netflix, research, createBrowserTasks } = require('../src/core/browser');
const { parse } = require('../src/core/commands');
const { createEngine } = require('../src/core/engine');
const privacy = require('../src/core/privacy');
const chatgpt = require('../src/core/chatgpt');
const { VoiceInput } = require('../src/main/voice');

// ---- Listening ---------------------------------------------------------------------------------

test('a sentence ends after 1.6 s of quiet that follows speech, as on the Mac', () => {
  const detector = new EndpointDetector();
  const feed = (level, seconds) => { for (let t = 0; t < seconds; t += 0.04) detector.hear(level, 0.04); };
  feed(0.002, 0.4); // the room
  feed(0.08, 1.0); // speaking
  assert.equal(detector.status, 'listening');
  feed(0.002, 1.2);
  assert.equal(detector.status, 'listening', 'a short pause in a sentence keeps listening');
  feed(0.08, 0.5);
  feed(0.002, 1.7);
  assert.equal(detector.status, 'done');
});

test('nobody speaking ends as silent; a follow-up waits less', () => {
  const quiet = new EndpointDetector();
  for (let t = 0; t < 8.1; t += 0.04) quiet.hear(0.002, 0.04);
  assert.equal(quiet.status, 'silent');
  const followUp = new EndpointDetector({ noSpeech: 6 });
  for (let t = 0; t < 6.1; t += 0.04) followUp.hear(0.002, 0.04);
  assert.equal(followUp.status, 'silent');
  const click = new EndpointDetector();
  for (let t = 0; t < 0.4; t += 0.04) click.hear(0.002, 0.04);
  click.hear(0.3, 0.04); // one loud moment is not speech
  for (let t = 0; t < 8; t += 0.04) click.hear(0.002, 0.04);
  assert.equal(click.status, 'silent');
});

test('a noisy room raises the bar for speech', () => {
  const detector = new EndpointDetector();
  for (let t = 0; t < 0.4; t += 0.04) detector.hear(0.02, 0.04);
  for (let t = 0; t < 1; t += 0.04) detector.hear(0.03, 0.04); // the same noise, a little louder
  assert.equal(detector.heardSpeech, false);
});

test('recordings become 16 kHz, 16-bit mono WAV files', () => {
  const tone = Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i / 10) * 0.5);
  const lower = resample(tone, 48000, 16000);
  assert.equal(lower.length, 16000);
  assert.ok(Math.abs(rms(lower) - rms(tone)) < 0.05);
  const bytes = Buffer.from(wav(lower, 16000));
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.equal(bytes.readUInt32LE(24), 16000);
  assert.equal(bytes.readUInt16LE(34), 16);
  assert.equal(bytes.length, 44 + 32000);
});

/** Claps are short bursts of noise that die away; speech is long and steady. */
function sound(rate, events) {
  const total = Math.ceil(rate * Math.max(...events.map((e) => e.at + 1)));
  const samples = new Float32Array(total);
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  for (let i = 0; i < total; i += 1) samples[i] = noise() * 0.001;
  for (const { at, kind } of events) {
    const start = Math.floor(at * rate);
    const length = kind === 'clap' ? Math.floor(0.03 * rate) : Math.floor(0.6 * rate);
    for (let i = 0; i < length && start + i < total; i += 1) {
      const fade = kind === 'clap' ? Math.exp(-i / (0.004 * rate)) : 1;
      samples[start + i] += noise() * 0.6 * fade;
    }
  }
  return samples;
}

test('two claps make a double clap; one clap, three claps or speech don’t', () => {
  const count = (events) => new ClapDetector(48000).process(sound(48000, events)).filter((e) => e === 'double').length;
  assert.equal(count([{ at: 1, kind: 'clap' }, { at: 1.35, kind: 'clap' }]), 1);
  assert.equal(count([{ at: 1, kind: 'clap' }]), 0);
  assert.equal(count([{ at: 1, kind: 'clap' }, { at: 1.3, kind: 'clap' }, { at: 1.6, kind: 'clap' }]), 0);
  assert.equal(count([{ at: 1, kind: 'speech' }, { at: 1.9, kind: 'speech' }]), 0);
  assert.equal(count([{ at: 1, kind: 'clap' }, { at: 2.5, kind: 'clap' }]), 0, 'too far apart');
});

// ---- Whisper ------------------------------------------------------------------------------------

test('whisper is given only fixed values and app-made paths', () => {
  const args = speech.whisperArguments({ model: 'C:\\m.bin', file: 'C:\\t\\x.wav', threads: 4 });
  assert.deepEqual(args.slice(0, 8), ['-m', 'C:\\m.bin', '-f', 'C:\\t\\x.wav', '-l', 'en', '-t', '4']);
  assert.ok(args.includes('--no-timestamps') && args.includes('--no-prints'));
  assert.equal(args[args.indexOf('--prompt') + 1], speech.PROMPT);
});

test('what Whisper hands back is tidied, and Raj is written Raaj', () => {
  assert.equal(speech.transcript(' Go to Netflix profile Raj and play Fight Club.\n'), 'Go to Netflix profile Raaj and play Fight Club.');
  assert.equal(speech.transcript('[BLANK_AUDIO]\n'), '');
  assert.equal(speech.transcript(' (music) ♪ '), '');
  assert.equal(speech.transcript(' you\n'), '');
  assert.equal(speech.transcript('[00:00:00.000 --> 00:00:02.000]  open notepad'), 'open notepad');
  assert.equal(speech.correctNames('Rajasthan and raj'), 'Rajasthan and Raaj');
  // Whisper repeating its prompt is not someone speaking, and the prompt holds no commands.
  assert.equal(speech.transcript(' STARK, Raaj, Netflix, YouTube.'), '');
  assert.equal(parse(speech.PROMPT), null);
});

test('voice says why it can’t be used, and refuses anything but a WAV', async () => {
  assert.match(new VoiceInput({ platform: 'darwin', folder: '/nowhere' }).problem, /needs Windows/);
  assert.match(new VoiceInput({ platform: 'win32', folder: '/nowhere' }).problem, /Reinstall/);
  const voice = new VoiceInput({ platform: 'win32', folder: '/nowhere' });
  voice.manifest = { cli: 'x', model: 'y' };
  Object.defineProperty(voice, 'problem', { value: null });
  await assert.rejects(voice.transcribe(Buffer.from('not a recording at all, just some text')), /couldn’t be read/);
});

// ---- Commands -----------------------------------------------------------------------------------

test('Netflix, YouTube and research commands', () => {
  const cases = [
    ['play lo-fi beats on YouTube', { type: 'youtubePlay', query: 'lo-fi beats' }],
    ['open YouTube and play Kishore Kumar songs', { type: 'youtubePlay', query: 'kishore kumar songs' }],
    ['play Dune on YouTube in Chrome', { type: 'youtubePlay', query: 'dune' }],
    ['open YouTube and play something', { type: 'openSite', address: 'youtube.com' }],
    ['play The Middle on Netflix', { type: 'netflixPlay', title: 'the middle' }],
    ['open Netflix and play Dark', { type: 'netflixPlay', title: 'dark' }],
    ['go to Netflix profile Raaj', { type: 'netflixProfile', profile: 'raaj' }],
    ['Go to Netflix profile Raaj and play fight club', { type: 'netflixProfile', profile: 'raaj', title: 'fight club' }],
    ['research global perspective for animal welfare', { type: 'research', topic: 'global perspective for animal welfare' }],
    ['hey stark, do some research on coral reefs please', { type: 'research', topic: 'coral reefs' }],
    ['open Edge and research bees', { type: 'research', topic: 'bees' }],
    ['research', { type: 'research', topic: '' }],
    ['tell me what you found', { type: 'researchRecall' }],
    ['search YouTube for lo-fi', { type: 'search', site: 'youtube', query: 'lo-fi' }],
    ['open Notepad', { type: 'openApp', names: ['notepad'] }],
  ];
  for (const [text, expected] of cases) assert.deepEqual(parse(text), expected, text);
  for (const text of ['research shows that dogs dream', 'how do I research a topic', 'don’t play Dune on YouTube', 'what is research']) {
    assert.ok(!parse(text) || !['research', 'youtubePlay'].includes(parse(text).type), text);
  }
});

// ---- Rules ported from the Mac ------------------------------------------------------------------

const marked = '&pp=ygULbG8tZmkgYmVhdHM%3D';
test('YouTube: adverts, Shorts and playlists are skipped; the best of the first five wins', () => {
  const links = [
    { name: 'Watch', url: 'https://www.youtube.com/watch?v=ad1' },
    { name: 'Make the track fit', url: 'https://www.youtube.com/watch?v=ad1' },
    { name: 'Shorts', url: 'https://www.youtube.com/shorts/x' },
    { name: 'A playlist', url: `https://www.youtube.com/watch?v=p&list=PL1${marked}` },
    { name: '3:46', url: `https://www.youtube.com/watch?v=a${marked}` },
    { name: 'Tum Hi Ho unplugged cover', url: `https://www.youtube.com/watch?v=a${marked}` },
    { name: 'Tum Hi Ho Arijit Singh lyrics 4 minutes, 22 seconds', url: `https://www.youtube.com/watch?v=b&list=RDb${marked}` },
  ];
  assert.equal(youtube.best('Tum Hi Ho by Arijit Singh', links).url.includes('v=b'), true);
  assert.equal(youtube.best('the tum hi ho song', links).url.includes('v=a'), true);
  assert.equal(youtube.best('anything', links.slice(0, 4)), null);
  assert.equal(youtube.spokenTitle('Chill mix 1 hour, 44 minutes'), 'Chill mix');
});

test('Netflix: exact names, the profile screen, and only the player counts as playing', () => {
  assert.ok(netflix.isPickerHeading('Who’s watching?'));
  assert.ok(netflix.isProfile('Hakim!', 'hakim') && !netflix.isProfile('Hakim Jr', 'hakim'));
  assert.ok(netflix.isPlayer('https://www.netflix.com/watch/8012345'));
  assert.ok(!netflix.isPlayer('https://www.netflix.com/title/8012345'));
});

test('research reads only public pages, one per site, never the search engine itself', () => {
  assert.ok(research.isReadable('https://www.woah.org/en/welfare'));
  for (const bad of ['http://plain.org/a', 'https://192.168.1.1/admin', 'https://localhost/x', 'https://files.org/report.pdf',
    'https://www.youtube.com/watch?v=1', 'https://www.researchgate.net/x', 'https://www.google.co.in/search?q=x', 'https://user:pw@site.org/']) {
    assert.ok(!research.isReadable(bad), bad);
  }
  const chosen = research.choose([
    { url: 'https://www.google.com/url?q=https%3A%2F%2Fwww.mdpi.com%2Fa&sa=U' },
    { url: 'https://www.mdpi.com/b' },
    { url: 'https://www.bing.com/search?q=more' },
    { url: 'https://wfa.org/x' },
  ], 'https://www.bing.com/search?q=bees');
  assert.deepEqual(chosen, ['https://www.mdpi.com/a', 'https://wfa.org/x']);
});

// ---- The fixed steps, with a pretend browser ----------------------------------------------------

function browserWith({ pages = {}, front = true, dialogButtons = [], picker = false, links = null } = {}) {
  const done = { opened: [], invoked: [] };
  let address = '';
  let showingPicker = picker;
  return {
    done,
    open: async (url) => { done.opened.push(url); address = url; return true; },
    front: async () => ({ isDefault: front }),
    address: async () => address,
    links: async (part) => (links ? links(address) : []).filter((link) => link.url.includes(part)),
    find: async ({ within }) => {
      if (showingPicker) return [{ name: 'Who’s watching?', kind: 'text' }, { name: 'Raaj', kind: 'link' }, { name: 'Kids', kind: 'link' }];
      if (within === 'dialog') return dialogButtons;
      if (address.includes('netflix.com/search')) return [{ name: 'Dark', kind: 'link' }, { name: 'Play', kind: 'button' }];
      return [];
    },
    invoke: async (item) => {
      done.invoked.push(item);
      if (item.name === 'Raaj') showingPicker = false;
      if (item.within === 'dialog') address = 'https://www.netflix.com/watch/1';
      return true;
    },
    text: async () => pages[new URL(address).hostname] ?? '',
    search: async () => { address = 'https://www.bing.com/search?q=x'; return true; },
  };
}

test('Netflix: picks the profile, then plays, pressing Play only inside the pop-up', async () => {
  const browser = browserWith({ picker: true, dialogButtons: [{ name: 'Play', kind: 'button' }] });
  const tasks = createBrowserTasks({ browser, pause: 1 });
  assert.equal((await tasks.chooseNetflixProfile('raaj')).kind, 'selected');
  assert.equal((await tasks.playOnNetflix('dark')).kind, 'playing');
  assert.ok(!browser.done.invoked.some((item) => item.name === 'Play' && item.within !== 'dialog'), 'the big Play button is never pressed');
});

test('Netflix: no profile screen means it is already in a profile; no pop-up means no Play', async () => {
  const browser = browserWith({ links: () => Array.from({ length: 20 }, (_, i) => ({ name: `t${i}`, url: `https://www.netflix.com/title/${i}` })) });
  assert.equal((await createBrowserTasks({ browser, pause: 1 }).chooseNetflixProfile('raaj')).kind, 'noPicker');
  assert.equal((await createBrowserTasks({ browser: browserWith(), pause: 1 }).playOnNetflix('dark')).kind, 'noPlayButton');
  assert.equal((await createBrowserTasks({ browser: browserWith({ front: false }), pause: 1 }).playOnNetflix('dark')).kind, 'noBrowser');
});

test('the diary keeps steps and counts, never what was asked for', async () => {
  const lines = [];
  const browser = browserWith({ links: () => [{ name: 'Secret Song Title', url: `https://www.youtube.com/watch?v=a${marked}` }] });
  browser.find = async () => [{ name: 'Pause (k)', kind: 'button' }];
  browser.invoke = async () => true;
  const original = browser.address;
  let pressed = false;
  browser.address = async () => (pressed ? 'https://www.youtube.com/watch?v=a' : original());
  const invoke = browser.invoke;
  browser.invoke = async (item) => { pressed = true; return invoke(item); };
  const result = await createBrowserTasks({ browser, pause: 1, log: (area, message) => lines.push(`${area} ${message}`) }).playOnYouTube('secret song title');
  assert.equal(result.kind, 'playing');
  assert.ok(lines.length >= 2);
  assert.ok(lines.every((line) => !/secret|song|title/i.test(line)), lines.join(' | '));
});

test('research opens at most five tabs, the search included, and reads each page', async () => {
  const sites = ['a.org', 'b.org', 'c.org', 'd.org', 'e.org', 'f.org'];
  const pages = Object.fromEntries(sites.map((site) => [`www.${site}`, `About bees on ${site}. `.repeat(30)]));
  const browser = browserWith({ pages, links: () => sites.map((site) => ({ name: site, url: `https://www.${site}/bees` })) });
  const read = await createBrowserTasks({ browser, pause: 1 }).readAbout('bees', { searchUrl: 'https://www.google.com/search?q=bees' });
  assert.equal(read.kind, 'read');
  assert.equal(read.tabs, research.MAXIMUM_TABS);
  assert.equal(browser.done.opened.length, 4, 'four results, plus the search tab');
  assert.deepEqual(read.pages.map((page) => page.site), ['a.org', 'b.org', 'c.org', 'd.org']);
});

test('the engine: research is shown, not read out, until asked for; secrets aren’t searched', async () => {
  const sent = [];
  const engine = createEngine({
    apps: async () => [], openApp: async () => {}, openUrl: async () => {},
    media: { readAbout: async () => ({ kind: 'read', tabs: 3, pages: [{ site: 'a.org', text: 'x' }, { site: 'b.org', text: 'y' }] }) },
    canSummarise: async () => true,
    summarise: async (topic) => { sent.push(topic); return 'Bees matter.'; },
  });
  assert.match((await engine.reply('tell me what you found')).text, /haven’t done any research/);
  const reply = await engine.reply('research bees');
  assert.equal(reply.text, 'Bees matter. Sources: a.org and b.org. The pages are open in your browser.');
  assert.match(reply.spoken, /tell me what you found/);
  assert.equal((await engine.reply('tell me what you found')).text, reply.text);
  assert.match((await engine.reply('research my password hunter2')).text, /haven’t searched/);
  assert.match((await engine.reply('research my blood test results')).text, /sounds private/);
  assert.deepEqual(sent, ['bees']);
});

test('private words are recognised; ordinary ones aren’t', () => {
  assert.ok(privacy.holdsSecret('my card is 4111 1111 1111 1111') && privacy.holdsSecret('what is my password'));
  assert.ok(privacy.isPrivate('my blood test results') && privacy.isPrivate('our mortgage'));
  for (const text of ['how do banks work', 'coral reefs', 'the history of money']) assert.ok(!privacy.isPrivate(text), text);
});

// ---- ChatGPT sign-in ----------------------------------------------------------------------------

test('sign-in: the attempt is checked, codes and client IDs are handled as on the Mac', () => {
  const attempt = chatgpt.newAttempt();
  assert.equal(attempt.challenge, crypto.createHash('sha256').update(attempt.verifier).digest('base64url'));
  const url = new URL(chatgpt.authorizeUrl({ attempt, port: 1455, hostId: 'urn:uuid:1', registered: null }));
  assert.equal(url.host, 'auth.openai.com');
  assert.equal(url.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:1455/auth/callback');
  assert.throws(() => chatgpt.callback({ state: 'other', code: 'c', client_id: 'x' }, { attempt }), /unexpected/);
  assert.throws(() => chatgpt.callback({ state: attempt.state, error: 'access_denied' }, { attempt }), /cancelled/);
  assert.deepEqual(chatgpt.callback({ state: attempt.state, code: 'c', client_id: 'oaiapp_1' }, { attempt }), { code: 'c', clientId: 'oaiapp_1' });
  assert.throws(() => chatgpt.callback({ state: attempt.state, code: 'c', client_id: 'dynamic_agent_client' }, { attempt }));
  assert.throws(() => chatgpt.tokens('{"error":"invalid_grant"}', 400), /expired/);
});

test('sign-in: the ID token’s signature and claims are verified', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
  const make = (claims, key = privateKey) => {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${head}.${body}.${crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
  };
  const good = { iss: 'https://auth.openai.com', aud: 'oaiapp_1', exp: Date.now() / 1000 + 600, nonce: 'n', sub: 'user-1', email: 'a@b.c' };
  const check = (claims, key) => chatgpt.identity({ idToken: make(claims, key), keys: { keys: [jwk] }, clientId: 'oaiapp_1', nonce: 'n' });
  assert.deepEqual(check(good), { subject: 'user-1', email: 'a@b.c' });
  assert.throws(() => check({ ...good, nonce: 'other' }));
  assert.throws(() => check({ ...good, aud: 'someone-else' }));
  assert.throws(() => check({ ...good, exp: Date.now() / 1000 - 600 }));
  assert.throws(() => check(good, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey));
});

test('answers: events, refusals, models and plain text', () => {
  assert.deepEqual(chatgpt.event('data: {"type":"response.output_text.delta","delta":"Hi"}'), { text: 'Hi' });
  assert.deepEqual(chatgpt.event('data: {"type":"response.completed"}'), { done: true });
  assert.equal(chatgpt.event('event: ping'), null);
  assert.match(chatgpt.refusal(429, null), /usage limit/);
  assert.equal(chatgpt.pickModel('', [{ id: 'big' }, { id: 'gpt-mini' }]), 'gpt-mini');
  assert.deepEqual(chatgpt.models('{"models":[{"slug":"a","visibility":"list"},{"slug":"b","visibility":"hide"}]}'), [{ id: 'a', name: 'a' }]);
  assert.equal(chatgpt.plainText('**Bees** are\n- small'), 'Bees are\nsmall');
  const body = JSON.parse(chatgpt.responsesBody({ model: 'm', instructions: 'i', prompt: 'p' }));
  assert.equal(body.store, false);
  assert.equal(body.stream, true);
  assert.equal(body.tools, undefined, 'no tools: ChatGPT can only write');
});
