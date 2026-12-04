'use strict';

// Launches the real app window (real preload, real page, real IPC, real settings file, real timers, a real
// files folder and the real floating badge) with a fake computer behind it, uses the page, and checks what
// it shows. Run with: npm run smoke
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, BrowserWindow, ipcMain } = require('electron');

const { createEngine } = require('../src/core/engine');
const { parse } = require('../src/core/commands');
const matcher = require('../src/core/matcher');
const sites = require('../src/core/sites');
const routineRules = require('../src/core/routines');
const { registerIpc } = require('../src/main/ipc');
const { Store, DEFAULTS } = require('../src/main/store');
const { TimerStore } = require('../src/main/timerStore');
const { FileFolder } = require('../src/main/fileFolder');
const { unavailableSystem } = require('../src/main/systemControl');
const { Badge } = require('../src/main/badge');
const { createBrowserTasks } = require('../src/core/browser');

const OUT = process.env.SMOKE_OUT || path.join(__dirname, '..', 'smoke-out');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stark-smoke-'));
const opened = { apps: [], urls: [], files: [] };
const apps = [{ name: 'Notepad' }, { name: 'Calculator' }, { name: 'Microsoft Word' }, { name: 'Microsoft Edge' }];
const voice = { available: false, transcribe: async () => { throw new Error('Voice input needs Windows. You can type instead.'); }, cancel() {} };

/** A pretend browser on YouTube's results, so the fixed YouTube steps can be seen end to end. */
function pretendBrowser() {
  let address = '';
  return {
    open: async (url) => { opened.urls.push(url); address = url; return true; },
    front: async () => ({ isDefault: true }),
    address: async () => address,
    links: async () => (address.includes('youtube')
      ? [{ name: 'Lo-fi beats to study to', url: 'https://www.youtube.com/watch?v=abc&pp=ygUFbG9maQ%3D%3D' }]
      : ['bees.org', 'pollinators.net', 'wildlife.org', 'gardens.com', 'farming.org', 'insects.edu'].map((site) => ({ name: site, url: `https://www.${site}/bees` }))),
    find: async () => (address.includes('/watch') ? [{ name: 'Pause (k)', kind: 'button' }] : []),
    invoke: async ({ url }) => { address = url; return true; },
    text: async () => 'Bees pollinate flowers. '.repeat(40),
    search: async () => { address = 'https://www.bing.com/search?q=bees'; return true; },
  };
}

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const folder = path.join(TEMP, 'Books');
  fs.mkdirSync(folder);
  for (const name of ['Chemistry Textbook.pdf', 'Physics Textbook.pdf', 'setup.exe']) fs.writeFileSync(path.join(folder, name), 'x');

  const store = new Store(path.join(TEMP, 'settings.json'), DEFAULTS);
  let win;
  const send = (channel, payload) => win && win.webContents.send(channel, payload);
  const timers = new TimerStore(store, {
    onFire: (timer) => send('stark:alert', { text: `Time’s up. ${timer.label ? `Your ${timer.label} timer` : 'Your timer'} is done.` }),
    onSilence: () => send('stark:silenced'),
  });
  const files = new FileFolder(store, { openPath: async (file) => { opened.files.push(path.basename(file)); return ''; } });
  files.choose = async () => { files.setFolder(folder); return files.info(); };
  const routines = {
    list: () => store.get('routines') ?? [],
    save(input) {
      const routine = { id: input.id || crypto.randomUUID(), name: String(input.name).trim(), steps: input.steps };
      const problems = routineRules.problems(routine, routines.list(), { parse, findApp: (n) => matcher.match(apps, n).kind, knownSite: sites.knownSite });
      if (problems.length) return { ok: false, problems };
      store.set('routines', [...routines.list().filter((r) => r.id !== routine.id), routine]);
      return { ok: true, routine };
    },
    remove(id) { store.set('routines', routines.list().filter((r) => r.id !== id)); return routines.list(); },
  };
  let loginOn = false;
  const login = { get: () => loginOn, set: (on) => { loginOn = on; } };
  const engine = createEngine({
    apps: async () => apps,
    openApp: async (a) => opened.apps.push(a.name),
    openUrl: async (u) => opened.urls.push(u),
    timers: { add: async (k, l, d) => timers.add(k, l, d), list: async () => timers.list(), cancel: async (ids) => timers.cancel(ids), silence: async () => timers.silence() },
    files: { list: async () => files.list(), open: (entry) => files.open(entry) },
    system: unavailableSystem(),
    routines: async () => routines.list(),
    media: createBrowserTasks({ browser: pretendBrowser(), pause: 10 }),
    canSummarise: async () => true,
    summarise: async () => 'Bees are important pollinators.',
  });

  const badge = new Badge({ onOpen: () => {} });
  let lastState = null;
  registerIpc({
    ipcMain, engine, voice, store, timers, files, routines, login,
    chatGPT: {
      info: () => ({ signedIn: true, email: 'someone@example.com', models: [{ id: 'small', name: 'Small' }], model: 'small', problem: null }),
      signIn: () => ({}), cancelSignIn: () => {}, signOut: () => ({}), chooseModel: () => ({}),
    },
    info: () => ({ platform: 'test', voiceAvailable: false, voiceProblem: 'Voice input needs Windows. You can type instead.', shortcut: 'Ctrl+Alt+Space', version: 'smoke', browserControl: true }),
    onState: (update) => { lastState = update; },
    telemetry: () => ({ cpu: 0.42, memory: 0.61, totalMemory: 16 * 1073741824, uptime: 93784, onBattery: false }),
    onSettingChanged: (key, value) => { for (const w of [win, control]) if (w && !w.isDestroyed()) w.webContents.send('stark:setting', { key, value }); },
    showControl: () => {},
    runInMain: (text) => win.webContents.send('stark:run', text),
  });
  let control = null;
  timers.start();

  win = new BrowserWindow({
    width: 1180, height: 760, show: false, backgroundColor: '#020409',
    webPreferences: { preload: path.join(__dirname, '../src/main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const problems = [];
  win.webContents.on('console-message', (event) => { if (event.level === 'warning' || event.level === 'error') problems.push(event.message); });
  await win.loadFile(path.join(__dirname, '../src/renderer/index.html'));
  await sleep(1200);

  const js = (code) => win.webContents.executeJavaScript(code);
  const say = async (text) => {
    await js(`(() => { const i = document.getElementById('input'); i.value = ${JSON.stringify(text)}; document.getElementById('composer').requestSubmit(); })()`);
    await sleep(450);
  };
  const lastReply = () => js(`(() => { const items = [...document.querySelectorAll('.msg.assistant .bubble, .msg.system .bubble')]; return items.at(-1)?.textContent ?? ''; })()`);
  const click = (id) => js(`document.getElementById(${JSON.stringify(id)}).click()`);

  // ---- The page and its safety ----
  const bridge = await js('Object.keys(window.stark).sort().join()');
  check('the bridge has only the expected doors', bridge === 'ask,cancelListening,chatGPT,clap,files,info,onAlert,onClapPause,onRun,onSetting,onSilenced,onStageFront,onStop,onTalk,reportState,routines,run,settings,showControl,telemetry,timers,transcribe', bridge);
  check('page cannot reach Node', await js(`typeof require === 'undefined' && typeof process === 'undefined'`));
  check('not in demo mode', (await js(`document.getElementById('demo-tag').hidden`)) === true);

  // ---- Commands from before ----
  await say('open notepad');
  check('opens an installed app', (await lastReply()) === 'Opened Notepad.' && opened.apps.includes('Notepad'), await lastReply());
  await say('what is 6 times 7');
  check('does sums', (await lastReply()) === '6 × 7 is 42.', await lastReply());
  await say('<img src=x onerror=alert(1)>');
  check('page text is never read as HTML', (await js(`document.querySelectorAll('.msg img').length`)) === 0);

  // ---- 3D reactor, on by default ----
  await sleep(800);
  check('the 3D reactor loads and runs', await js(`typeof window.STARK === 'object' && !document.getElementById('reactor').hidden && document.getElementById('reactor2d').hidden`));
  const frames = await js('window.STARK ? window.STARK.describe().frames : 0');
  await sleep(600);
  check('the 3D reactor is drawing', (await js('window.STARK ? window.STARK.describe().frames : 0')) > frames);

  // ---- Timers, alerts and the badge's state ----
  await say('set a timer for 1 second for tea');
  check('sets a timer', (await lastReply()) === 'Tea timer set for 1 second.', await lastReply());
  // The alert waits until STARK has finished saying "Tea timer set", so it never talks over a reply.
  let announced = false;
  for (let i = 0; i < 40 && !announced; i += 1) {
    await sleep(250);
    announced = await js(`[...document.querySelectorAll('.msg.assistant .bubble')].some((b) => b.textContent === 'Time’s up. Your tea timer is done.')`);
  }
  check('the alert is announced in the conversation, after the reply', announced);
  check('the page tells the app what it is doing (for the badge)', lastState && ['speaking', 'idle'].includes(lastState.state), JSON.stringify(lastState));
  await say('stop');
  check('stop silences', (await lastReply()) === 'Stopped.', await lastReply());
  await say('set an alarm for 7 am');
  check('sets an alarm', (await lastReply()).startsWith('Alarm set for 7:00 am'), await lastReply());

  // ---- New commands, through the fixed browser steps ----
  await say('play lo-fi beats on YouTube');
  check('plays a YouTube search result', (await lastReply()) === 'Playing “Lo-fi beats to study to” on YouTube.', await lastReply());
  await say('research bees');
  const researched = await lastReply();
  check('research shows the summary with its source', researched.startsWith('Bees are important pollinators. Sources:'), researched);
  check('the summary is tagged as ChatGPT’s', (await js(`[...document.querySelectorAll('.msg.assistant .who')].at(-1).textContent`)).includes('CHATGPT'));
  check('research opened at most five tabs, the search included', opened.urls.filter((u) => !u.includes('youtube')).length <= 4);
  await say('tell me what you found');
  check('the findings are given when asked', (await lastReply()) === researched, await lastReply());

  // ---- The control panel, in its own window ----
  control = new BrowserWindow({
    width: 420, height: 1600, show: false, backgroundColor: '#020409',
    webPreferences: { preload: path.join(__dirname, '../src/main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  control.webContents.on('console-message', (event) => { if (event.level === 'warning' || event.level === 'error') problems.push(`control: ${event.message}`); });
  await control.loadFile(path.join(__dirname, '../src/renderer/control.html'));
  await sleep(800);
  const cjs = (code) => control.webContents.executeJavaScript(code);
  const cclick = (id) => cjs(`document.getElementById(${JSON.stringify(id)}).click()`);
  check('nothing offers to stop ringing when nothing rings', await cjs(`getComputedStyle(document.getElementById('stop-ringing')).display === 'none'`));
  check('the alarm is listed with a cancel button', (await cjs(`document.getElementById('timer-list').textContent`)).includes('alarm'));
  await cjs(`document.querySelector('#timer-list button').click()`);
  await sleep(300);
  check('cancelling from the list works', timers.list().length === 0);

  await cjs(`(() => { const s = document.getElementById('follow-up'); s.checked = false; s.dispatchEvent(new Event('change')); })()`);
  await sleep(200);
  check('a setting is saved to the settings file', new Store(path.join(TEMP, 'settings.json'), DEFAULTS).get('followUp') === false);

  await cclick('files-choose');
  await sleep(300);
  const shown = await cjs(`document.getElementById('files-folder').textContent`);
  check('choosing a folder shows only its safe files', shown.includes('(2 files)'), shown);

  await cclick('routine-new');
  await cjs(`document.getElementById('routine-name').value = 'lock the screen'; document.getElementById('routine-steps').value = 'open photoshop';`);
  await cjs(`document.getElementById('routine-editor').requestSubmit()`);
  await sleep(300);
  const listed = await cjs(`document.getElementById('routine-problems').textContent`);
  check('a bad routine is explained, not saved', listed.includes('clashes with a command') && listed.includes('no installed app'), listed);
  await cjs(`document.getElementById('routine-name').value = 'Morning'; document.getElementById('routine-steps').value = 'open notepad\\nset a timer for 5 minutes';`);
  await cjs(`document.getElementById('routine-editor').requestSubmit()`);
  await sleep(300);
  check('a good routine is saved and listed', (await cjs(`document.getElementById('routine-list').textContent`)).includes('Morning (2 commands)'));
  check('the control panel has the AI answers and clap sections', await cjs(`!!document.getElementById('chatgpt-sign-in') && !!document.getElementById('clap')`));

  fs.writeFileSync(path.join(OUT, 'control.png'), (await control.webContents.capturePage()).toPNG());
  await cclick('use-3d');
  await sleep(500);
  check('the 3D switch in the control window reaches the main window', await js(`document.getElementById('reactor').hidden && !document.getElementById('reactor2d').hidden`));
  await cjs(`document.querySelector('#routine-list button').click()`);
  await sleep(600);
  check('RUN in the control window runs the routine in the main window', (await lastReply()).startsWith('Morning:'), await lastReply());

  // ---- Files and routines by voice ----
  await say('open file chemistry texbook');
  check('opens a file, forgiving a typo', (await lastReply()) === 'Opened Chemistry Textbook.pdf.' && opened.files.includes('Chemistry Textbook.pdf'), await lastReply());
  await say('open file setup');
  check('never opens a program from the folder', !opened.files.includes('setup.exe'), await lastReply());
  await say('run morning');
  check('runs a routine, reporting each step', (await lastReply()).startsWith('Morning: Opened Notepad. Timer set for 5 minutes.'), await lastReply());
  await say('turn on dark mode');
  check('a setting that needs Windows says so', (await lastReply()).includes('works on Windows'), await lastReply());

  // ---- The floating badge ----
  badge.update({ state: 'speaking', reply: 'A long answer. '.repeat(20), transcript: '', followUp: false }, false);
  await sleep(900);
  const badgeText = await badge.window.webContents.executeJavaScript(`[document.getElementById('title').textContent, document.getElementById('detail').textContent.length, document.getElementById('more').hidden]`);
  check('the badge shows a reply and offers the full text when it is long', badgeText[0] === 'STARK' && badgeText[1] > 100 && badgeText[2] === false, JSON.stringify(badgeText));
  badge.update({ state: 'listening', reply: '', transcript: '', followUp: true }, false);
  await sleep(300);
  check('the badge says when it is listening for a reply', (await badge.window.webContents.executeJavaScript(`document.getElementById('title').textContent`)) === 'LISTENING FOR A REPLY');
  badge.update({ state: 'thinking', reply: '', transcript: '', followUp: false }, true);
  check('the badge hides while STARK is in front', !badge.window.isVisible());

  // ---- Layout, and the credit line ----
  const credit = await js(`(() => { const r = document.querySelector('.credit').getBoundingClientRect(); return { size: parseFloat(getComputedStyle(document.querySelector('.credit')).fontSize), left: r.left, bottom: innerHeight - r.bottom, text: document.querySelector('.credit').textContent }; })()`);
  check('the credit line is bottom left, 18 px (the Mac uses 13)', credit.text === 'Made by Raaj Penwala' && credit.size >= 18 && credit.left < 40 && credit.bottom < 30, JSON.stringify(credit));
  await sleep(2200);
  check('the SYSTEM panel shows live readings', (await js(`document.getElementById('cpu-value').textContent`)) === '42%');
  check('the MODULES panel lists the modules', (await js(`document.getElementById('modules').children.length`)) === 7);
  const offScreen = () => js(`(() => {
    const bad = [];
    for (const id of ['talk', 'hint', 'input', 'state-label']) {
      const r = document.getElementById(id).getBoundingClientRect();
      if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1) bad.push(id);
    }
    return bad.join();
  })()`);
  check('all controls fit in the usual window', (await offScreen()) === '', await offScreen());
  win.setContentSize(760, 520);
  await sleep(400);
  check('all controls fit in the smallest window', (await offScreen()) === '', await offScreen());
  win.setContentSize(1400, 880);
  await sleep(500);
  check('no errors in the page console', problems.length === 0, problems.join(' | '));
  fs.writeFileSync(path.join(OUT, 'window.png'), (await win.webContents.capturePage()).toPNG());

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  (${r.detail})`}`);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  fs.rmSync(TEMP, { recursive: true, force: true });
  app.exit(failed.length ? 1 : 0);
});
