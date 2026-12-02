'use strict';

const { spawn } = require('node:child_process');

/**
 * Speech recognition that stays on the PC, using the recogniser built into Windows (System.Speech).
 * The script below is fixed text; nothing the user says is ever put into it. It is passed to
 * PowerShell encoded, so no script file or execution-policy change is needed.
 */
/** The fixed recognition script. `wait` is how long to wait for speech to begin (a constant, never user input). */
const script = (wait) => `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
try {
  $engine.SetInputToDefaultAudioDevice()
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $engine.EndSilenceTimeout = [TimeSpan]::FromSeconds(1.0)
  $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromSeconds(1.2)
  $result = $engine.Recognize([TimeSpan]::FromSeconds(${wait}))
  if ($result -ne $null) { [Console]::Out.Write($result.Text) }
} finally {
  $engine.Dispose()
}
`;

/** Pressing Talk waits up to 8 seconds for speech; a follow-up after a reply waits 6. */
const SCRIPT = script(8);
const FOLLOW_UP_SCRIPT = script(6);

class VoiceInput {
  constructor() {
    this.child = null;
  }

  get available() {
    return process.platform === 'win32';
  }

  /** Listens once and resolves with the words heard (empty if nothing was said). Rejects with a readable message. */
  listen({ followUp = false } = {}) {
    if (!this.available) {
      return Promise.reject(new Error('Voice input needs Windows. You can type instead.'));
    }
    this.cancel();
    return new Promise((resolve, reject) => {
      const encoded = Buffer.from(followUp ? FOLLOW_UP_SCRIPT : SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      this.child = child;
      let out = '';
      let err = '';
      child.stdout.setEncoding('utf8').on('data', (chunk) => { out += chunk; });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { err += chunk; });
      child.on('error', (error) => {
        if (this.child === child) this.child = null;
        reject(new Error(`Couldn’t start Windows speech recognition: ${error.message}`));
      });
      child.on('close', (code, signal) => {
        const cancelled = this.child !== child;
        if (this.child === child) this.child = null;
        if (cancelled || signal) return resolve('');
        if (code !== 0) return reject(new Error(friendly(err)));
        return resolve(out.trim());
      });
    });
  }

  cancel() {
    const child = this.child;
    this.child = null;
    if (child) child.kill();
  }
}

function friendly(stderr) {
  const text = String(stderr);
  if (/audio|microphone|device/i.test(text)) {
    return 'I couldn’t use the microphone. In Windows Settings, open Privacy & security, then Microphone, and allow desktop apps to use it.';
  }
  if (/recogni[sz]er|culture|language/i.test(text)) {
    return 'Windows speech recognition isn’t installed for your language. Add it in Settings, under Time & language, then Speech.';
  }
  return 'Windows speech recognition failed. You can type instead.';
}

module.exports = { VoiceInput, SCRIPT, FOLLOW_UP_SCRIPT, friendly };
