'use strict';

// Launches the real app window (real preload, real page, real IPC) with a fake computer behind it,
// types commands into the page, and checks what the page shows. Run with: npm run smoke
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const { createEngine } = require('../src/core/engine');
const { registerIpc } = require('../src/main/ipc');

const OUT = process.env.SMOKE_OUT || path.join(__dirname, '..', 'smoke-out');
const opened = { apps: [], urls: [] };
const apps = [{ name: 'Notepad' }, { name: 'Calculator' }, { name: 'Microsoft Word' }, { name: 'Microsoft Edge' }];
const engine = createEngine({
  apps: async () => apps,
  openApp: async (a) => opened.apps.push(a.name),
  openUrl: async (u) => opened.urls.push(u),
  now: () => new Date('2026-12-02T14:05:00'),
});
const voice = { available: false, listen: async () => { throw new Error('Voice input needs Windows. You can type instead.'); }, cancel() {} };

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  registerIpc({ ipcMain, engine, voice, info: () => ({ platform: 'test', voiceAvailable: false, shortcut: 'Ctrl+Alt+Space', version: 'smoke' }) });

  const win = new BrowserWindow({
    width: 1180, height: 760, show: false, backgroundColor: '#020409',
    webPreferences: { preload: path.join(__dirname, '../src/main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const problems = [];
  win.webContents.on('console-message', (event) => { if (event.level === 'warning' || event.level === 'error') problems.push(event.message); });
  await win.loadFile(path.join(__dirname, '../src/renderer/index.html'));
  await sleep(400);

  const js = (code) => win.webContents.executeJavaScript(code);
  const say = async (text) => {
    await js(`(() => { const i = document.getElementById('input'); i.value = ${JSON.stringify(text)}; document.getElementById('composer').requestSubmit(); })()`);
    await sleep(350);
  };
  const lastReply = () => js(`(() => { const items = [...document.querySelectorAll('.msg.assistant .bubble, .msg.system .bubble')]; return items.at(-1)?.textContent ?? ''; })()`);
  const state = () => js(`document.getElementById('state-label').textContent`);

  check('preload exposes only the stark bridge', await js(`Object.keys(window.stark).sort().join()`) === 'ask,cancelListening,info,listen,onTalk');
  check('page cannot reach Node', await js(`typeof require === 'undefined' && typeof process === 'undefined'`));
  check('not in demo mode', (await js(`document.getElementById('demo-tag').hidden`)) === true);

  await say('open notepad');
  check('opens an installed app', (await lastReply()) === 'Opened Notepad.' && opened.apps.includes('Notepad'), await lastReply());
  await say('search for cats & dogs');
  check('search opens an encoded https link', opened.urls.length === 1 && new URL(opened.urls[0]).searchParams.get('q') === 'cats dogs', opened.urls[0]);
  await say('what is 6 times 7');
  check('does sums', (await lastReply()) === '6 × 7 is 42.', await lastReply());
  await say('what time is it');
  check('tells the time', (await lastReply()) === 'It’s 14:05.', await lastReply());
  await say('open microsoft');
  check('asks when several apps fit', (await lastReply()).startsWith('More than one app matches'), await lastReply());
  await say('open photoshop');
  check('says when an app is missing', (await lastReply()).includes('couldn’t find an app called “photoshop”'), await lastReply());
  await say('<img src=x onerror=alert(1)>');
  check('page text is never read as HTML', (await js(`document.querySelectorAll('.msg img').length`)) === 0);
  await say('help');
  check('help lists what it can do', (await lastReply()).includes('open apps'), await lastReply());
  check('went back to a resting state', ['IDLE', 'SPEAKING'].includes(await state()), await state());
  check('no errors in the page console', problems.length === 0, problems.join(' | '));
  check('nothing was opened by the HTML attempt', opened.apps.length === 1 && opened.urls.length === 1);

  await js(`document.getElementById('talk').click()`);
  await sleep(300);
  check('talk without voice says so', (await js(`document.getElementById('hint').textContent`)).includes('Voice input needs'));

  // Everything must stay on screen, at the usual size and at the smallest the window allows.
  const offScreen = () => js(`(() => {
    const bad = [];
    for (const id of ['talk', 'hint', 'input', 'state-label', 'speak']) {
      const r = document.getElementById(id).getBoundingClientRect();
      if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1) bad.push(id);
    }
    const reactor = document.getElementById('reactor').getBoundingClientRect();
    if (Math.abs(reactor.width - reactor.height) > 1) bad.push('reactor-not-square');
    return bad.join();
  })()`);
  check('all controls fit in the usual window', (await offScreen()) === '', await offScreen());
  win.setContentSize(760, 520);
  await sleep(400);
  check('all controls fit in the smallest window', (await offScreen()) === '', await offScreen());
  win.setContentSize(1180, 728);
  await sleep(400);

  const image = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'window.png'), image.toPNG());

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  (${r.detail})`}`);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  app.exit(failed.length ? 1 : 0);
});
