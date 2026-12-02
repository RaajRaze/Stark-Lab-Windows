'use strict';

const { Words } = require('./words');

// A routine is a named list of ordinary commands, run in order by saying its name. Each step is exactly
// what the user could type, so a routine can't do anything a typed command can't, and can't run another routine.

const MAXIMUM_STEPS = 10;
const MAXIMUM_ROUTINES = 20;
const MAXIMUM_NAME_LENGTH = 40;
const STARTS = ['start', 'run', 'activate', 'turn on', 'begin'];
const LEADING_FILLERS = ['hey stark', 'ok stark', 'okay stark', 'stark', 'please', 'can you', 'could you', 'would you', 'will you'];
const TRAILING_FILLERS = ['for me', 'please', 'now'];

const spoken = (sentence) => new Words(sentence).removingOpenings(LEADING_FILLERS).removingEndings(TRAILING_FILLERS).phrase;

/** Every sentence that runs the routine with this name. */
function phrases(name) {
  const said = new Words(name).phrase;
  if (!said) return new Set();
  const all = new Set([said]);
  for (const start of STARTS) {
    all.add(`${start} ${said}`);
    all.add(`${start} the ${said}`);
  }
  return all;
}

/** One step per line; blank lines are ignored. */
function stepsFrom(text) {
  return String(text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/** The routine this sentence asks for. The whole name must be said. */
function match(sentence, routines) {
  const said = spoken(sentence);
  if (!said) return null;
  return routines.find((routine) => phrases(routine.name).has(said)) ?? null;
}

/**
 * Everything wrong with a routine, in words for the user; empty if it can be saved.
 * `parse` reads a command; `findApp(name)` returns 'found' | 'ambiguous' | 'notFound'; `knownSite(name)` is truthy for sites.
 */
function problems(routine, others, { parse, findApp, knownSite }) {
  const list = [];
  const name = String(routine.name ?? '').trim();
  const triggers = phrases(name);
  if (!triggers.size || !/[a-z]/i.test(name)) list.push('Give the routine a name with letters in it.');
  else if (name.length > MAXIMUM_NAME_LENGTH) list.push(`Keep the name to ${MAXIMUM_NAME_LENGTH} characters.`);
  else if ([...triggers].some((phrase) => parse(phrase))) list.push(`“${name}” clashes with a command STARK already has. Choose another name.`);
  else if (others.some((other) => other.id !== routine.id && [...phrases(other.name)].some((p) => triggers.has(p)))) {
    list.push('Another routine already answers to that name.');
  }

  const steps = routine.steps ?? [];
  if (!steps.length) list.push('Add at least one command.');
  else if (steps.length > MAXIMUM_STEPS) list.push(`A routine can have up to ${MAXIMUM_STEPS} commands.`);
  for (const step of steps) {
    const command = parse(step);
    let problem = null;
    if (!command) problem = 'STARK doesn’t know this command.';
    else if (command.type === 'openApp') {
      const found = command.names.map(findApp);
      if (found.includes('found')) problem = null;
      else if (found.includes('ambiguous')) problem = 'more than one app matches. Use the full name.';
      else if (!knownSite(command.names.at(-1))) problem = 'no installed app has that name.';
    }
    if (problem) list.push(`“${step}”: ${problem}`);
  }
  return list;
}

const STARTERS = [{ name: 'Study mode', steps: ['set volume to 30', 'open Notepad'] }];

module.exports = { match, problems, stepsFrom, phrases, STARTERS, MAXIMUM_STEPS, MAXIMUM_ROUTINES, MAXIMUM_NAME_LENGTH };
