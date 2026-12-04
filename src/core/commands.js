'use strict';

const { Words } = require('./words');
const sites = require('./sites');
const timers = require('./timers');
const system = require('./system');
const media = require('./media');

const LEADING_FILLERS = ['hey stark', 'ok stark', 'okay stark', 'stark', 'please', 'can you', 'could you', 'would you', 'will you'];
const TRAILING_FILLERS = ['for me', 'please', 'now'];
const OPEN_VERBS = ['open up', 'open', 'launch'];
const JOINERS = ['and then', 'then', 'and'];

/**
 * Turns a sentence into a command using fixed rules. No AI is involved.
 *
 * The sentence must *begin* with a command, after optional polite words, so
 * "don't open Chrome" and "how do I open Chrome?" do nothing.
 *
 * Returns one of:
 *   { type: 'openApp', names: [...], task?: string }
 *   { type: 'openSite', address }
 *   { type: 'search', site: 'web' | 'youtube', query }
 *   { type: 'map', place, directions }
 *   { type: 'info', kind: 'time' | 'date' | 'help' | 'joke' | 'hello' | 'about' | 'thanks' | 'stop' }
 *   { type: 'openFile', name }
 *   { type: 'timer', action }   (see timers.js)
 *   { type: 'system', action }  (see system.js)
 *   { type: 'youtubePlay', query } | { type: 'netflixPlay', title } | { type: 'netflixProfile', profile, title? }
 *   { type: 'research', topic } | { type: 'researchRecall' }   (see media.js)
 *   null
 */
function parse(text) {
  const words = new Words(text).removingOpenings(LEADING_FILLERS).removingEndings(TRAILING_FILLERS);
  if (words.isEmpty) return null;

  // Before "open", so "open Netflix and play Dark" is Netflix, not an app called Netflix.
  const played = media.parse(words);
  if (played) return played;

  const rest = words.after(OPEN_VERBS);
  if (rest) return parseOpen(rest);

  return timers.parse(words) || system.parse(words) || parseMap(words) || parseSearch(words) || parseVisit(words)
    || parseInfo(words);
}

function appName(spoken) {
  return spoken.removingOpenings(['the', 'my']).removingEndings(['app', 'application', 'program']).phrase;
}

function candidates(spoken) {
  const trimmed = appName(spoken);
  return trimmed === spoken.phrase ? [spoken.phrase] : [spoken.phrase, trimmed];
}

function parseOpen(rest) {
  // "open file budget", "open the document called notes": matched only against the chosen folder.
  const file = rest.removingOpenings(['the', 'my', 'a']).after(['file', 'document', 'doc']);
  if (file) return { type: 'openFile', name: file.removingOpenings(['called', 'named', 'titled', 'the']).phrase };

  // "open youtube.com"
  const address = sites.recognise(rest.phrase);
  if (address) return { type: 'openSite', address };

  for (const joiner of JOINERS) {
    const parts = rest.split(joiner);
    if (parts) {
      return { type: 'openApp', names: candidates(rest), app: appName(parts[0]), task: parts[1].phrase };
    }
  }
  return { type: 'openApp', names: candidates(rest) };
}

function parseSearch(words) {
  let site = 'web';
  let query = words.after(['search youtube for', 'search youtube', 'youtube search for', 'find on youtube']);
  if (query) {
    site = 'youtube';
  } else {
    query = words.after(['search for', 'search', 'look up', 'find', 'google']);
  }
  if (!query) return null;

  const trailing = query.removingEndings(['on youtube', 'in youtube']);
  if (trailing.phrase !== query.phrase) {
    site = 'youtube';
    query = trailing;
  }
  query = query.removingEndings(['on google', 'on the web', 'online']);
  return query.isEmpty ? null : { type: 'search', site, query: query.phrase };
}

function parseMap(words) {
  const directions = words.after(['give me directions to', 'directions to', 'navigate to', 'how do i get to']);
  if (directions) return { type: 'map', place: directions.phrase, directions: true };

  const place = words.after(['show me a map of', 'map of', 'find on the map', 'show me', 'find']);
  if (place && (words.startsWith('show me a map of') || words.startsWith('map of'))) {
    return { type: 'map', place: place.phrase, directions: false };
  }
  // "show me Paris on the map"
  if (place && /\bon the map$/.test(words.phrase)) {
    return { type: 'map', place: place.removingEndings(['on the map']).phrase, directions: false };
  }
  return null;
}

function parseVisit(words) {
  const target = words.after(['go to', 'visit', 'load', 'take me to', 'browse to', 'watch']);
  if (!target) return null;
  const address = sites.addressFor(target.removingEndings(['website', 'site', 'dot com']).phrase);
  return address ? { type: 'openSite', address } : null;
}

function parseInfo(words) {
  const phrase = words.phrase;
  const is = (...patterns) => patterns.some((pattern) => pattern.test(phrase));

  if (is(/^(stop|cancel|be quiet|shut up|quiet|enough)$/)) return { type: 'info', kind: 'stop' };
  if (is(/^(what time is it|what is the time|what's the time|whats the time|tell me the time|the time|time|what time)( now| please)?$/, /\bcurrent time\b/)) return { type: 'info', kind: 'time' };
  if (is(/^(what's|whats|what is|tell me) (the )?(date|day)( today)?$/, /^(what day is it|what is today|what's today|whats today|today's date|todays date)( today)?$/, /^what day is it today$/)) return { type: 'info', kind: 'date' };
  if (is(/^(help|what can you do|what do you do|commands|what can i say|how do i use you)$/, /^(help me|show help)$/)) return { type: 'info', kind: 'help' };
  if (is(/^(tell me a joke|tell a joke|joke|make me laugh|say something funny)$/)) return { type: 'info', kind: 'joke' };
  if (is(/^(hi|hello|hey|hey there|hi there|good (morning|afternoon|evening)|yo)( stark)?$/)) return { type: 'info', kind: 'hello' };
  if (is(/^(who are you|what are you|what's your name|whats your name|what is your name|introduce yourself)$/)) return { type: 'info', kind: 'about' };
  if (is(/^(thanks|thank you|cheers|thanks stark|thank you stark)$/)) return { type: 'info', kind: 'thanks' };
  return null;
}

module.exports = { parse };
