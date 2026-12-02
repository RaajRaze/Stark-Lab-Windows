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

const OUT = process.env.SMOKE_OUT || path.join(__dirname, '..', 'smoke-out');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stark-smoke-'));
const opened = { apps: [], urls: [], files: [] };
const apps = [{ name: 'Notepad' }, { name: 'Calculator' }, { name: 'Microsoft Word' }, { name: 'Microsoft Edge' }];
const voice = { available: false, listen: async () => { throw new Error('Voice input needs Windows. You can type instead.'); }, cancel() {} };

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
  });

  const badge = new Badge({ onOpen: () => {} });
  let lastState = null;
  registerIpc({
    ipcMain, engine, voice, store, timers, files, routines, login,
    info: () => ({ platform: 'test', voiceAvailable: false, shortcut: 'Ctrl+Alt+Space', version: 'smoke' }),
    onState: (update) => { lastState = update; },
  });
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
  check('the bridge has only the expected doors', bridge === 'ask,cancelListening,files,info,listen,onAlert,onSilenced,onStop,onTalk,reportState,routines,settings,timers', bridge);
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

  // ---- The control panel ----
  await click('tab-control');
  await sleep(500);
  check('nothing offers to stop ringing when nothing rings', await js(`getComputedStyle(document.getElementById('stop-ringing')).display === 'none'`));
  check('the control tab shows the controls', await js(`!document.getElementById('view-control').hidden && document.getElementById('view-conversation').hidden`));
  check('the alarm is listed with a cancel button', (await js(`document.getElementById('timer-list').textContent`)).includes('alarm'));
  await js(`document.querySelector('#timer-list button').click()`);
  await sleep(300);
  check('cancelling from the list works', timers.list().length === 0);

  await js(`(() => { const s = document.getElementById('follow-up'); s.checked = false; s.dispatchEvent(new Event('change')); })()`);
  await sleep(200);
  check('a setting is saved to the settings file', new Store(path.join(TEMP, 'settings.json'), DEFAULTS).get('followUp') === false);

  await click('files-choose');
  await sleep(300);
  const shown = await js(`document.getElementById('files-folder').textContent`);
  check('choosing a folder shows only its safe files', shown.includes('(2 files)'), shown);

  await click('routine-new');
  await js(`document.getElementById('routine-name').value = 'lock the screen'; document.getElementById('routine-steps').value = 'open photoshop';`);
  await js(`document.getElementById('routine-editor').requestSubmit()`);
  await sleep(300);
  const listed = await js(`document.getElementById('routine-problems').textContent`);
  check('a bad routine is explained, not saved', listed.includes('clashes with a command') && listed.includes('no installed app'), listed);
  await js(`document.getElementById('routine-name').value = 'Morning'; document.getElementById('routine-steps').value = 'open notepad\\nset a timer for 5 minutes';`);
  await js(`document.getElementById('routine-editor').requestSubmit()`);
  await sleep(300);
  check('a good routine is saved and listed', (await js(`document.getElementById('routine-list').textContent`)).includes('Morning (2 commands)'));

  fs.writeFileSync(path.join(OUT, 'control.png'), (await win.webContents.capturePage()).toPNG());
  await click('use-3d');
  await sleep(300);
  check('the 3D switch goes back to the flat reactor', await js(`document.getElementById('reactor').hidden && !document.getElementById('reactor2d').hidden`));
  await click('tab-conversation');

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

  // ---- Layout ----
  const offScreen = () => js(`(() => {
    const bad = [];
    for (const id of ['talk', 'hint', 'input', 'state-label', 'tab-control']) {
      const r = document.getElementById(id).getBoundingClientRect();
      if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1) bad.push(id);
    }
    return bad.join();
  })()`);
  check('all controls fit in the usual window', (await offScreen()) === '', await offScreen());
  win.setContentSize(760, 520);
  await sleep(400);
  check('all controls fit in the smallest window', (await offScreen()) === '', await offScreen());
  win.setContentSize(1180, 728);
  await sleep(300);
  check('no errors in the page console', problems.length === 0, problems.join(' | '));
  fs.writeFileSync(path.join(OUT, 'window.png'), (await win.webContents.capturePage()).toPNG());

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  (${r.detail})`}`);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  fs.rmSync(TEMP, { recursive: true, force: true });
  app.exit(failed.length ? 1 : 0);
});
