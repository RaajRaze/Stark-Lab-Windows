'use strict';

const path = require('node:path');

// Opening files, but only from the one folder the user chose: matching what was said to a file name,
// and the rules for what may never be opened.

function key(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const stemOf = (name) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

/** Letters to add, remove, change or swap to turn one word into another; null if more than `limit`. */
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return null;
  let before = new Array(b.length + 1).fill(0);
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = previous;
    previous = row;
  }
  return previous[b.length] <= limit ? previous[b.length] : null;
}

/** Words of three letters or fewer must be exact; longer ones may be one or two letters off. */
const allowedMistakes = (word) => (word.length <= 3 ? 0 : (word.length <= 6 ? 1 : 2));

/**
 * Finds a file from what was said. Capitals, punctuation and accents don't matter, the extension may be
 * left out or said as "dot pdf", and a small typo is forgiven when one file clearly wins.
 * Returns { kind: 'found', entry } | { kind: 'ambiguous', choices } | { kind: 'notFound' }.
 */
function matchFile(entries, spoken) {
  const items = entries.map((entry) => ({ entry, stem: key(stemOf(entry.name)), full: key(entry.name) }));
  const wanted = key(String(spoken).replace(/ dot /gi, ' '));
  if (!wanted) return { kind: 'notFound' };
  const result = (list) => (list.length === 1 ? { kind: 'found', entry: list[0].entry } : { kind: 'ambiguous', choices: list.map((item) => item.entry) });

  const exact = items.filter((item) => item.stem === wanted || item.full === wanted);
  if (exact.length) return result(exact);

  const words = wanted.split(' ');
  const tiers = [
    items.filter((item) => item.stem.startsWith(wanted)),
    items.filter((item) => { const have = new Set(item.full.split(' ')); return words.every((word) => have.has(word)); }),
  ];
  for (const tier of tiers) if (tier.length) return result(tier);

  // Typos and misheard words.
  const scored = [];
  for (const item of items) {
    const have = item.full.split(' ');
    let total = 0;
    let all = true;
    for (const word of words) {
      const nearest = Math.min(...have.map((other) => distance(word, other, allowedMistakes(word))).filter((d) => d !== null));
      if (!Number.isFinite(nearest)) { all = false; break; }
      total += nearest;
    }
    if (all) scored.push({ item, total });
  }
  if (!scored.length) return { kind: 'notFound' };
  const lowest = Math.min(...scored.map((s) => s.total));
  return result(scored.filter((s) => s.total === lowest).map((s) => s.item));
}

/**
 * What may never be opened by voice: opening these runs a program, installs something, changes the
 * system, or mounts a disk. On Windows that includes scripts that Windows runs when "opened" (.js, .vbs).
 */
const BLOCKED_EXTENSIONS = new Set([
  // Programs and installers.
  'exe', 'com', 'scr', 'pif', 'msi', 'msp', 'msix', 'msixbundle', 'appx', 'appxbundle', 'application', 'appref-ms',
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'ps1xml', 'psc1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'cpl', 'msc',
  'jar', 'py', 'pyw', 'pl', 'rb', 'php', 'lua', 'sh', 'command', 'app', 'pkg', 'dmg',
  // Shortcuts and things that change the system.
  'lnk', 'url', 'scf', 'shb', 'shs', 'reg', 'inf', 'dll', 'sys', 'drv', 'ocx', 'gadget', 'diagcab', 'settingcontent-ms',
  'library-ms', 'searchconnector-ms', 'theme', 'themepack', 'deskthemepack',
  // Disk images, which mount.
  'iso', 'img', 'vhd', 'vhdx',
]);

function isBlocked(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 && BLOCKED_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** True only if `file` is inside `folder` (both already resolved: no links, no ".."). */
function isInside(file, folder, paths = path) {
  const relative = paths.relative(folder, file);
  return relative !== '' && !relative.startsWith('..') && !paths.isAbsolute(relative);
}

module.exports = { matchFile, isBlocked, isInside, key, distance, BLOCKED_EXTENSIONS };
