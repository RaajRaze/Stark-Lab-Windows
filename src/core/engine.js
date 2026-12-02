'use strict';

const commands = require('./commands');
const sites = require('./sites');
const matcher = require('./matcher');
const math = require('./math');

const JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'I told my computer I needed a break, and now it will not stop sending me Kit Kat ads.',
  'Why was the computer cold? It left its Windows open.',
  'There are ten kinds of people: those who understand binary and those who do not.',
  'A SQL query walks into a bar, goes up to two tables and asks: can I join you?',
];

const HELP =
  'I can open apps, like “open Notepad”, and websites, like “go to youtube.com” or “open Netflix”. '
  + 'I can search the web or YouTube, find places on a map, tell the time and date, do sums, and tell jokes. '
  + 'I can’t answer general questions in this version.';

const CHOICES_SHOWN = 5;

function formatList(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The assistant's brain. Everything that touches the computer is passed in, so tests can fake it:
 *   apps()            -> [{ name, ... }] the installed apps
 *   openApp(app)      -> Promise, opens one of those apps
 *   openUrl(url)      -> Promise, opens an https link in the default browser
 *   now()             -> Date
 *   random()          -> number in [0, 1)
 *
 * Only the newest message the user wrote is ever read as a command.
 */
function createEngine({ apps, openApp, openUrl, now = () => new Date(), random = Math.random }) {
  async function reply(text) {
    const command = commands.parse(text);
    if (command) return run(command);

    const sum = math.solve(text);
    if (sum) return say(`${sum.expression.replace(/\*/g, '×').replace(/\//g, '÷')} is ${math.format(sum.value)}.`);

    return say('I can’t answer that in this version. I can open apps and websites, search, do sums and tell the time. Say “help” to hear more.');
  }

  function say(text, extra = {}) { return { text, ...extra }; }

  async function run(command) {
    switch (command.type) {
      case 'openApp': return openNamedApp(command);
      case 'openSite': return openSite(command.address);
      case 'search': return search(command);
      case 'map': return map(command);
      case 'info': return info(command.kind);
      default: return say('I don’t know how to do that.');
    }
  }

  async function openNamedApp(command) {
    const installed = await apps();
    const names = command.names;
    for (const name of names) {
      const found = matcher.match(installed, name);
      if (found.kind === 'found') {
        if (command.task) {
          return say(`I found ${found.app.name} but I don’t know how to “${command.task}” in it yet, so I haven’t done anything. Say “open ${found.app.name}” to just open it.`);
        }
        await openApp(found.app);
        return say(`Opened ${found.app.name}.`, { opened: found.app.name });
      }
      if (found.kind === 'ambiguous') {
        const listed = formatList(found.choices.slice(0, CHOICES_SHOWN).map((app) => app.name));
        const more = found.choices.length > CHOICES_SHOWN ? ' There are others too.' : '';
        return say(`More than one app matches: ${listed}.${more} Say “open” and the full name.`);
      }
    }

    // A whole phrase such as "open youtube and play music" may start with an app or site name.
    if (command.app && command.task) {
      const first = matcher.match(installed, command.app);
      if (first.kind === 'found') {
        return say(`I found ${first.app.name} but I don’t know how to “${command.task}” in it yet, so I haven’t done anything. Say “open ${first.app.name}” to just open it.`);
      }
    }
    // A well-known website that isn't an installed app, such as Netflix.
    for (const name of names) {
      const address = sites.knownSite(name);
      if (address) return openSite(address);
    }
    const last = names[names.length - 1] || '';
    return say(`I couldn’t find an app called “${last}” on this PC. I can’t open files or folders.`);
  }

  async function openSite(address) {
    const url = sites.siteUrl(address);
    if (!url) return say('I can only open plain website addresses.');
    await openUrl(url);
    return say(`Opening ${address}.`, { opened: address });
  }

  async function search({ site, query }) {
    const url = sites.searchUrl(query, site);
    if (!url) return say('What should I search for?');
    await openUrl(url);
    return say(`Searching ${site === 'youtube' ? 'YouTube' : 'the web'} for ${query}.`);
  }

  async function map({ place, directions }) {
    const url = sites.mapUrl(place, directions);
    if (!url) return say('Which place?');
    await openUrl(url);
    return say(directions ? `Getting directions to ${place}.` : `Showing ${place} on the map.`);
  }

  function info(kind) {
    const date = now();
    switch (kind) {
      case 'time': return say(`It’s ${date.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}.`);
      case 'date': return say(`Today is ${date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`);
      case 'help': return say(HELP);
      case 'joke': return say(JOKES[Math.floor(random() * JOKES.length)]);
      case 'hello': return say('Hello. How can I help?');
      case 'about': return say('I’m STARK, a voice assistant interface. In this Windows version I open apps and websites, search, and do simple sums.');
      case 'thanks': return say('You’re welcome.');
      case 'stop': return say('Stopped.', { stop: true });
      default: return say('I don’t know how to do that.');
    }
  }

  return { reply };
}

module.exports = { createEngine, JOKES, HELP };
