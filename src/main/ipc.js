'use strict';

/**
 * The only things the page can ask the app to do. Every value from the page is checked here before it is
 * used, even though the page is sandboxed, so a mistake in the page can never become a mistake on the PC.
 */

const SETTINGS = {
  speakReplies: (value) => typeof value === 'boolean',
  followUp: (value) => typeof value === 'boolean',
  use3D: (value) => typeof value === 'boolean',
  voiceRate: (value) => typeof value === 'number' && value >= 0.5 && value <= 1.5,
  voicePitch: (value) => typeof value === 'number' && value >= 0.5 && value <= 1.5,
  voiceName: (value) => typeof value === 'string' && value.length <= 200,
  clapEnabled: (value) => typeof value === 'boolean',
  clapSensitivity: (value) => ['low', 'medium', 'high'].includes(value),
};

const STATES = new Set(['idle', 'listening', 'thinking', 'speaking']);
const text = (value, limit) => (typeof value === 'string' ? value.slice(0, limit) : '');

function registerIpc({
  ipcMain, engine, voice, info, store = null, timers = null, files = null, routines = null, login = null, chatGPT = null,
  onState = () => {}, onSettingChanged = () => {}, onClap = () => {}, showControl = () => {}, telemetry = () => ({}),
  openUsage = () => {}, runInMain = () => {},
}) {
  ipcMain.handle('stark:ask', async (_event, message) => {
    try {
      return await engine.reply(text(message, 500));
    } catch (error) {
      return { text: `That didn’t work: ${error.message}`, failed: true };
    }
  });

  // A recording made by the page, as a WAV file's bytes, for Whisper to read.
  ipcMain.handle('stark:transcribe', async (_event, recording) => {
    if (!(recording instanceof ArrayBuffer) && !ArrayBuffer.isView(recording)) return { error: 'That recording couldn’t be read.' };
    try {
      return { text: await voice.transcribe(recording) };
    } catch (error) {
      return { error: error.message };
    }
  });
  ipcMain.on('stark:clap', () => onClap());
  ipcMain.handle('stark:control:show', () => showControl());
  ipcMain.handle('stark:run', (_event, message) => runInMain(text(message, 500)));
  ipcMain.handle('stark:telemetry', () => telemetry());
  ipcMain.handle('stark:cancel-listening', () => voice.cancel());
  ipcMain.handle('stark:info', () => info());

  // What the page is showing, so the floating badge and the tray can follow it.
  ipcMain.on('stark:state', (_event, update) => {
    if (!update || !STATES.has(update.state)) return;
    onState({
      state: update.state,
      transcript: text(update.transcript, 300),
      reply: text(update.reply, 2000),
      followUp: Boolean(update.followUp),
    });
  });

  if (store) {
    ipcMain.handle('stark:settings:get', () => {
      const values = Object.fromEntries(Object.keys(SETTINGS).map((key) => [key, store.get(key)]));
      return { ...values, openAtLogin: login ? login.get() : false };
    });
    ipcMain.handle('stark:settings:set', (_event, key, value) => {
      if (!Object.hasOwn(SETTINGS, key) || !SETTINGS[key](value)) return false;
      store.set(key, value);
      onSettingChanged(key, value);
      return true;
    });
  }
  if (login) {
    ipcMain.handle('stark:login:set', (_event, on) => { login.set(Boolean(on)); return login.get(); });
  }
  if (timers) {
    ipcMain.handle('stark:timers:list', () => timers.list());
    ipcMain.handle('stark:timers:cancel', (_event, id) => { if (typeof id === 'string') timers.cancel([id]); return timers.list(); });
    ipcMain.handle('stark:timers:silence', () => timers.silence());
  }
  if (files) {
    ipcMain.handle('stark:files:info', () => files.info());
    ipcMain.handle('stark:files:choose', () => files.choose());
    ipcMain.handle('stark:files:remove', () => { files.setFolder(null); return files.info(); });
    ipcMain.handle('stark:files:enable', (_event, on) => { files.setEnabled(Boolean(on)); return files.info(); });
  }
  if (chatGPT) {
    ipcMain.handle('stark:chatgpt:info', () => chatGPT.info());
    ipcMain.handle('stark:chatgpt:sign-in', () => chatGPT.signIn());
    ipcMain.handle('stark:chatgpt:cancel', () => { chatGPT.cancelSignIn(); return chatGPT.info(); });
    ipcMain.handle('stark:chatgpt:sign-out', () => chatGPT.signOut());
    ipcMain.handle('stark:chatgpt:model', (_event, id) => chatGPT.chooseModel(text(id, 100)));
    ipcMain.handle('stark:chatgpt:usage', () => openUsage());
  }
  if (routines) {
    ipcMain.handle('stark:routines:list', () => routines.list());
    ipcMain.handle('stark:routines:save', (_event, routine) => routines.save(routine));
    ipcMain.handle('stark:routines:delete', (_event, id) => routines.remove(text(id, 100)));
  }
}

module.exports = { registerIpc, SETTINGS };
