'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The floating badge can only receive what to show, and ask for STARK to be opened.
contextBridge.exposeInMainWorld('badge', {
  onUpdate: (callback) => ipcRenderer.on('badge:update', (_event, update) => callback(update)),
  open: () => ipcRenderer.send('badge:open'),
});
