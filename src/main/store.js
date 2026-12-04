'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * A small JSON file in the app's own data folder for settings, timers and routines.
 * Written to a temporary file first and then renamed, so a crash never leaves it half written.
 */
class Store {
  constructor(file, defaults) {
    this.file = file;
    this.defaults = defaults;
    this.data = { ...defaults };
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved && typeof saved === 'object') this.data = { ...defaults, ...saved };
    } catch {
      // No file yet, or unreadable: start from the defaults.
    }
  }

  get(key) { return this.data[key]; }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2));
    fs.renameSync(temporary, this.file);
  }
}

const DEFAULTS = {
  speakReplies: true,
  voiceRate: 1,
  voicePitch: 1,
  voiceName: '',
  followUp: true,
  use3D: true,
  filesFolder: null,
  filesEnabled: true,
  routines: [],
  timers: [],
  clapEnabled: false,
  clapSensitivity: 'medium',
  chatGPTModel: '',
};

module.exports = { Store, DEFAULTS };
