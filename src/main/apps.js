'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

/**
 * Built-in Windows apps that don't always have a Start Menu shortcut. Each is opened by a fixed
 * target (a program name or a Windows link such as ms-settings:), never by text the user said.
 * Command Prompt and PowerShell are left out on purpose.
 */
const BUILT_IN = [
  { name: 'Notepad', kind: 'program', target: 'notepad.exe' },
  { name: 'Calculator', kind: 'program', target: 'calc.exe' },
  { name: 'Paint', kind: 'program', target: 'mspaint.exe' },
  { name: 'File Explorer', kind: 'program', target: 'explorer.exe' },
  { name: 'Task Manager', kind: 'program', target: 'taskmgr.exe' },
  { name: 'Snipping Tool', kind: 'program', target: 'snippingtool.exe' },
  { name: 'Settings', kind: 'uri', target: 'ms-settings:' },
  { name: 'Microsoft Store', kind: 'uri', target: 'ms-windows-store:' },
  { name: 'Camera', kind: 'uri', target: 'microsoft.windows.camera:' },
  { name: 'Calendar', kind: 'uri', target: 'outlookcal:' },
  { name: 'Mail', kind: 'uri', target: 'outlookmail:' },
  { name: 'Clock', kind: 'uri', target: 'ms-clock:' },
  { name: 'Photos', kind: 'uri', target: 'ms-photos:' },
];

const SKIP = /uninstall|readme|release notes|documentation|help|license|\bsetup\b|website|manual/i;
const MAX_DEPTH = 4;
const MAX_ENTRIES = 5000;

function walk(directory, extension, depth, found) {
  if (depth > MAX_DEPTH || found.length >= MAX_ENTRIES) return;
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return; // Unreadable folders are skipped.
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory() && entry.name.toLowerCase().endsWith(extension)) {
      // A macOS app bundle (development only); not searched inside.
      found.push({ name: entry.name.slice(0, -extension.length), kind: 'path', target: full });
    } else if (entry.isDirectory()) {
      walk(full, extension, depth + 1, found);
    } else if (entry.name.toLowerCase().endsWith(extension)) {
      const name = entry.name.slice(0, -extension.length);
      if (!SKIP.test(name)) found.push({ name, kind: 'path', target: full });
    }
  }
}

/** Start Menu shortcuts on Windows. On a Mac (for development only), the Applications folder. */
function scan() {
  const found = [];
  if (process.platform === 'win32') {
    const roots = [
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    ];
    for (const root of roots) walk(root, '.lnk', 0, found);
    return [...found, ...BUILT_IN];
  }
  if (process.platform === 'darwin') {
    for (const root of ['/Applications', path.join(os.homedir(), 'Applications')]) walk(root, '.app', 3, found);
    return found;
  }
  return found;
}

module.exports = { scan, walk, BUILT_IN, SKIP };
