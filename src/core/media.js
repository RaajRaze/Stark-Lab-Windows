'use strict';

const { Words } = require('./words');

/**
 * Netflix, YouTube and research commands. As with every command the sentence must begin with one,
 * so "how do I research a topic" and "don't play Dune on YouTube" do nothing.
 */

const BROWSERS = ['edge', 'microsoft edge', 'chrome', 'google chrome', 'firefox', 'brave', 'opera', 'the browser', 'my browser'];
const VAGUE = ['something', 'anything', 'it', 'a show', 'a movie', 'a film', 'some show', 'a video', 'some videos', 'videos'];

/** "… in Chrome": the default browser is always used, so the name is just dropped. */
function withoutBrowser(words) {
  for (const name of BROWSERS) {
    const rest = words.before([`in ${name}`, `on ${name}`, `using ${name}`]);
    if (rest) return rest;
  }
  return words;
}

function title(words) {
  const name = words.removingEndings(['on netflix', 'in netflix', 'on youtube', 'in youtube'])
    .removingOpenings(['the show', 'the series', 'the movie', 'the film', 'me']);
  return name.isEmpty || name.isAny(VAGUE) ? null : name;
}

function youtubePlay(words) {
  let wanted = words.after([
    'open youtube and play', 'open youtube and watch', 'go to youtube and play', 'go to youtube and watch',
    'open youtube then play', 'open youtube and then play',
  ]);
  if (!wanted) wanted = words.before(['on youtube', 'in youtube', 'from youtube'])?.after(['play', 'watch']) ?? null;
  if (!wanted) return null;
  const query = wanted.removingOpenings(['me', 'the video', 'a video of', 'a video about', 'videos of', 'videos about']);
  if (query.isEmpty || query.isAny(VAGUE)) return { type: 'openSite', address: 'youtube.com' };
  return { type: 'youtubePlay', query: query.phrase };
}

function netflixPlay(words) {
  let wanted = words.after([
    'open netflix and play', 'open netflix and watch', 'go to netflix and play', 'go to netflix and watch',
    'open netflix then play', 'open netflix and then play',
  ]);
  if (!wanted) wanted = words.before(['on netflix', 'in netflix'])?.after(['play', 'watch', 'resume']) ?? null;
  const name = wanted && title(wanted);
  return name ? { type: 'netflixPlay', title: name.phrase } : null;
}

function netflixProfile(words) {
  const rest = words.after([
    'go to netflix profile', 'open netflix profile', 'netflix profile', 'switch to netflix profile',
    'go to netflix as', 'open netflix as', 'watch netflix as', 'go to netflix for', 'open netflix for', 'watch netflix for',
  ]);
  if (!rest) return null;
  // "… profile Alex and play Dark": the rest says what to play, not who.
  let who = rest;
  let wanted = null;
  for (const joiner of ['and then play', 'and then watch', 'then play', 'then watch', 'and play', 'and watch', 'and resume', 'and then resume']) {
    const parts = rest.split(joiner);
    if (parts && parts[0].count < who.count) [who, wanted] = parts;
  }
  const profile = who.removingEndings(['profile']).phrase;
  if (!profile) return null;
  const show = wanted && title(wanted);
  return show ? { type: 'netflixProfile', profile, title: show.phrase } : { type: 'netflixProfile', profile };
}

const RESEARCH = [
  'research', 'research on', 'research about', 'research into', 'do research on', 'do research about',
  'do some research on', 'do some research about', 'do a research on', 'do a bit of research on',
];
/** "Research shows that …" is a statement, not a request. */
const STATEMENTS = new Set(['shows', 'says', 'suggests', 'indicates', 'found', 'finds', 'has', 'have', 'is', 'was', 'are']);

function research(words) {
  const asked = words.removingOpenings(['open the browser and', 'open my browser and', 'open edge and', 'open chrome and',
    'open firefox and', 'open safari and', 'go online and', 'use the browser to', 'search online and']);
  if (asked.isAny([...RESEARCH, 'do some research', 'do research'])) return { type: 'research', topic: '' };
  const topic = asked.after(RESEARCH);
  if (!topic || STATEMENTS.has(topic.lower[0])) return null;
  return { type: 'research', topic: topic.phrase };
}

const RECALL = [
  'tell me what you found', 'tell me what you found out', 'what did you find', 'what did you find out',
  'what have you found', 'what you found', 'read it out', 'read it to me', 'read it out to me', 'read me the research',
  'read the research', 'read out the research', 'read me the summary', 'read the summary', 'read out the summary',
  'read me what you found', 'read out what you found', 'tell me the findings', 'what are the findings',
  'what did the research say',
];

function recall(words) {
  return words.removingOpenings(['so', 'ok', 'okay', 'now', 'and']).isAny(RECALL) ? { type: 'researchRecall' } : null;
}

/** `words` has had polite openings and endings taken off already. */
function parse(words) {
  const plain = withoutBrowser(words);
  return recall(plain) || research(plain) || youtubePlay(plain) || netflixProfile(plain) || netflixPlay(plain);
}

module.exports = { parse };
