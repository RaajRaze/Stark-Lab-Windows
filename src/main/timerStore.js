'use strict';

const crypto = require('node:crypto');

/**
 * Keeps timers and alarms, waits for each, and remembers them if the app is closed.
 * Long waits are split, because a single timeout can't be longer than about 24 days, and
 * everything is checked again when the PC wakes from sleep, so a timer due during sleep goes off on waking.
 */
class TimerStore {
  constructor(store, { onFire = () => {}, onSilence = () => {}, now = () => Date.now() } = {}) {
    this.store = store;
    this.onFire = onFire;
    this.onSilence = onSilence;
    this.now = now;
    this.waits = new Map();
    this.ringing = [];
  }

  /** The timers that haven't gone off yet, soonest first. */
  list() {
    return [...(this.store.get('timers') ?? [])].sort((a, b) => new Date(a.fireDate) - new Date(b.fireDate));
  }

  start() {
    for (const timer of this.list()) this.schedule(timer);
  }

  add(kind, label, fireDate) {
    const timer = { id: crypto.randomUUID(), kind, label: label ?? null, fireDate: new Date(fireDate).toISOString(), createdAt: new Date(this.now()).toISOString() };
    this.store.set('timers', [...this.list(), timer]);
    this.schedule(timer);
    return timer;
  }

  cancel(ids) {
    for (const id of ids) { clearTimeout(this.waits.get(id)); this.waits.delete(id); }
    this.store.set('timers', this.list().filter((timer) => !ids.includes(timer.id)));
  }

  /** Stops whatever is ringing. True if something was. */
  silence() {
    const was = this.ringing.length > 0;
    this.ringing = [];
    this.onSilence();
    return was;
  }

  /** After the PC wakes: anything now due goes off. */
  recheck() {
    for (const timer of this.list()) this.schedule(timer);
  }

  schedule(timer) {
    clearTimeout(this.waits.get(timer.id));
    const wait = new Date(timer.fireDate).getTime() - this.now();
    const chunk = Math.max(0, Math.min(wait, 2 ** 31 - 1));
    this.waits.set(timer.id, setTimeout(() => {
      if (new Date(timer.fireDate).getTime() - this.now() > 50) this.schedule(timer);
      else this.fire(timer.id);
    }, chunk));
  }

  fire(id) {
    this.waits.delete(id);
    const timer = this.list().find((item) => item.id === id);
    if (!timer) return;
    this.store.set('timers', this.list().filter((item) => item.id !== id));
    this.ringing.push(timer);
    // Stop counting it as ringing after a while, in case nobody is there.
    const quiet = setTimeout(() => { this.ringing = this.ringing.filter((item) => item.id !== id); }, 90_000);
    quiet.unref?.(); // Housekeeping only: it must never keep the app running by itself.
    this.onFire(timer, this.now() - new Date(timer.fireDate).getTime());
  }
}

module.exports = { TimerStore };
