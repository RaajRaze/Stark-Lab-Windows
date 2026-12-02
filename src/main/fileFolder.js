'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isBlocked, isInside } = require('../core/files');

const MAXIMUM_DEPTH = 5;
const MAXIMUM_FILES = 20_000;
const CACHE_MS = 30_000;

/**
 * The one folder STARK may open files from. Only plain files inside it are listed: no hidden files,
 * no links or junctions (so nothing can lead outside), no programs, scripts, installers or shortcuts.
 */
class FileFolder {
  constructor(store, { openPath }) {
    this.store = store;
    this.openPath = openPath;
    this.cache = null;
  }

  get folder() { return this.store.get('filesEnabled') ? this.store.get('filesFolder') : null; }

  setFolder(folder) {
    this.store.set('filesFolder', folder);
    this.cache = null;
  }

  setEnabled(enabled) {
    this.store.set('filesEnabled', Boolean(enabled));
    this.cache = null;
  }

  /** The files, or null if no folder is chosen or this is switched off. Throws a readable error if the folder can't be read. */
  list() {
    const folder = this.folder;
    if (!folder) return null;
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.entries;
    let root;
    try {
      root = fs.realpathSync(folder);
      if (!fs.statSync(root).isDirectory()) throw new Error('not a folder');
    } catch {
      throw new Error('The folder you chose isn’t there any more. Choose it again in the control panel.');
    }
    const entries = [];
    walk(root, root, 0, entries);
    entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    this.cache = { at: Date.now(), entries };
    return entries;
  }

  info() {
    const folder = this.store.get('filesFolder');
    let count = null;
    let problem = null;
    try { count = this.folder ? this.list().length : null; } catch (error) { problem = error.message; }
    return { folder, enabled: this.store.get('filesEnabled'), count, problem };
  }

  /** Checked again at the moment of opening, in case the folder changed since it was read. */
  async open(entry) {
    const root = fs.realpathSync(this.folder);
    const full = path.join(root, entry.relativePath);
    let real;
    try { real = fs.realpathSync(full); } catch { throw new Error(`${entry.name} isn’t there any more.`); }
    const stat = fs.lstatSync(full);
    if (!isInside(real, root) || stat.isSymbolicLink() || !stat.isFile() || isBlocked(entry.name)) {
      throw new Error(`I won’t open ${entry.name}. It isn’t a plain file in your files folder.`);
    }
    const failure = await this.openPath(real);
    if (failure) throw new Error(failure);
  }
}

function walk(root, directory, depth, entries) {
  if (depth > MAXIMUM_DEPTH || entries.length >= MAXIMUM_FILES) return;
  let items;
  try { items = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
  for (const item of items) {
    if (entries.length >= MAXIMUM_FILES) return;
    if (item.name.startsWith('.') || item.name.startsWith('$') || item.name.toLowerCase() === 'desktop.ini') continue;
    if (item.isSymbolicLink()) continue;
    const full = path.join(directory, item.name);
    if (item.isDirectory()) {
      let real;
      try { real = fs.realpathSync(full); } catch { continue; }
      if (isInside(real, root)) walk(root, full, depth + 1, entries); // A junction pointing outside is skipped here.
    } else if (item.isFile() && !isBlocked(item.name)) {
      entries.push({ name: item.name, relativePath: path.relative(root, full) });
    }
  }
}

module.exports = { FileFolder, walk };
