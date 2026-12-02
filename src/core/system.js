'use strict';

const { numberAt } = require('./durations');

// Things STARK can do to the PC itself. Each is reversible and none touches the user's files.
// Shutting down, restarting, signing out and putting the whole PC to sleep are left out on purpose:
// they would stop timers and could lose unsaved work.

const LOWEST_BRIGHTNESS = 5;
const STEP = 10;

const PHRASES = {
  dark: ['dark mode', 'turn on dark mode', 'turn dark mode on', 'enable dark mode', 'switch to dark mode', 'switch on dark mode',
    'go to dark mode', 'set dark mode', 'use dark mode', 'dark mode on', 'go dark', 'set it to dark mode'],
  light: ['light mode', 'turn off dark mode', 'turn dark mode off', 'disable dark mode', 'switch to light mode', 'switch off dark mode',
    'go to light mode', 'use light mode', 'dark mode off', 'turn on light mode', 'enable light mode', 'go light', 'set light mode'],
  toggle: ['toggle dark mode', 'switch dark mode', 'flip dark mode'],
  brighter: ['brightness up', 'turn the brightness up', 'turn brightness up', 'turn up the brightness', 'increase the brightness',
    'increase brightness', 'raise the brightness', 'brighter', 'make it brighter', 'make the screen brighter', 'brighten the screen'],
  dimmer: ['brightness down', 'turn the brightness down', 'turn brightness down', 'turn down the brightness', 'decrease the brightness',
    'decrease brightness', 'lower the brightness', 'dimmer', 'make it dimmer', 'make the screen dimmer', 'dim the screen', 'dim the display'],
  askBrightness: ["what's the brightness", 'what is the brightness', "what's my brightness", 'how bright is the screen', 'brightness level'],
  dndOn: ['turn on do not disturb', 'turn do not disturb on', 'enable do not disturb', 'do not disturb on', 'switch on do not disturb',
    'turn on dnd', 'enable dnd', 'dnd on', 'start do not disturb'],
  dndOff: ['turn off do not disturb', 'turn do not disturb off', 'disable do not disturb', 'do not disturb off', 'switch off do not disturb',
    'turn off dnd', 'disable dnd', 'dnd off', 'stop do not disturb', 'end do not disturb'],
  lock: ['lock the screen', 'lock screen', 'lock my pc', 'lock the pc', 'lock my computer', 'lock the computer', 'lock my screen', 'lock it', 'lock'],
  sleepDisplay: ['turn off the screen', 'turn off the display', 'turn the screen off', 'turn the display off', 'put the display to sleep',
    'put the screen to sleep', 'sleep the display', 'sleep the screen', 'screen off', 'display off'],
  screenshot: ['take a screenshot', 'take a screen shot', 'take screenshot', 'screenshot', 'capture the screen', 'capture my screen'],
  battery: ['battery', 'battery level', 'battery status', "what's the battery", 'what is the battery', "what's my battery", 'what is my battery',
    "what's my battery level", 'how much battery do i have', 'how much battery is left', "how's my battery", 'check the battery', 'check my battery'],
  louder: ['volume up', 'turn the volume up', 'turn volume up', 'turn up the volume', 'increase the volume', 'increase volume', 'raise the volume', 'louder'],
  quieter: ['volume down', 'turn the volume down', 'turn volume down', 'turn down the volume', 'decrease the volume', 'decrease volume', 'lower the volume', 'quieter'],
  mute: ['mute', 'mute the volume', 'mute the sound', 'mute my pc'],
  unmute: ['unmute', 'unmute the volume', 'unmute the sound', 'unmute my pc'],
};

/** "set the brightness to 50 percent", "brightness 80", "set brightness to maximum": a percentage or null. */
function brightnessLevel(words) {
  const rest = words.after(['set the screen brightness to', 'set the brightness to', 'set brightness to', 'set the brightness at',
    'make the brightness', 'brightness to', 'brightness at', 'brightness']);
  if (!rest) return null;
  const tokens = rest.lower.filter((word) => !['percent', 'to', 'at', 'the'].includes(word)).map((word) => word.replace('%', ''));
  if (tokens.length > 2) return null;
  const said = tokens.join(' ');
  if (['maximum', 'max', 'full', 'highest', 'brightest', 'full brightness'].includes(said)) return 100;
  if (['minimum', 'min', 'lowest', 'dimmest'].includes(said)) return LOWEST_BRIGHTNESS;
  if (['half', 'halfway'].includes(said)) return 50;
  const number = numberAt(tokens, 0);
  if (!number || number.end !== tokens.length || number.value < 0 || number.value > 100 || !Number.isInteger(number.value)) return null;
  return number.value;
}

function volumeLevel(words) {
  const rest = words.removingEndings(['percent']).after(['set volume to', 'set the volume to', 'volume to', 'turn the volume to', 'change the volume to']);
  if (!rest || rest.count !== 1) return null;
  const value = Number(rest.phrase.replace('%', ''));
  return Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
}

/** The system command in a sentence, as { type: 'system', action }, or null. */
function parse(words) {
  const is = (list) => words.isAny(PHRASES[list]);
  const action = (value) => ({ type: 'system', action: value });
  if (is('dark')) return action({ kind: 'appearance', change: 'dark' });
  if (is('light')) return action({ kind: 'appearance', change: 'light' });
  if (is('toggle')) return action({ kind: 'appearance', change: 'toggle' });
  if (is('brighter')) return action({ kind: 'brightness', change: 'up' });
  if (is('dimmer')) return action({ kind: 'brightness', change: 'down' });
  if (is('askBrightness')) return action({ kind: 'brightness', change: 'query' });
  const level = brightnessLevel(words);
  if (level !== null) return action({ kind: 'brightness', change: 'set', level });
  if (is('dndOn')) return action({ kind: 'focus', on: true });
  if (is('dndOff')) return action({ kind: 'focus', on: false });
  if (is('lock')) return action({ kind: 'lock' });
  if (is('sleepDisplay')) return action({ kind: 'sleepDisplay' });
  if (is('screenshot')) return action({ kind: 'screenshot' });
  if (is('battery')) return action({ kind: 'battery' });
  if (is('louder')) return action({ kind: 'volume', change: 'up' });
  if (is('quieter')) return action({ kind: 'volume', change: 'down' });
  if (is('mute')) return action({ kind: 'volume', change: 'mute' });
  if (is('unmute')) return action({ kind: 'volume', change: 'unmute' });
  const volume = volumeLevel(words);
  if (volume !== null) return action({ kind: 'volume', change: 'set', level: volume });
  return null;
}

/** "Battery is at 82 percent and charging." from { percent, state, minutes }. */
function describeBattery({ percent, state, minutes }, duration) {
  const head = `Battery is at ${percent} percent`;
  const time = minutes > 0 ? duration(minutes * 60) : null;
  switch (state) {
    case 'discharging': return time ? `${head}, with about ${time} left.` : `${head} and not charging.`;
    case 'charging': return time ? `${head} and charging, about ${time} until full.` : `${head} and charging.`;
    case 'charged': return `${head} and fully charged.`;
    default: return `${head}, plugged in and not charging.`;
  }
}

/**
 * Windows reports the battery through WMI (Win32_Battery) as JSON. Returns { percent, state, minutes }
 * or null when there is no battery (a desktop PC) or the text isn't understood.
 * BatteryStatus: 1 discharging, 2 on mains, 3 fully charged, 6-9 charging. EstimatedRunTime 71582788 means "unknown".
 */
function parseWindowsBattery(text) {
  let data;
  try { data = JSON.parse(String(text).trim() || 'null'); } catch { return null; }
  if (Array.isArray(data)) [data] = data;
  if (!data || typeof data !== 'object') return null;
  const percent = Number(data.EstimatedChargeRemaining);
  if (!Number.isFinite(percent)) return null;
  const code = Number(data.BatteryStatus);
  let state = 'pluggedIn';
  if (code === 1) state = 'discharging';
  else if (code === 3) state = 'charged';
  else if ([6, 7, 8, 9].includes(code)) state = 'charging';
  const runTime = Number(data.EstimatedRunTime);
  const minutes = state === 'discharging' && Number.isFinite(runTime) && runTime > 0 && runTime < 71582788 ? runTime : 0;
  return { percent: Math.max(0, Math.min(100, Math.round(percent))), state, minutes };
}

module.exports = { parse, describeBattery, parseWindowsBattery, LOWEST_BRIGHTNESS, STEP, PHRASES };
