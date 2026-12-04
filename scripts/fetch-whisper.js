'use strict';

// Fetches whisper.cpp and the speech model into vendor/whisper, checking each against the checksum
// in whisper-files.json. Used when building the Windows app (GitHub runs it); the app itself never
// downloads anything. Run with: node scripts/fetch-whisper.js
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'vendor', 'whisper');
const files = JSON.parse(fs.readFileSync(path.join(__dirname, 'whisper-files.json'), 'utf8'));

async function download(entry, target) {
  if (fs.existsSync(target) && sha256(target) === entry.sha256) return;
  const response = await fetch(entry.url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${entry.url}`);
  fs.writeFileSync(target, Buffer.from(await response.arrayBuffer()));
  const sum = sha256(target);
  if (sum !== entry.sha256) {
    fs.rmSync(target, { force: true });
    throw new Error(`Checksum mismatch for ${entry.url}: got ${sum}`);
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Every file under a folder. */
function walk(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-'));
  const zip = path.join(temp, 'whisper.zip');
  await download(files.program, zip);
  // tar.exe (bsdtar) on Windows 10 and later, and on macOS, reads ZIP files.
  // Windows' own tar, not Git's (which can't read ZIP files and comes first on some machines).
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-xf', zip, '-C', temp]);
  const cli = walk(temp).find((file) => path.basename(file).toLowerCase() === 'whisper-cli.exe');
  if (!cli) throw new Error('whisper-cli.exe was not in the download.');
  // The program and the libraries beside it.
  for (const file of fs.readdirSync(path.dirname(cli))) {
    if (/\.(exe|dll)$/i.test(file) && (file.toLowerCase() === 'whisper-cli.exe' || /\.dll$/i.test(file))) {
      fs.copyFileSync(path.join(path.dirname(cli), file), path.join(OUT, file));
    }
  }
  // The Visual C++ runtime, which a fresh Windows PC may not have. Microsoft allows apps to carry it.
  if (process.platform === 'win32') {
    const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    for (const name of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'vcomp140.dll']) {
      const from = path.join(system, name);
      if (fs.existsSync(from) && !fs.existsSync(path.join(OUT, name))) fs.copyFileSync(from, path.join(OUT, name));
    }
  }
  await download(files.model, path.join(OUT, files.model.name));
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ cli: 'whisper-cli.exe', model: files.model.name }, null, 2));
  fs.rmSync(temp, { recursive: true, force: true });
  console.log(`Whisper files ready in ${OUT}:`, fs.readdirSync(OUT).join(', '));
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exit(1); });

module.exports = { download, sha256, files };
