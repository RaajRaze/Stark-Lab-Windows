'use strict';

// Runs the real page's microphone path with Chromium's fake microphone playing a recording, so it can be
// checked without a real microphone: the permission rule, the audio worklet loading from the app's files,
// end-of-speech detection, the 16 kHz WAV and its trip to the app, and the clap listener.
// Run with: npx electron smoke/microphone.js voice   (or clap)
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { createEngine } = require('../src/core/engine');
const { registerIpc } = require('../src/main/ipc');
const { Store, DEFAULTS } = require('../src/main/store');
const { allowMicrophone } = require('../src/main/permissions');

const mode = process.argv.includes('clap') ? 'clap' : 'voice';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
// Test only: Chromium's sandboxed audio service can't open the recording file otherwise.
app.commandLine.appendSwitch('disable-features', 'AudioServiceSandbox');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture',
  path.join(__dirname, '..', 'test', 'fixtures', mode === 'clap' ? 'double-clap.wav' : 'fake-microphone.wav'));

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  const temp = fs.mkdtempSync(path.join(app.getPath('temp'), 'stark-mic-'));
  const store = new Store(path.join(temp, 'settings.json'), { ...DEFAULTS, clapEnabled: mode === 'clap' });
  let win = null;
  allowMicrophone(session.defaultSession, () => win && win.webContents);
  let received = null;
  let claps = 0;
  const voice = {
    available: true,
    cancel() {},
    transcribe: async (recording) => {
      const bytes = Buffer.from(recording);
      received = { riff: bytes.toString('ascii', 0, 4), wave: bytes.toString('ascii', 8, 12), rate: bytes.readUInt32LE(24), seconds: (bytes.length - 44) / 32000 };
      return 'open notepad';
    },
  };
  const opened = [];
  const engine = createEngine({ apps: async () => [{ name: 'Notepad' }], openApp: async (a) => opened.push(a.name), openUrl: async () => {} });
  registerIpc({
    ipcMain, engine, voice, store,
    chatGPT: { info: () => ({ signedIn: false, models: [] }) },
    info: () => ({ platform: 'test', voiceAvailable: true, shortcut: 'Ctrl+Alt+Space', version: 'smoke', browserControl: false }),
    onClap: () => { claps += 1; },
  });

  win = new BrowserWindow({
    width: 1300, height: 820, show: false,
    webPreferences: { preload: path.join(__dirname, '../src/main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const problems = [];
  win.webContents.on('console-message', (event) => { if (event.level === 'warning' || event.level === 'error') problems.push(event.message); });
  await win.loadFile(path.join(__dirname, '../src/renderer/index.html'));
  await sleep(1500);
  const js = (code) => win.webContents.executeJavaScript(code);

  if (mode === 'voice') {
    await js(`document.getElementById('talk').click()`);
    let reply = '';
    for (let i = 0; i < 60 && !reply.startsWith('Opened'); i += 1) {
      await sleep(250);
      reply = await js(`[...document.querySelectorAll('.msg.assistant .bubble, .msg.system .bubble')].at(-1)?.textContent ?? ''`);
    }
    check('the microphone opens and the recording reaches the app', received !== null, reply);
    check('the recording is a WAV file', received && received.riff === 'RIFF' && received.wave === 'WAVE', JSON.stringify(received));
    check('it is 16 kHz, as Whisper wants', received && received.rate === 16000, JSON.stringify(received));
    check('it stops after the pause, not at the time limit', received && received.seconds > 1.5 && received.seconds < 7, JSON.stringify(received));
    check('what was heard runs as a command', reply === 'Opened Notepad.' && opened.includes('Notepad'), reply);
  } else {
    for (let i = 0; i < 40 && claps === 0; i += 1) await sleep(250);
    check('a double clap from the microphone reaches the app', claps >= 1, `claps: ${claps}`);
    check('the MODULES panel says the microphone is on for claps', (await js(`[...document.querySelectorAll('#modules li')].at(-1).textContent`)).includes('MIC ON'));
  }
  check('no errors in the page console', problems.length === 0, problems.join(' | '));

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  (${r.detail})`}`);
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed (${mode})`);
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(results.every((r) => r.ok) ? 0 : 1);
});
