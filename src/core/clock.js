'use strict';

const { firstDuration } = require('./durations');

// Times for alarms: "7 am", "6:30 pm", "tomorrow at 9", "in 30 minutes".

const DAY_WORDS = ['today', 'tomorrow', 'tonight'];

/** "7", "7am", "6:30 pm", "630", "o'clock": { hour, minute, isAfternoon } (isAfternoon is null if not said) or null. */
function parseClock(tokens) {
  let text = tokens.join('').replace(/\./g, '');
  let isAfternoon = null;
  for (const [suffix, afternoon] of [['am', false], ['pm', true]]) {
    if (text.endsWith(suffix)) {
      text = text.slice(0, -2);
      isAfternoon = afternoon;
      break;
    }
  }
  text = text.replace("o'clock", '');
  const parts = text.split(':');
  let hourText;
  let minuteText;
  if (parts.length === 2) {
    [hourText, minuteText] = parts;
  } else if (parts.length === 1 && text.length >= 3) {
    hourText = text.slice(0, -2);
    minuteText = text.slice(-2);
  } else {
    hourText = parts[0] ?? '';
    minuteText = '0';
  }
  if (!/^\d{1,2}$/.test(hourText) || !/^\d{1,2}$/.test(minuteText)) return null;
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour > 23 || minute > 59) return null;
  if (isAfternoon !== null && !(hour >= 1 && hour <= 12)) return null;
  return { hour, minute, isAfternoon };
}

/**
 * The time words of an alarm (after "set an alarm for" and the like are removed):
 * { type: 'after', seconds } or { type: 'clock', hour, minute, isAfternoon, tomorrow }, or null.
 */
function parseAlarmTime(tokens) {
  if (tokens[0] === 'in') {
    const rest = tokens.slice(1);
    const found = firstDuration(rest);
    if (found && found.start === 0 && found.end === rest.length && found.seconds > 0) {
      return { type: 'after', seconds: found.seconds };
    }
    return null;
  }
  const days = tokens.filter((word) => DAY_WORDS.includes(word));
  const clock = parseClock(tokens.filter((word) => !DAY_WORDS.includes(word)));
  if (!clock) return null;
  return { type: 'clock', ...clock, tomorrow: days.includes('tomorrow') };
}

/** The moment meant, looking forward from `now`, or null if it has passed. */
function dateFor(time, now = new Date()) {
  if (time.type === 'after') return new Date(now.getTime() + time.seconds * 1000);

  const { hour, minute, isAfternoon, tomorrow } = time;
  let hours;
  if (isAfternoon === true) hours = [(hour % 12) + 12];
  else if (isAfternoon === false) hours = [hour % 12];
  // Not said: "12" means noon; 1 to 11 could be either half of the day.
  else hours = hour >= 1 && hour <= 11 ? [hour, hour + 12] : [hour];

  const at = (day, h) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, minute, 0, 0);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(today);
  if (tomorrow) day.setDate(day.getDate() + 1);
  const moments = (base) => hours.map((h) => at(base, h));

  if (tomorrow) {
    // With no am or pm, assume daytime: 7 to 11 is morning, 1 to 6 afternoon.
    if (isAfternoon === null && hour >= 1 && hour <= 6) return moments(day).at(-1);
    return moments(day)[0];
  }
  const soon = moments(day).filter((moment) => moment > now).sort((a, b) => a - b)[0];
  if (soon) return soon;
  // Already passed today, so the next day.
  const next = new Date(day);
  next.setDate(next.getDate() + 1);
  return moments(next).sort((a, b) => a - b)[0];
}

module.exports = { parseClock, parseAlarmTime, dateFor, DAY_WORDS };
