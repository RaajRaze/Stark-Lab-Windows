'use strict';

const fs = require('node:fs');

const LARGEST = 256 * 1024;

/**
 * A small diary of what STARK did, kept on this PC so a tester can say where something stopped.
 * It records steps, counts and seconds only: never what was said or typed, topics, titles or addresses.
 */
class Diary {
  constructor(file) { this.file = file; }

  write(area, message) {
    const line = `${new Date().toISOString()}  ${area.padEnd(8)}  ${String(message).replace(/\s+/g, ' ').slice(0, 300)}\n`;
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > LARGEST) {
        const kept = fs.readFileSync(this.file, 'utf8').slice(-LARGEST / 2);
        fs.writeFileSync(this.file, kept.slice(kept.indexOf('\n') + 1));
      }
      fs.appendFileSync(this.file, line);
    } catch { /* A diary that can't be written mustn't stop anything. */ }
  }
}

module.exports = { Diary };
