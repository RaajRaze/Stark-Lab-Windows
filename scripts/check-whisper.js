'use strict';

// Runs the bundled whisper-cli on the test recordings and checks the words, timing each. GitHub runs
// this on Windows after fetching the files, so speech is tried on a real Windows machine before
// anyone installs the app. With --compare it also times the larger model in whisper-files.json.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const speech = require('../src/core/speech');
const { download, files } = require('./fetch-whisper');

const FOLDER = path.join(__dirname, '..', 'vendor', 'whisper');
const FIXTURES = path.join(__dirname, '..', 'test', 'fixtures');
const EXPECTED = {
  'open-notepad.wav': ['open', 'notepad'],
  'set-a-timer.wav': ['timer', 'ten'],
  'play-on-youtube.wav': ['youtube'],
};

function run(model) {
  const manifest = JSON.parse(fs.readFileSync(path.join(FOLDER, 'manifest.json'), 'utf8'));
  const cli = path.join(FOLDER, manifest.cli);
  const threads = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2)));
  let failures = 0;
  for (const [name, words] of Object.entries(EXPECTED)) {
    const started = Date.now();
    const output = execFileSync(cli, speech.whisperArguments({ model, file: path.join(FIXTURES, name), threads }), {
      cwd: FOLDER, encoding: 'utf8', windowsHide: true,
    });
    const heard = speech.transcript(output);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const ok = words.every((word) => heard.toLowerCase().includes(word) || (word === 'ten' && heard.includes('10')));
    if (!ok) failures += 1;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${path.basename(model)} ${name}: "${heard}" in ${seconds} s (${threads} threads)`);
  }
  return failures;
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(FOLDER, 'manifest.json'), 'utf8'));
  let failures = run(path.join(FOLDER, manifest.model));
  if (process.argv.includes('--compare')) {
    const other = path.join(os.tmpdir(), files.compare.name);
    await download(files.compare, other);
    run(other); // For timing only; it doesn't decide the result.
  }
  if (failures) { console.error(`${failures} recording(s) weren't understood.`); process.exit(1); }
}

main().catch((error) => { console.error(error.message); process.exit(1); });
