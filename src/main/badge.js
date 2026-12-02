'use strict';

const path = require('node:path');
const { BrowserWindow, screen, ipcMain } = require('electron');

const WIDTH = 380;
const SHORT = 80;
const TALL = 130;
const SHORT_LINGER = 5000;
const LONG_LINGER = 12000;

/**
 * A small floating badge at the top of the screen, shown while STARK listens, thinks or replies and its
 * own window isn't in front. It never takes focus. Clicking a reply opens STARK.
 */
class Badge {
  constructor({ onOpen }) {
    this.onOpen = onOpen;
    this.window = null;
    this.linger = null;
    this.last = { state: 'idle' };
    ipcMain.on('badge:open', () => { this.hide(); this.onOpen(); });
  }

  create() {
    this.window = new BrowserWindow({
      width: WIDTH, height: SHORT, show: false, frame: false, transparent: true, resizable: false, movable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, fullscreenable: false,
      webPreferences: { preload: path.join(__dirname, 'badgePreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    this.window.setAlwaysOnTop(true, 'screen-saver');
    this.window.setVisibleOnAllWorkspaces(true);
    this.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.window.webContents.on('will-navigate', (event) => event.preventDefault());
    // Anything sent before the page has loaded would be lost, so the latest update waits for it.
    this.ready = false;
    this.pending = null;
    this.window.webContents.once('did-finish-load', () => {
      this.ready = true;
      if (this.pending) this.window.webContents.send('badge:update', this.pending);
      this.pending = null;
    });
    this.window.loadFile(path.join(__dirname, '..', 'renderer', 'badge.html'));
  }

  /** `update` is { state, transcript, reply, followUp }; `appInFront` is true when STARK's window is focused. */
  update(update, appInFront) {
    if (!this.window) this.create();
    const was = this.last;
    this.last = update;
    if (appInFront) return this.hide();

    if (update.state === 'idle') {
      // A reply that was being shown stays up for a while, so it can be read or clicked.
      if (was.state === 'speaking' && this.window.isVisible() && !this.linger) {
        const long = (was.reply || '').length > 140;
        this.linger = setTimeout(() => this.hide(), long ? LONG_LINGER : SHORT_LINGER);
      } else if (!this.linger) {
        this.hide();
      }
      return;
    }
    clearTimeout(this.linger);
    this.linger = null;
    const replying = update.state === 'speaking';
    this.place(replying ? TALL : SHORT);
    this.window.setIgnoreMouseEvents(!replying); // Only a reply can be clicked; otherwise it never gets in the way.
    if (this.ready) this.window.webContents.send('badge:update', update);
    else this.pending = update;
    if (!this.window.isVisible()) this.window.showInactive();
  }

  place(height) {
    const area = screen.getPrimaryDisplay().workArea;
    this.window.setBounds({ x: Math.round(area.x + (area.width - WIDTH) / 2), y: area.y + 12, width: WIDTH, height });
  }

  hide() {
    clearTimeout(this.linger);
    this.linger = null;
    if (this.window && this.window.isVisible()) this.window.hide();
  }
}

module.exports = { Badge };
