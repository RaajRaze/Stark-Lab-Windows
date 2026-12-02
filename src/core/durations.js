'use strict';

// Finds a length of time in spoken or typed words: "10 minutes", "an hour and a half", "ninety seconds",
// "1 hour 30 minutes", "half an hour".

const UNITS = {
  second: 1, seconds: 1, sec: 1, secs: 1,
  minute: 60, minutes: 60, min: 60, mins: 60,
  hour: 3600, hours: 3600, hr: 3600, hrs: 3600,
};
const SMALL = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);
const isA = (word) => word === 'a' || word === 'an';

/** A number in digits or words, and where it ends: { value, end } or null. */
function numberAt(words, index) {
  const word = words[index];
  if (word === undefined) return null;
  if (isA(word)) return { value: 1, end: index + 1 };
  if (/^\d+(\.\d+)?$/.test(word)) {
    const value = Number(word);
    return value < 100000 ? { value, end: index + 1 } : null;
  }
  if (own(SMALL, word) !== undefined) return { value: SMALL[word], end: index + 1 };
  if (own(TENS, word) !== undefined) {
    const next = own(SMALL, words[index + 1]);
    if (next >= 1 && next <= 9) return { value: TENS[word] + next, end: index + 2 };
    return { value: TENS[word], end: index + 1 };
  }
  const parts = word.split('-');
  if (parts.length === 2 && own(TENS, parts[0]) !== undefined) {
    const units = own(SMALL, parts[1]);
    if (units >= 1 && units <= 9) return { value: TENS[parts[0]] + units, end: index + 1 };
  }
  return null;
}

/** One part, such as "10 minutes", "half an hour" or "2 and a half hours": { seconds, end } or null. */
function termAt(words, index) {
  const word = words[index];
  if (word === undefined) return null;

  for (const [name, share] of [['half', 0.5], ['quarter', 0.25]]) {
    if (word !== name) continue;
    let next = index + 1;
    if (name === 'quarter' && words[next] === 'of') next += 1;
    if (isA(words[next])) next += 1;
    const unit = own(UNITS, words[next]);
    return unit === undefined ? null : { seconds: share * unit, end: next + 1 };
  }

  const first = numberAt(words, index);
  if (!first) return null;
  let next = first.end;
  let value = first.value;
  // "2 and a half hours"
  if (words[next] === 'and' && isA(words[next + 1]) && words[next + 2] === 'half') {
    value += 0.5;
    next += 3;
  }
  const unit = own(UNITS, words[next]);
  if (unit === undefined) return null;
  let seconds = value * unit;
  next += 1;
  // "an hour and a half"
  if (words[next] === 'and' && isA(words[next + 1]) && words[next + 2] === 'half') {
    seconds += 0.5 * unit;
    next += 3;
  } else if (words[next] === 'and' && words[next + 1] === 'half') {
    seconds += 0.5 * unit;
    next += 2;
  }
  return { seconds, end: next };
}

/** The first duration in the words, as a run of parts ("1 hour 30 minutes"): { seconds, start, end } or null. */
function firstDuration(words) {
  for (let start = 0; start < words.length; start += 1) {
    const first = termAt(words, start);
    if (!first) continue;
    let total = first.seconds;
    let stop = first.end;
    for (;;) {
      const next = words[stop] === 'and' ? stop + 1 : stop;
      const more = termAt(words, next);
      if (!more) break;
      total += more.seconds;
      stop = more.end;
    }
    return { seconds: Math.round(total), start, end: stop };
  }
  return null;
}

module.exports = { firstDuration, numberAt, termAt };
