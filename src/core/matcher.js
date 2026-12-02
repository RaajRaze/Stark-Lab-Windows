'use strict';

function key(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Finds an installed app from what was said.
 * Returns { kind: 'found', app } | { kind: 'ambiguous', choices } | { kind: 'notFound' }.
 */
function match(apps, spoken) {
  const wanted = key(spoken);
  if (!wanted) return { kind: 'notFound' };

  const unique = [];
  const seen = new Set();
  for (const app of apps) {
    const name = key(app.name);
    if (name && !seen.has(name)) {
      seen.add(name);
      unique.push({ app, name });
    }
  }

  const exact = unique.filter((entry) => entry.name === wanted);
  if (exact.length) return { kind: 'found', app: exact[0].app };

  const words = wanted.split(' ');
  const tiers = [
    unique.filter((entry) => entry.name.startsWith(`${wanted} `) || entry.name.startsWith(wanted)),
    unique.filter((entry) => words.every((word) => entry.name.split(' ').includes(word))),
  ];
  for (const tier of tiers) {
    if (tier.length === 1) return { kind: 'found', app: tier[0].app };
    if (tier.length > 1) {
      // A shorter name that is a prefix of all the others is the one meant ("Word" over "Word Viewer").
      const shortest = tier.reduce((a, b) => (a.name.length <= b.name.length ? a : b));
      if (tier.every((entry) => entry.name.startsWith(shortest.name))) return { kind: 'found', app: shortest.app };
      return { kind: 'ambiguous', choices: tier.map((entry) => entry.app) };
    }
  }
  return { kind: 'notFound' };
}

module.exports = { match, key };
