'use strict';

const { firstDuration } = require('./durations');
const { parseAlarmTime } = require('./clock');

// Timers and alarms: what they are called, how they are read from a sentence, and how they are described.

const START_VERBS = new Set(['set', 'start', 'create', 'begin', 'make', 'add', 'run', 'timer', 'another', 'countdown']);
const FILLERS = new Set([
  'a', 'an', 'the', 'me', 'my', 'new', 'another', 'for', 'of', 'to', 'called', 'named',
  'labelled', 'labeled', 'please', 'on', 'up', 'that', 'is', 'it', 'now', 'at',
]);
const CANCEL_VERBS = new Set(['cancel', 'delete', 'remove', 'clear', 'kill', 'end', 'abort']);
const SILENCE_PHRASES = [
  'stop it', 'stop the alarm', 'stop the timer', 'stop alarm', 'stop timer',
  'silence', 'silence it', 'silence the alarm', 'silence the timer', 'dismiss', 'dismiss it',
  'dismiss the alarm', 'dismiss the timer', 'turn off the alarm', 'switch off the alarm',
  'turn it off', "that's enough", 'thats enough',
];
const LIST_STARTS = [
  'how long', 'how much time', 'what timers', 'what alarms', 'what timer', 'what alarm', 'list',
  'show', 'do i have', 'are there', 'any', 'is there', 'check', 'when is', 'when does',
];
const LONGEST_TIMER = 86_400;

// ---- Putting them into words ---------------------------------------------------------------

const plural = (count, name) => `${count} ${name}${count === 1 ? '' : 's'}`;

/** "10 minutes", "1 hour 5 minutes", "45 seconds". */
function duration(total) {
  const seconds = Math.max(Math.round(total), 0);
  if (seconds < 60) return plural(seconds, 'second');
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    // Seconds only matter for short waits.
    return minutes < 10 && rest > 0 ? `${plural(minutes, 'minute')} ${plural(rest, 'second')}` : plural(minutes, 'minute');
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return minutes === 0 ? plural(hours, 'hour') : `${plural(hours, 'hour')} ${plural(minutes, 'minute')}`;
}

/** "7:00 am", "6:30 pm". */
function clock(date) {
  const hour = date.getHours();
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return `${shown}:${String(date.getMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "today", "tomorrow", or the weekday. */
function day(date, now) {
  if (sameDay(date, now)) return 'today';
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (sameDay(date, tomorrow)) return 'tomorrow';
  return date.toLocaleDateString('en-GB', { weekday: 'long' });
}

/** "Pasta timer" or "Timer". */
function titled(label, noun) {
  if (!label) return noun[0].toUpperCase() + noun.slice(1);
  return `${label[0].toUpperCase()}${label.slice(1)} ${noun}`;
}

/** A short description for a list. */
function describe(timer, now) {
  const fire = new Date(timer.fireDate);
  if (timer.kind === 'timer') {
    const left = Math.ceil((fire - now) / 1000);
    return `${titled(timer.label, 'timer')}, ${duration(Math.max(left, 0))} left`;
  }
  return `${titled(timer.label, 'alarm')} for ${clock(fire)} ${day(fire, now)}`;
}

// ---- Reading them from a sentence ----------------------------------------------------------

/** What is left over once the duration is taken out: "for pasta" gives "pasta". */
function labelFrom(tokens) {
  const rest = [...tokens];
  while (rest.length && FILLERS.has(rest[0])) rest.shift();
  while (rest.length && FILLERS.has(rest.at(-1))) rest.pop();
  const label = rest.join(' ');
  return !label || label.length > 40 ? null : label;
}

function startTimer(tokens) {
  const words = [...tokens];
  const at = words.findIndex((word) => word === 'timer' || word === 'countdown');
  if (at >= 0) words.splice(at, 1);
  // Drop the opening verb and its small words ("a" can begin a duration, so keep it when a unit follows).
  while (words.length && (START_VERBS.has(words[0]) || ['me', 'a', 'an', 'the', 'new'].includes(words[0]))) {
    if (['a', 'an'].includes(words[0]) && words.length > 1 && firstDuration(words.slice(0, 2))) break;
    words.shift();
  }
  const found = firstDuration(words);
  if (found) {
    const around = [...words.slice(0, found.start), ...words.slice(found.end)];
    return { type: 'start', seconds: found.seconds, label: labelFrom(around) };
  }
  // "set a timer for 10": a bare number means minutes.
  const index = words.findIndex((word) => /^\d+(\.\d+)?$/.test(word));
  if (index >= 0 && Number(words[index]) > 0) {
    const rest = words.filter((_, i) => i !== index);
    return { type: 'start', seconds: Math.round(Number(words[index]) * 60), label: labelFrom(rest) };
  }
  return { type: 'needsDuration' };
}

function alarm(tokens) {
  let words = [...tokens];
  let label = null;
  const named = words.findLastIndex((word) => ['called', 'named', 'labelled', 'labeled'].includes(word));
  if (named >= 0 && named + 1 < words.length) {
    label = labelFrom(words.slice(named + 1));
    words = words.slice(0, named);
  }
  const drop = new Set(['set', 'create', 'make', 'add', 'start', 'wake', 'me', 'up', 'an', 'a', 'the', 'alarm', 'alarms',
    'for', 'at', 'to', 'please', 'my', 'new', 'another', 'on']);
  const timeWords = words.filter((word) => !drop.has(word));
  if (!timeWords.length) return { type: 'needsAlarmTime' };
  const time = parseAlarmTime(timeWords);
  return time ? { type: 'alarm', time, label } : { type: 'needsAlarmTime' };
}

function manage(words) {
  const tokens = words.lower;
  const names = new Set(['timer', 'timers', 'alarm', 'alarms', 'countdown']);
  if (!tokens.some((word) => names.has(word))) {
    return words.isAny(['how much time is left', 'how long is left', 'time left', 'how long left', 'how much time left', 'how long is left on it'])
      ? { type: 'list' } : null;
  }
  if (CANCEL_VERBS.has(tokens[0])) {
    const isAlarm = tokens.some((word) => word === 'alarm' || word === 'alarms');
    const isTimer = tokens.some((word) => word === 'timer' || word === 'timers');
    const kind = isAlarm ? 'alarm' : (isTimer ? 'timer' : null);
    const plural = tokens.includes('timers') || tokens.includes('alarms');
    const skip = new Set([...CANCEL_VERBS, 'the', 'my', 'a', 'an', 'all', 'every', 'of', 'timer', 'timers', 'alarm', 'alarms',
      'countdown', 'please', 'for', 'that', 'this', 'it']);
    const label = tokens.filter((word) => !skip.has(word)).join(' ');
    const all = tokens.includes('all') || tokens.includes('every') || (plural && !label);
    return { type: 'cancel', kind, label: label || null, all };
  }
  if (LIST_STARTS.some((start) => words.phrase.startsWith(start))) return { type: 'list' };
  return null;
}

/** The timer or alarm command in a sentence, as { type: 'timer', action }, or null. */
function parse(words) {
  if (words.isAny(SILENCE_PHRASES)) return { type: 'timer', action: { type: 'silence' } };
  const managed = manage(words);
  if (managed) return { type: 'timer', action: managed };

  const tokens = words.lower;
  const first = tokens[0];
  if (!first || tokens.includes('reminder') || tokens.includes('remind')) return null;
  if (tokens.some((word) => word === 'alarm' || word === 'alarms') || words.phrase.startsWith('wake me')) {
    if (!['set', 'create', 'make', 'add', 'wake', 'alarm', 'another', 'start'].includes(first)) return null;
    return { type: 'timer', action: alarm(tokens) };
  }
  if (!START_VERBS.has(first) || !(tokens.includes('timer') || tokens.includes('countdown'))) return null;
  return { type: 'timer', action: startTimer(tokens) };
}

module.exports = { parse, duration, clock, day, titled, describe, labelFrom, LONGEST_TIMER };
