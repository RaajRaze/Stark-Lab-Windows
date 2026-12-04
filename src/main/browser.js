'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

/**
 * Talks to StarkBrowser.exe (windows/StarkBrowser.cs), which reads and presses things in the default
 * browser through Windows UI Automation. One request per line, as JSON, and only data: what to search
 * for or which link to press. The helper refuses page work unless the default browser is in front.
 */
class BrowserHelper {
  constructor({ file = BrowserHelper.file(), platform = process.platform, timeout = 20_000 } = {}) {
    this.file = file;
    this.platform = platform;
    this.timeout = timeout;
    this.child = null;
    this.waiting = new Map();
    this.nextId = 1;
    this.buffer = '';
  }

  static file() {
    const packaged = process.resourcesPath && path.join(process.resourcesPath, 'helper', 'StarkBrowser.exe');
    return packaged && fs.existsSync(packaged) ? packaged : path.join(__dirname, '..', '..', 'vendor', 'helper', 'StarkBrowser.exe');
  }

  get available() { return this.platform === 'win32' && fs.existsSync(this.file); }

  #start() {
    if (this.child) return this.child;
    const child = spawn(this.file, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.child = child;
    // Writing to a helper that has died (blocked, or missing) must never take the app down.
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      this.buffer += chunk;
      let end;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, end).trim();
        this.buffer = this.buffer.slice(end + 1);
        let reply;
        try { reply = JSON.parse(line); } catch { continue; }
        const waiter = this.waiting.get(reply.id);
        if (!waiter) continue;
        this.waiting.delete(reply.id);
        clearTimeout(waiter.timer);
        if (reply.ok) waiter.resolve(reply); else waiter.reject(new Error(reply.error || 'The browser helper failed.'));
      }
    });
    const ended = () => {
      if (this.child !== child) return;
      this.child = null;
      this.buffer = '';
      for (const waiter of this.waiting.values()) { clearTimeout(waiter.timer); waiter.reject(new Error('The browser helper stopped.')); }
      this.waiting.clear();
    };
    child.on('exit', ended);
    child.on('error', ended);
    return child;
  }

  /** Sends one request. A helper that doesn't answer in time is restarted. */
  request(op, data = {}) {
    if (!this.available) return Promise.reject(new Error('Browser control needs the Windows app.'));
    const child = this.#start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error('The browser took too long to answer.'));
        if (this.child === child) { child.kill(); this.child = null; }
      }, this.timeout);
      this.waiting.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ ...data, id, op })}\n`);
    });
  }

  stop() { if (this.child) { this.child.kill(); this.child = null; } }
}

/**
 * The browser as browser.js in core wants it. Each call answers rather than throws, so the fixed steps
 * there can keep looking until a page is ready.
 */
function createBrowser({ helper, openExternal, allowed, log = () => {} }) {
  // The helper's refusals are fixed sentences ("The default browser isn't in front."), safe to keep.
  const quietly = async (work, fallback) => { try { return await work(); } catch (error) { log('helper', error.message); return fallback; } };
  return {
    /** Opens an address in the default browser, if `allowed` says it may be opened. */
    open: (url) => quietly(async () => {
      if (!allowed(url)) return false;
      await openExternal(url);
      return true;
    }, false),
    front: () => quietly(async () => (await helper.request('front')).front, null),
    address: () => quietly(async () => (await helper.request('address')).address || null, null),
    links: (part) => quietly(async () => (await helper.request('links', { part: String(part), limit: 400 })).links, []),
    find: ({ kinds, within = 'page', contains = [] }) => quietly(async () => (await helper.request('find', { kinds, within, contains, limit: 300 })).items, []),
    invoke: ({ kind, name = '', url = '', within = 'page' }) => quietly(async () => (await helper.request('invoke', { kind, name, url, within })).done, false),
    text: () => quietly(async () => (await helper.request('text', { limit: 200_000 })).text, ''),
    search: (query) => quietly(async () => (await helper.request('search', { query: String(query) })).done, false),
  };
}

module.exports = { BrowserHelper, createBrowser };
