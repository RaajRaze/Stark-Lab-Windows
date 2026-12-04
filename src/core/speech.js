'use strict';

/**
 * What Whisper is asked and what it hands back. The words people say are never part of any command:
 * the recording goes in as a file, and the text comes out on standard output.
 */

/**
 * Names Whisper should expect, spelled as STARK uses them. Fixed text, and names only: Whisper sometimes
 * repeats its prompt on unclear sound, and a prompt made of commands would then run one nobody gave.
 */
const PROMPT = 'STARK, Raaj, Netflix, YouTube.';

/** The arguments for whisper-cli. Every value is fixed or made by the app, never something said. */
function whisperArguments({ model, file, threads }) {
  return [
    '-m', model, '-f', file, '-l', 'en', '-t', String(threads),
    '--no-timestamps', '--no-prints', '--prompt', PROMPT,
  ];
}

/** Whisper's notes about the sound rather than words, such as "[BLANK_AUDIO]" or "(music)". */
const NOT_WORDS = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪+/g;

/** The words Whisper heard, tidied, or '' if it heard none. */
function transcript(output) {
  const text = String(output)
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\[\d{2}:\d{2}[^\]]*\]\s*/, '')) // Timestamps, if any slip through.
    .join(' ')
    .replace(NOT_WORDS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Whisper sometimes writes only punctuation or a lone "you" for silence.
  if (!/[a-z0-9]/i.test(text) || /^(you|thank you|thanks for watching)[.!]?$/i.test(text)) return '';
  // The prompt repeated back, alone: nothing was said.
  const letters = (value) => value.toLowerCase().replace(/[^a-z]/g, '');
  if (letters(PROMPT).includes(letters(text))) return '';
  return correctNames(text);
}

/** "Raj" is always written "Raaj". Whole words only, so "Rajasthan" is left alone. */
function correctNames(text) {
  return String(text).replace(/(^|[^\p{L}\p{N}])raj(?![\p{L}\p{N}])/giu, '$1Raaj');
}

/** A Whisper failure in plain words. */
function friendlyError(stderr, code) {
  const text = String(stderr);
  if (/failed to (load|open) model|no such file|model/i.test(text)) {
    return 'The speech model is missing or damaged. Reinstall STARK LAB to fix it.';
  }
  if (/0xc0000135|vcruntime|msvcp|dll/i.test(text) || code === 3221225781) {
    return 'Speech recognition couldn’t start because a Windows component is missing. Reinstall STARK LAB.';
  }
  return 'Speech recognition failed. You can type instead.';
}

module.exports = { PROMPT, whisperArguments, transcript, correctNames, friendlyError };
