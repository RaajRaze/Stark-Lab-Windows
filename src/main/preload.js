'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The only things the page can ask the app to do.
contextBridge.exposeInMainWorld('stark', {
  ask: (text) => ipcRenderer.invoke('stark:ask', String(text)),
  listen: (options) => ipcRenderer.invoke('stark:listen', { followUp: Boolean(options && options.followUp) }),
  cancelListening: () => ipcRenderer.invoke('stark:cancel-listening'),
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
  routines: {
    list: () => ipcRenderer.invoke('stark:routines:list'),
    save: (routine) => ipcRenderer.invoke('stark:routines:save', routine),
    remove: (id) => ipcRenderer.invoke('stark:routines:delete', String(id)),
  },
});
