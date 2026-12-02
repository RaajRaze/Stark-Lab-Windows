'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell, globalShortcut, session } = require('electron');

const { createEngine } = require('../core/engine');
const sites = require('../core/sites');
const { scan } = require('./apps');
const { VoiceInput } = require('./voice');
const { registerIpc } = require('./ipc');

const TALK_SHORTCUT = 'Control+Alt+Space';
const APP_URL = `file://${path.join(__dirname, '..', 'renderer', 'index.html')}`;

let mainWindow = null;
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

const engine = createEngine({ apps: async () => installedApps(), openApp, openUrl });

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#020409',
    title: 'STARK LAB',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // The page can never navigate away or open new windows; links go to the default browser only if they are https.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadURL(APP_URL);
  mainWindow.on('closed', () => { mainWindow = null; });
}

function talkFromAnywhere() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('stark:talk');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // The page may use no browser permissions (the microphone is read by the app itself, not the page).
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    registerIpc({ ipcMain, engine, voice, info: () => ({ platform: process.platform, voiceAvailable: voice.available, shortcut: TALK_SHORTCUT, version: app.getVersion() }) });
    createWindow();
    try { globalShortcut.register(TALK_SHORTCUT, talkFromAnywhere); } catch { /* another app owns it */ }
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('will-quit', () => { globalShortcut.unregisterAll(); voice.cancel(); });
  app.on('window-all-closed', () => app.quit());
}
