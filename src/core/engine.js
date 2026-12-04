'use strict';

const commands = require('./commands');
const sites = require('./sites');
const matcher = require('./matcher');
const math = require('./math');
const timerWords = require('./timers');
const systemRules = require('./system');
const files = require('./files');
const routineRules = require('./routines');
const { dateFor } = require('./clock');
const privacy = require('./privacy');

const JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'I told my computer I needed a break, and now it will not stop sending me Kit Kat ads.',
  'Why was the computer cold? It left its Windows open.',
  'There are ten kinds of people: those who understand binary and those who do not.',
  'A SQL query walks into a bar, goes up to two tables and asks: can I join you?',
];

const HELP =
  'I can open apps, like “open Notepad”, websites, like “open Netflix”, and files from the folder you choose. '
  + 'I can search the web or YouTube, find places on a map, set timers and alarms, change the brightness, volume and '
  + 'dark mode, lock the screen, take a screenshot, check the battery, run your routines, tell the time, do sums, and '
  + 'tell jokes. I can play things on YouTube and Netflix, like “play lo-fi beats on YouTube”, and research a topic in '
  + 'your browser, like “research coral reefs”. I can’t answer general questions in this version.';

const CHOICES_SHOWN = 5;

function formatList(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A reply that asks something back, or tells the user what to say, is one they're likely to answer. */
function asksForMore(text) {
  return text.endsWith('?') || text.includes('Say “');
}

/**
 * The assistant's brain. Everything that touches the computer is passed in, so tests can fake it:
 *   apps()                 -> [{ name, ... }] the installed apps
 *   openApp(app), openUrl(url)
 *   timers                 -> { add(kind, label, fireDate), list(), cancel(ids), silence() }   (optional)
 *   files                  -> { list() -> entries or null, open(entry) }                       (optional)
 *   system                 -> see systemAction below                                           (optional)
 *   routines()             -> [{ id, name, steps }]                                            (optional)
 *   media                  -> createBrowserTasks(...) from browser.js                          (optional)
 *   summarise(topic, pages) -> text; throws if ChatGPT can't be used                          (optional)
 *   canSummarise()         -> whether ChatGPT is signed in                                     (optional)
 *   now(), random()
 *
 * Only the newest message the user wrote is ever read as a command. Each reply says only after a step
 * has succeeded that it happened.
 */
function createEngine({
  apps, openApp, openUrl, timers = null, files: fileStore = null, system = null, routines = async () => [],
  media = null, summarise = null, canSummarise = async () => false,
  now = () => new Date(), random = Math.random,
}) {
  /** The latest research summary, kept only in memory, so it can be read out when asked for. */
  let findings = null;

  function say(text, extra = {}) { return { text, expectsFollowUp: asksForMore(text), ...extra }; }

  async function reply(text) {
    const routine = routineRules.match(text, await routines());
    if (routine) return runRoutine(routine);

    const command = commands.parse(text);
    if (command) return run(command);

    const sum = math.solve(text);
    if (sum) return say(`${sum.expression.replace(/\*/g, '×').replace(/\//g, '÷')} is ${math.format(sum.value)}.`);

    return say('I can’t answer that in this version. I can open apps and websites, set timers, change settings, do sums and tell the time. Say “help” to hear more.');
  }

  async function run(command) {
    switch (command.type) {
      case 'openApp': return openNamedApp(command);
      case 'openSite': return openSite(command.address);
      case 'openFile': return openFile(command.name, true);
      case 'search': return search(command);
      case 'map': return map(command);
      case 'info': return info(command.kind);
      case 'timer': return timerAction(command.action);
      case 'system': return systemAction(command.action);
      case 'youtubePlay': return youtubePlay(command.query);
      case 'netflixPlay': return netflixPlay(command.title);
      case 'netflixProfile': return netflixProfile(command.profile, command.title);
      case 'research': return researchTopic(command.topic);
      case 'researchRecall':
        return findings
          ? say(findings, { expectsFollowUp: true })
          : say('I haven’t done any research yet. Say “research” and a topic, such as “research coral reefs”.');
      default: return say('I don’t know how to do that.');
    }
  }

  // ---- Netflix, YouTube and research, in the default browser ----------------------------

  const titled = (text) => String(text).replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
  const NO_BROWSER = 'I asked your browser to open it, but it didn’t stay in front, so I stopped.';

  async function youtubePlay(query) {
    if (!media) return search({ site: 'youtube', query });
    const result = await media.playOnYouTube(query);
    switch (result.kind) {
      case 'playing': return say(`Playing “${result.title}” on YouTube.`);
      case 'opened': return say(`I opened “${result.title}” on YouTube, but I couldn’t confirm it’s playing.`);
      case 'noVideo': return say(`I searched YouTube for “${query}”, but I couldn’t pick a video. Choose one there.`);
      default: return say(NO_BROWSER);
    }
  }

  async function netflixPlay(title) {
    if (!media) return openSite('netflix.com');
    const name = titled(title);
    const result = await media.playOnNetflix(title);
    switch (result.kind) {
      case 'playing': return say(`Playing ${name} on Netflix.`);
      case 'unconfirmed': return say(`I pressed Play for ${name}, but I couldn’t confirm it started.`);
      case 'noTitle': return say(`I opened Netflix’s search, but I couldn’t see a title called “${name}”. Choose it there, or say its full name.`);
      case 'noPlayButton': return say(`I opened ${name} on Netflix, but I couldn’t find its Play button.`);
      case 'whoIsWatching': return say('Netflix is asking who’s watching. Say “go to Netflix profile” and your name first.');
      default: return say(NO_BROWSER);
    }
  }

  /** Plays only once Netflix is past "Who's watching?": with the profile chosen, or because it didn't ask. */
  async function netflixProfile(profile, title) {
    if (!media) return openSite('netflix.com');
    const who = titled(profile);
    const result = await media.chooseNetflixProfile(profile);
    let lead;
    switch (result.kind) {
      case 'selected': lead = `I chose the profile “${who}”.`; break;
      case 'noPicker': lead = 'Netflix didn’t ask who’s watching, so it’s already in a profile.'; break;
      case 'unconfirmed':
        return say(`I opened Netflix and pressed “${who}”, but the profile screen is still showing${title ? ', so I haven’t played anything' : ''}.`);
      case 'notFound':
        return say(`I opened Netflix but couldn’t choose the profile “${who}”${title ? ', so I haven’t played anything' : ''}. ${result.reason}`);
      default: return say(NO_BROWSER);
    }
    if (!title) return say(result.kind === 'selected' ? `Opened Netflix and selected the profile “${who}”.` : `I opened Netflix. ${lead}`);
    const played = await netflixPlay(title);
    return say(`${lead} ${played.text}`);
  }

  async function researchTopic(topic) {
    if (!topic) return say('Say “research” and the topic, such as “research animal welfare laws”.');
    if (privacy.holdsSecret(topic)) return say('That looks like it involves a password, key or card number, so I haven’t searched for it.');
    if (!media) return search({ site: 'web', query: topic });
    findings = null; // An earlier summary must not be given as the answer to this one.
    const read = await media.readAbout(topic, { searchUrl: sites.searchUrl(topic, 'web') });
    if (read.kind === 'noBrowser') return say(NO_BROWSER);
    if (read.kind === 'noResults') {
      return say('I searched in your browser but couldn’t find any results to open. If the page is asking you to confirm you’re human, that’s one for you.');
    }
    const opened = read.tabs - 1 === 1 ? '1 page' : `${read.tabs - 1} pages`;
    if (!read.pages.length) return say(`I opened ${opened} in your browser but couldn’t read their text. Your browser may not let STARK read pages.`);
    if (privacy.isPrivate(topic)) return say(`I opened ${opened} in your browser. That topic sounds private, so I haven’t sent anything to ChatGPT to sum up.`);
    if (!summarise || !(await canSummarise())) {
      return say(`I opened ${opened} in your browser. To have me sum them up, sign in to ChatGPT in the control panel.`);
    }
    let summary;
    try {
      summary = await summarise(topic, read.pages);
    } catch (error) {
      return say(`I opened ${opened} in your browser but couldn’t sum them up. ${error.message}`);
    }
    const sources = formatList(read.pages.map((page) => page.site));
    findings = `${summary} Sources: ${sources}. The pages are open in your browser.`;
    // Shown, not read out: it's long. "Tell me what you found" reads it.
    return say(findings, {
      expectsFollowUp: true,
      spoken: 'I’ve finished the research and put it on screen. Say “tell me what you found” to hear it.',
      answeredBy: 'chatgpt',
    });
  }

  /** Runs each step in turn and reports each. A step that fails is reported and the rest still run. */
  async function runRoutine(routine) {
    const results = [];
    for (const step of routine.steps.slice(0, routineRules.MAXIMUM_STEPS)) {
      // Only built-in commands: a step never runs another routine.
      const command = commands.parse(step);
      if (!command) { results.push(`I skipped “${step}” because it isn’t a command I know.`); continue; }
      try {
        results.push((await run(command)).text);
      } catch (error) {
        results.push(`“${step}” failed: ${error.message}`);
      }
    }
    return say([`${routine.name}:`, ...results].join(' '));
  }

  // ---- Apps, sites and files -----------------------------------------------------------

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
    if (command.app && command.task) {
      const first = matcher.match(installed, command.app);
      if (first.kind === 'found') {
        return say(`I found ${first.app.name} but I don’t know how to “${command.task}” in it yet, so I haven’t done anything. Say “open ${first.app.name}” to just open it.`);
      }
    }
    for (const name of names) {
      const address = sites.knownSite(name);
      if (address) return openSite(address);
    }
    // Not an app or a site: it may be a file in the folder the user chose.
    for (const name of names) {
      const opened = await openFile(name, false);
      if (opened) return opened;
    }
    const last = names[names.length - 1] || '';
    return say(`I couldn’t find an app called “${last}” on this PC. I can only open files from the folder you choose in the control panel.`);
  }

  /** With `explain`, says why it can't; otherwise returns null so the caller can say something else. */
  async function openFile(name, explain) {
    const entries = fileStore ? await fileStore.list() : null;
    if (!entries) return explain ? say('To open files, choose a folder for them in the control panel first.') : null;
    const found = files.matchFile(entries, name);
    if (found.kind === 'found') {
      await fileStore.open(found.entry);
      return say(`Opened ${found.entry.name}.`, { opened: found.entry.name });
    }
    if (found.kind === 'ambiguous') {
      const listed = formatList(found.choices.slice(0, CHOICES_SHOWN).map((entry) => entry.name));
      const more = found.choices.length > CHOICES_SHOWN ? ' There are others too.' : '';
      return say(`More than one file matches: ${listed}.${more} Say “open file” and more of the name.`);
    }
    return explain ? say(`I couldn’t find a file called “${name}” in your files folder.`) : null;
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

  // ---- Timers and alarms ---------------------------------------------------------------

  async function timerAction(action) {
    if (!timers) return say('I can’t set timers here.');
    const start = now();
    switch (action.type) {
      case 'needsDuration': return say('How long should the timer run? Say “set a timer for 10 minutes”.');
      case 'needsAlarmTime': return say('What time should the alarm go off? Say “set an alarm for 7 am”, or “wake me up at 6:30”.');
      case 'start': {
        if (!(action.seconds >= 1 && action.seconds <= timerWords.LONGEST_TIMER)) {
          return say('Timers can run from one second to 24 hours. For a longer wait, set an alarm.');
        }
        await timers.add('timer', action.label, new Date(start.getTime() + action.seconds * 1000));
        return say(`${timerWords.titled(action.label, 'timer')} set for ${timerWords.duration(action.seconds)}.`);
      }
      case 'alarm': {
        const fire = dateFor(action.time, start);
        if (!fire || fire <= start) return say('That time has already passed, so I haven’t set an alarm.');
        await timers.add('alarm', action.label, fire);
        return say(`${timerWords.titled(action.label, 'alarm')} set for ${timerWords.clock(fire)} ${timerWords.day(fire, start)}.`);
      }
      case 'list': {
        const active = await timers.list();
        if (!active.length) return say('You have no timers or alarms running.');
        const described = active.map((timer) => timerWords.describe(timer, start));
        return say(`You have ${active.length === 1 ? 'one' : active.length}: ${described.join('. ')}.`);
      }
      case 'cancel': return cancelTimers(action, start);
      case 'silence': {
        const was = await timers.silence();
        return say(was ? 'Okay.' : 'Nothing is ringing. Say “cancel the timer” to cancel one.', { stop: was });
      }
      default: return say('I don’t know how to do that.');
    }
  }

  async function cancelTimers({ kind, label, all }, start) {
    const noun = kind === 'alarm' ? 'alarm' : (kind === 'timer' ? 'timer' : 'timer or alarm');
    const candidates = (await timers.list()).filter((timer) => !kind || timer.kind === kind);
    if (!candidates.length) return say(`You have no ${noun}s running.`);
    let chosen;
    if (all) chosen = candidates;
    else if (label) {
      chosen = candidates.filter((timer) => (timer.label ?? '').toLowerCase().includes(label));
      if (!chosen.length) return say(`I couldn’t find a ${noun} called “${label}”.`);
    } else if (candidates.length === 1) chosen = candidates;
    else {
      const listed = candidates.map((timer) => timerWords.describe(timer, start)).join('. ');
      return say(`You have ${candidates.length} running: ${listed}. Say “cancel the pasta timer”, for example, or “cancel all timers”.`);
    }
    await timers.cancel(chosen.map((timer) => timer.id));
    if (chosen.length === 1) {
      return say(`Cancelled the ${timerWords.describe(chosen[0], start).split(',')[0].toLowerCase()}.`);
    }
    return say(`Cancelled ${chosen.length} ${kind ? `${noun}s` : 'timers and alarms'}.`);
  }

  // ---- The PC itself -------------------------------------------------------------------

  async function systemAction(action) {
    if (!system) return say('I can’t change settings here.');
    switch (action.kind) {
      case 'appearance': {
        const wasDark = await system.getDarkMode();
        const wantDark = action.change === 'toggle' ? !wasDark : action.change === 'dark';
        if (wantDark === wasDark) return say(wantDark ? 'Dark mode is already on.' : 'Light mode is already on.');
        await system.setDarkMode(wantDark);
        const isDark = await system.getDarkMode();
        if (isDark !== wantDark) return say(`I asked for ${wantDark ? 'dark' : 'light'} mode, but Windows says it’s still ${isDark ? 'dark' : 'light'}.`);
        return say(wantDark ? 'Dark mode is on.' : 'Light mode is on.');
      }
      case 'brightness': return brightness(action);
      case 'volume': return volume(action);
      case 'focus': {
        await system.setNotifications(!action.on);
        const enabled = await system.getNotifications();
        if (enabled === action.on) return say('Windows didn’t accept that change to notifications.');
        return say(action.on ? 'Do Not Disturb is on. Notifications are paused.' : 'Do Not Disturb is off. Notifications are back on.');
      }
      case 'lock':
        await system.lock();
        return say('Locking the screen.');
      case 'sleepDisplay':
        await system.sleepDisplay();
        return say('Putting the display to sleep.');
      case 'screenshot': {
        const name = await system.screenshot();
        return say(`Saved a screenshot to your Desktop, called ${name}.`);
      }
      case 'battery': {
        const status = await system.battery();
        return say(status ? systemRules.describeBattery(status, timerWords.duration) : 'This PC has no battery.');
      }
      default: return say('I don’t know how to do that.');
    }
  }

  /** Brightness is changed and then read back, so the reply says what it really is now. */
  async function brightness({ change, level }) {
    const current = await system.getBrightness();
    if (current === null || current === undefined) return say('I can’t change the brightness of this screen. It works on a laptop’s built-in screen.');
    const lowest = systemRules.LOWEST_BRIGHTNESS;
    let target;
    let note = '';
    if (change === 'query') return say(`Brightness is ${current} percent.`);
    if (change === 'up') {
      if (current >= 100) return say('Brightness is already at the maximum.');
      target = Math.min(current + systemRules.STEP, 100);
    } else if (change === 'down') {
      if (current <= lowest) return say(`Brightness is already as low as I’ll set it, ${lowest} percent.`);
      target = Math.max(current - systemRules.STEP, lowest);
    } else {
      if (level < lowest) note = ' That is the lowest I’ll set, so the screen stays readable.';
      target = Math.max(Math.min(level, 100), lowest);
    }
    await system.setBrightness(target);
    const nowLevel = await system.getBrightness();
    if (nowLevel === null || Math.abs(nowLevel - target) > 4) return say(`I asked for ${target} percent, but the screen is at ${nowLevel ?? 'an unknown level'} percent.`);
    return say(`Brightness is ${nowLevel} percent.${note}`);
  }

  async function volume({ change, level }) {
    if (change === 'mute') { await system.setMuted(true); return say('Muted.'); }
    if (change === 'unmute') { await system.setMuted(false); return say('Sound is back on.'); }
    const current = await system.getVolume();
    const target = change === 'set' ? level : Math.max(0, Math.min(100, current + (change === 'up' ? 10 : -10)));
    await system.setVolume(target);
    const after = await system.getVolume();
    return say(change === 'set' ? `Volume set to ${after} percent.` : `Volume ${after} percent.`);
  }

  // ---- Small talk ----------------------------------------------------------------------

  async function info(kind) {
    const date = now();
    switch (kind) {
      case 'time': return say(`It’s ${date.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}.`);
      case 'date': return say(`Today is ${date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`);
      case 'help': return say(HELP);
      case 'joke': return say(JOKES[Math.floor(random() * JOKES.length)]);
      case 'hello': return say('Hello. How can I help?');
      case 'about': return say('I’m STARK, a voice assistant. On this PC I open apps, websites and files, set timers and alarms, change settings and run your routines.');
      case 'thanks': return say('You’re welcome.');
      case 'stop':
        if (timers) await timers.silence();
        return say('Stopped.', { stop: true });
      default: return say('I don’t know how to do that.');
    }
  }

  return { reply, asksForMore };
}

module.exports = { createEngine, asksForMore, JOKES, HELP };
