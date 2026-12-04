'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const speech = require('../core/speech');

/** The longest recording accepted: 30 seconds of 16 kHz, 16-bit mono sound, plus its header. */
const LARGEST_RECORDING = 44 + 30 * 16000 * 2;

/**
 * Speech recognition that stays on the PC, using OpenAI's Whisper model run by whisper.cpp. Both come
 * with the app (they are checked against fixed checksums when the app is built). The page records the
 * microphone; here the recording is written to a temporary file, Whisper reads it, and the file is
 * deleted. Nothing is sent anywhere, and no shell is involved.
 */
class VoiceInput {
  constructor({ folder = VoiceInput.folder(), platform = process.platform, log = () => {} } = {}) {
    this.log = log;
    this.folder = folder;
    this.platform = platform;
    this.child = null;
    this.manifest = null;
    try {
      this.manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
    } catch {
      // Not there: on another system, or the files weren't fetched.
    }
  }

  /** Where the Whisper files are: inside the installed app, or fetched for development. */
  static folder() {
    const packaged = process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'whisper'));
    return packaged ? path.join(process.resourcesPath, 'whisper') : path.join(__dirname, '..', '..', 'vendor', 'whisper');
  }

  get available() {
    return this.platform === 'win32' && Boolean(this.manifest) && fs.existsSync(this.cli) && fs.existsSync(this.model);
  }

  /** Why voice can't be used, in plain words, or null if it can. */
  get problem() {
    if (this.platform !== 'win32') return 'Voice input needs Windows. You can type instead.';
    if (!this.available) return 'The speech files are missing. Reinstall STARK LAB to fix voice input.';
    return null;
  }

  get cli() { return path.join(this.folder, this.manifest?.cli ?? 'whisper-cli.exe'); }
  get model() { return path.join(this.folder, this.manifest?.model ?? 'model.bin'); }

  /** Reads a recording made by the page and resolves with the words, or '' if none were heard. */
  async transcribe(recording) {
    if (this.problem) throw new Error(this.problem);
    const bytes = Buffer.from(recording);
    if (bytes.length < 44 || bytes.length > LARGEST_RECORDING
      || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') {
      throw new Error('That recording couldn’t be read.');
    }
    this.cancel();
    const file = path.join(os.tmpdir(), `stark-${crypto.randomUUID()}.wav`);
    fs.writeFileSync(file, bytes);
    const started = Date.now();
    try {
      const text = speech.transcript(await this.#run(file));
      this.log('voice', `${((bytes.length - 44) / 32000).toFixed(1)} s of sound read in ${((Date.now() - started) / 1000).toFixed(1)} s, ${text ? text.split(' ').length : 0} words`);
      return text;
    } catch (error) {
      this.log('voice', `failed: ${error.message}`);
      throw error;
    } finally {
      fs.rm(file, { force: true }, () => {});
    }
  }

  #run(file) {
    const threads = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2)));
    return new Promise((resolve, reject) => {
      const child = spawn(this.cli, speech.whisperArguments({ model: this.model, file, threads }), {
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], cwd: this.folder,
      });
      this.child = child;
      let out = '';
      let err = '';
      const limit = setTimeout(() => child.kill(), 60_000);
      child.stdout.setEncoding('utf8').on('data', (chunk) => { out += chunk; });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { if (err.length < 4000) err += chunk; });
      child.on('error', (error) => {
        clearTimeout(limit);
        if (this.child === child) this.child = null;
        reject(new Error(speech.friendlyError(error.message)));
      });
      child.on('close', (code, signal) => {
        clearTimeout(limit);
        const cancelled = this.child !== child;
        if (this.child === child) this.child = null;
        if (cancelled || signal) return resolve('');
        if (code !== 0) return reject(new Error(speech.friendlyError(err, code)));
        return resolve(out);
      });
    });
  }

  cancel() {
    const child = this.child;
    this.child = null;
    if (child) child.kill();
  }
}

module.exports = { VoiceInput, LARGEST_RECORDING };
