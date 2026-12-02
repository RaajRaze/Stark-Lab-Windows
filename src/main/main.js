'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const {
  app, BrowserWindow, ipcMain, shell, globalShortcut, session, Tray, Menu, nativeImage, Notification, dialog,
  powerMonitor, desktopCapturer, screen,
} = require('electron');

const { createEngine } = require('../core/engine');
const { parse } = require('../core/commands');
const sites = require('../core/sites');
const matcher = require('../core/matcher');
const routineRules = require('../core/routines');
const timerWords = require('../core/timers');
const { scan } = require('./apps');
const { VoiceInput } = require('./voice');
const { registerIpc } = require('./ipc');
const { Store, DEFAULTS } = require('./store');
const { TimerStore } = require('./timerStore');
const { FileFolder } = require('./fileFolder');
const { windowsSystem, unavailableSystem } = require('./systemControl');
const { Badge } = require('./badge');

const TALK_SHORTCUT = 'Control+Alt+Space';
const APP_URL = `file://${path.join(__dirname, '..', 'renderer', 'index.html')}`;
const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
// Started by Windows at sign-in: stay out of the way until asked for.
const QUIET_START = process.argv.includes('--hidden');

let mainWindow = null;
let tray = null;
let quitting = false;
const voice = new VoiceInput();
let cachedApps = null;
let cachedAt = 0;

/** The installed apps, rescanned at most every minute so new installs are found. */
function installedApps() {
  if (!cachedApps || Date.now() - cachedAt > 60_000) {
    cachedApps = scan();
    cachedAt = Date.now();
  }
  return cachedApps;
}

async function openApp(entry) {
  if (entry.kind === 'uri') {
    await shell.openExternal(entry.target);
  } else {
    // A program name or a full path found by the scan; shell.openPath runs it without a shell.
    const failure = await shell.openPath(entry.target);
    if (failure) throw new Error(failure);
  }
}

async function openUrl(url) {
  // Only plain https links to a normal host are ever opened.
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !sites.recognise(parsed.hostname)) throw new Error('Refused to open that link.');
  await shell.openExternal(parsed.toString());
}

// ---- Everything that has to be kept between runs ----------------------------------------

let store;
let timers;
let files;
let badge;

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

/** A timer or alarm is due: STARK says so, chimes (in the page), and Windows shows a notification. */
function alertFor(timer, lateMs) {
  const name = timer.label ? `Your ${timer.label} ${timer.kind}` : `Your ${timer.kind}`;
  let text = timer.kind === 'timer'
    ? `Time’s up. ${name} is done.`
    : `It’s ${timerWords.clock(new Date(timer.fireDate))}. ${name} is going off.`;
  if (lateMs > 90_000) text += ` That was due ${timerWords.duration(Math.round(lateMs / 1000))} ago.`;
  send('stark:alert', { text });
  if (Notification.isSupported()) {
    new Notification({ title: timer.kind === 'timer' ? 'Timer done' : 'Alarm', body: text, silent: true, icon: ICON }).show();
  }
}

async function captureScreen() {
  const display = screen.getPrimaryDisplay();
  const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
  const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  if (!source) throw new Error('Windows didn’t let me capture the screen.');
  return source.thumbnail.toPNG();
}

const routines = {
  list: () => store.get('routines') ?? [],
  /** Saves a routine if nothing is wrong with it; otherwise returns the problems in words. */
  save(input) {
    const routine = {
      id: typeof input?.id === 'string' && input.id ? input.id.slice(0, 100) : crypto.randomUUID(),
      name: String(input?.name ?? '').trim().slice(0, 100),
      steps: Array.isArray(input?.steps) ? input.steps.map((step) => String(step).trim().slice(0, 300)).filter(Boolean) : [],
    };
    const others = routines.list();
    const problems = routineRules.problems(routine, others, {
      parse,
      findApp: (name) => matcher.match(installedApps(), name).kind,
      knownSite: sites.knownSite,
    });
    const isNew = !others.some((other) => other.id === routine.id);
    if (isNew && others.length >= routineRules.MAXIMUM_ROUTINES) problems.push(`You can keep up to ${routineRules.MAXIMUM_ROUTINES} routines.`);
    if (problems.length) return { ok: false, problems };
    store.set('routines', isNew ? [...others, routine] : others.map((other) => (other.id === routine.id ? routine : other)));
    return { ok: true, routine };
  },
  remove(id) {
    store.set('routines', routines.list().filter((routine) => routine.id !== id));
    return routines.list();
  },
};

const login = {
  get: () => app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
  set: (on) => app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }),
};

// ---- Windows, tray and shortcut ------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    show: false,
    backgroundColor: '#020409',
    title: 'STARK LAB',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Keeps speaking replies and alerts while the window is hidden in the tray.
      backgroundThrottling: false,
    },
  });

  // The page can never navigate away or open new windows.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadURL(APP_URL);
  mainWindow.once('ready-to-show', () => { if (!QUIET_START) mainWindow.show(); });

  // Closing the window keeps STARK running in the tray, so timers and the shortcut keep working.
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (!store.get('toldAboutTray') && Notification.isSupported()) {
      store.set('toldAboutTray', true);
      new Notification({ title: 'STARK is still running', body: 'It’s in the system tray. Right-click its icon to quit.', icon: ICON }).show();
    }
  });
  mainWindow.on('focus', () => badge.hide());
  mainWindow.on('closed', () => { mainWindow = null; });
}

function showMain() {
  if (!mainWindow) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

const appInFront = () => Boolean(mainWindow && mainWindow.isVisible() && mainWindow.isFocused());

/** From any app: listen without bringing the window forward. The floating badge shows what is happening. */
function talkFromAnywhere() {
  if (!mainWindow) createWindow();
  send('stark:talk');
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('STARK LAB');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Show STARK', click: showMain },
    { label: 'Talk (Ctrl+Alt+Space)', click: talkFromAnywhere },
    { label: 'Stop', click: () => { timers.silence(); send('stark:stop'); } },
    { type: 'separator' },
    { label: 'Open at sign-in', type: 'checkbox', checked: login.get(), click: (item) => login.set(item.checked) },
    { type: 'separator' },
    { label: 'Quit STARK LAB', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.on('click', showMain);
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
}

// ---- Start ---------------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', showMain);

  app.whenReady().then(() => {
    app.setAppUserModelId('com.starklab.windows'); // Needed for Windows notifications.
    // The page may use no browser permissions (the microphone is read by the app itself, not the page).
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

    store = new Store(path.join(app.getPath('userData'), 'stark-settings.json'), DEFAULTS);
    if (!store.get('routinesSeeded')) {
      store.set('routines', routineRules.STARTERS.map((routine) => ({ id: crypto.randomUUID(), ...routine })));
      store.set('routinesSeeded', true);
    }
    timers = new TimerStore(store, {
      onFire: alertFor,
      onSilence: () => send('stark:silenced'),
    });
    files = new FileFolder(store, { openPath: (file) => shell.openPath(file) });
    files.choose = async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose the one folder STARK may open files from', properties: ['openDirectory'],
      });
      if (!result.canceled && result.filePaths[0]) files.setFolder(result.filePaths[0]);
      return files.info();
    };
    const system = process.platform === 'win32'
      ? windowsSystem({ capture: captureScreen, desktop: () => app.getPath('desktop') })
      : unavailableSystem();

    const engine = createEngine({
      apps: async () => installedApps(),
      openApp,
      openUrl,
      timers: {
        add: async (kind, label, fireDate) => timers.add(kind, label, fireDate),
        list: async () => timers.list(),
        cancel: async (ids) => timers.cancel(ids),
        silence: async () => timers.silence(),
      },
      files: { list: async () => files.list(), open: (entry) => files.open(entry) },
      system,
      routines: async () => routines.list(),
    });

    badge = new Badge({ onOpen: showMain });
    registerIpc({
      ipcMain, engine, voice, store, timers, files, routines, login,
      info: () => ({ platform: process.platform, voiceAvailable: voice.available, shortcut: TALK_SHORTCUT, version: app.getVersion() }),
      onState: (update) => badge.update(update, appInFront()),
    });
    createWindow();
    createTray();
    timers.start();
    powerMonitor.on('resume', () => timers.recheck());
    try { globalShortcut.register(TALK_SHORTCUT, () => (appInFront() ? send('stark:talk') : talkFromAnywhere())); } catch { /* another app owns it */ }
    app.on('activate', showMain);
  });

  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); voice.cancel(); });
  // Keep running in the tray when the window is closed.
  app.on('window-all-closed', () => { if (quitting) app.quit(); });
}
