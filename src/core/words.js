'use strict';

/** A sentence as lower-case words, with punctuation (except dots inside names) removed. */
class Words {
  constructor(input) {
    const tokens = Array.isArray(input)
      ? input
      : String(input)
          .toLowerCase()
          .replace(/[’‘]/g, "'")
          .replace(/[^a-z0-9.'\s-]/g, ' ')
          .split(/\s+/)
          .map((word) => word.replace(/^[.'-]+|[.'-]+$/g, ''))
          .filter(Boolean);
    this.tokens = tokens;
  }

  get phrase() { return this.tokens.join(' '); }
  /** The words as a list, lower case. */
  get lower() { return this.tokens; }
  get count() { return this.tokens.length; }

  /** True if the whole sentence is exactly one of these phrases. */
  isAny(phrases) { return phrases.includes(this.phrase); }

  /** The words before one of these closing phrases, or null if none ends the sentence. */
  before(endings) {
    for (const ending of [...endings].sort((a, b) => b.length - a.length)) {
      const size = ending.split(' ').length;
      if (this.tokens.length > size && this.tokens.slice(-size).join(' ') === ending) {
        return new Words(this.tokens.slice(0, -size));
      }
    }
    return null;
  }
  get isEmpty() { return this.tokens.length === 0; }

  static #phraseTokens(phrase) { return phrase.split(' '); }

  /** True if the words begin with this phrase. */
  startsWith(phrase) {
    const wanted = Words.#phraseTokens(phrase);
    return wanted.length <= this.tokens.length && wanted.every((word, i) => this.tokens[i] === word);
  }

  /** The words after the first of these opening phrases, or null if none opens the sentence. */
  after(phrases) {
    for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
      if (this.startsWith(phrase) && this.tokens.length > phrase.split(' ').length) {
        return new Words(this.tokens.slice(phrase.split(' ').length));
      }
    }
    return null;
  }

  /** Removes any of these phrases from the start, repeatedly. */
  removingOpenings(phrases) {
    let words = this;
    for (let changed = true; changed;) {
      changed = false;
      for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
        if (words.startsWith(phrase) && words.tokens.length > phrase.split(' ').length) {
          words = new Words(words.tokens.slice(phrase.split(' ').length));
          changed = true;
        }
      }
    }
    return words;
  }

  /** Removes any of these phrases from the end, repeatedly. */
  removingEndings(phrases) {
    let words = this;
    for (let changed = true; changed;) {
      changed = false;
      for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
        const size = phrase.split(' ').length;
        if (words.tokens.length > size && words.tokens.slice(-size).join(' ') === phrase) {
          words = new Words(words.tokens.slice(0, -size));
          changed = true;
        }
      }
    }
    return words;
  }

  /** Splits at the first whole-word occurrence of the joiner, with something on each side. */
  split(joiner) {
    const parts = joiner.split(' ');
    for (let i = 1; i + parts.length < this.tokens.length; i += 1) {
      if (parts.every((word, j) => this.tokens[i + j] === word)) {
        return [new Words(this.tokens.slice(0, i)), new Words(this.tokens.slice(i + parts.length))];
      }
    }
    return null;
  }
}

module.exports = { Words };
