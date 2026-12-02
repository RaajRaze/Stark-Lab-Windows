'use strict';

const ENDINGS = new Set(['com', 'org', 'net', 'edu', 'gov', 'in', 'io', 'co', 'uk', 'ai', 'app', 'dev', 'me', 'tv']);

/** Names people say for well-known sites. */
const KNOWN_SITES = {
  youtube: 'youtube.com',
  gmail: 'mail.google.com',
  google: 'google.com',
  wikipedia: 'wikipedia.org',
  instagram: 'instagram.com',
  github: 'github.com',
  netflix: 'netflix.com',
  'prime video': 'primevideo.com',
  'disney plus': 'disneyplus.com',
  spotify: 'open.spotify.com',
  twitch: 'twitch.tv',
  reddit: 'reddit.com',
  'google maps': 'maps.google.com',
};

/** A bare domain such as "apple.com". Paths, other schemes and file names such as "report.pdf" are refused. */
function recognise(text) {
  const name = String(text).trim().toLowerCase();
  const labels = name.split('.');
  if (labels.length < 2 || labels.some((label) => label === '')) return null;
  if (!/^[a-z0-9.-]+$/.test(name)) return null;
  if (labels.some((label) => label.startsWith('-') || label.endsWith('-'))) return null;
  return ENDINGS.has(labels[labels.length - 1]) ? name : null;
}

function knownSite(name) {
  return Object.hasOwn(KNOWN_SITES, String(name).toLowerCase()) ? KNOWN_SITES[String(name).toLowerCase()] : null;
}

/** A domain such as "apple.com", or a well-known site's name such as "netflix". */
function addressFor(text) {
  return recognise(text) || knownSite(text);
}

function siteUrl(address) {
  const domain = recognise(address);
  return domain ? `https://${domain}/` : null;
}

/** Text is always percent-encoded, so a search can never change which site is opened. */
function searchUrl(query, site) {
  const text = String(query).trim();
  if (!text) return null;
  const encoded = encodeURIComponent(text);
  return site === 'youtube'
    ? `https://www.youtube.com/results?search_query=${encoded}`
    : `https://www.google.com/search?q=${encoded}`;
}

function mapUrl(place, directions) {
  const text = String(place).trim();
  if (!text) return null;
  const encoded = encodeURIComponent(text);
  return directions
    ? `https://www.google.com/maps/dir/?api=1&destination=${encoded}`
    : `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}

module.exports = { recognise, knownSite, addressFor, siteUrl, searchUrl, mapUrl };
