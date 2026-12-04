'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The only things the page can ask the app to do.
contextBridge.exposeInMainWorld('stark', {
  ask: (text) => ipcRenderer.invoke('stark:ask', String(text)),
  /** A WAV recording, as bytes, for Whisper to read on this PC. */
  transcribe: (recording) => ipcRenderer.invoke('stark:transcribe', recording),
  cancelListening: () => ipcRenderer.invoke('stark:cancel-listening'),
  clap: () => ipcRenderer.send('stark:clap'),
  showControl: () => ipcRenderer.invoke('stark:control:show'),
  /** From the control window: runs a routine in the main window, where the reply is shown and spoken. */
  run: (text) => ipcRenderer.invoke('stark:run', String(text).slice(0, 500)),
  onRun: (callback) => ipcRenderer.on('stark:run', (_event, text) => callback(String(text))),
  telemetry: () => ipcRenderer.invoke('stark:telemetry'),
  onClapPause: (callback) => ipcRenderer.on('stark:clap-pause', (_event, pause) => callback({ reason: String(pause && pause.reason), on: Boolean(pause && pause.on) })),
  onStageFront: (callback) => ipcRenderer.on('stark:stage-front', (_event, front) => callback(Boolean(front))),
  onSetting: (callback) => ipcRenderer.on('stark:setting', (_event, change) => callback(change)),
  info: () => ipcRenderer.invoke('stark:info'),
  onTalk: (callback) => ipcRenderer.on('stark:talk', () => callback()),
  onAlert: (callback) => ipcRenderer.on('stark:alert', (_event, alert) => callback({ text: String(alert && alert.text) })),
  onSilenced: (callback) => ipcRenderer.on('stark:silenced', () => callback()),
  onStop: (callback) => ipcRenderer.on('stark:stop', () => callback()),
  reportState: (update) => ipcRenderer.send('stark:state', update),
  settings: {
    get: () => ipcRenderer.invoke('stark:settings:get'),
    set: (key, value) => ipcRenderer.invoke('stark:settings:set', key, value),
    setOpenAtLogin: (on) => ipcRenderer.invoke('stark:login:set', Boolean(on)),
  },
  timers: {
    list: () => ipcRenderer.invoke('stark:timers:list'),
    cancel: (id) => ipcRenderer.invoke('stark:timers:cancel', String(id)),
    silence: () => ipcRenderer.invoke('stark:timers:silence'),
  },
  files: {
    info: () => ipcRenderer.invoke('stark:files:info'),
    choose: () => ipcRenderer.invoke('stark:files:choose'),
    remove: () => ipcRenderer.invoke('stark:files:remove'),
    enable: (on) => ipcRenderer.invoke('stark:files:enable', Boolean(on)),
  },
  chatGPT: {
    info: () => ipcRenderer.invoke('stark:chatgpt:info'),
    signIn: () => ipcRenderer.invoke('stark:chatgpt:sign-in'),
    cancel: () => ipcRenderer.invoke('stark:chatgpt:cancel'),
    signOut: () => ipcRenderer.invoke('stark:chatgpt:sign-out'),
    chooseModel: (id) => ipcRenderer.invoke('stark:chatgpt:model', String(id)),
    openUsage: () => ipcRenderer.invoke('stark:chatgpt:usage'),
    onChange: (callback) => ipcRenderer.on('stark:chatgpt', (_event, info) => callback(info)),
  },
  routines: {
    list: () => ipcRenderer.invoke('stark:routines:list'),
    save: (routine) => ipcRenderer.invoke('stark:routines:save', routine),
    remove: (id) => ipcRenderer.invoke('stark:routines:delete', String(id)),
  },
});
