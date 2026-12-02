'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The only things the page can ask the app to do.
contextBridge.exposeInMainWorld('stark', {
  ask: (text) => ipcRenderer.invoke('stark:ask', String(text)),
  listen: () => ipcRenderer.invoke('stark:listen'),
  cancelListening: () => ipcRenderer.invoke('stark:cancel-listening'),
  info: () => ipcRenderer.invoke('stark:info'),
  onTalk: (callback) => ipcRenderer.on('stark:talk', () => callback()),
});
