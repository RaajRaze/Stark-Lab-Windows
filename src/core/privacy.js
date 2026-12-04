'use strict';

/**
 * Words that mark a topic as private, ported from the Mac version's rules. They decide only what is
 * sent to ChatGPT; they judge by words, so they are no guarantee.
 */

const SECRET_WORDS = [
  'password', 'passcode', 'passphrase', 'pin', 'otp', 'one-time', 'verification code', 'security code', 'cvv', 'cvc',
  'card number', 'credit card', 'debit card', 'iban', 'account number', 'routing number', 'sort code', 'aadhaar',
  'social security', 'api key', 'access token', 'auth token', 'secret key',
];
const CARD_NUMBER = /(?<!\d)(\d[ -]?){13,19}(?!\d)/;
const KEYS = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\beyJ[A-Za-z0-9_-]{10,}\./;

const PERSONAL = [
  'health', 'medical', 'doctor', 'diagnosis', 'medicine', 'medication', 'prescription', 'symptoms?', 'blood',
  'test results?', 'therapy', 'pregnancy', 'illness', 'disease', 'salary', 'income', 'bank', 'accounts?', 'money',
  'debts?', 'loan', 'mortgage', 'tax(?:es)?', 'savings', 'finances', 'messages?', 'texts?', 'e-?mails?', 'inbox',
  'contacts?', 'address', 'phone number', 'passport',
];

const plain = (text) => String(text).toLowerCase().replace(/’/g, "'");
const mentions = (text, words) => words.some((word) => new RegExp(`(?<![a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(plain(text)));

/** A password, key or card number itself, or the user's own. Never searched or sent. */
function holdsSecret(text) {
  return mentions(text, SECRET_WORDS) || CARD_NUMBER.test(String(text)) || KEYS.test(String(text));
}

/** The user's own health, money or messages: searched, but the pages aren't sent to ChatGPT. */
function isPrivate(text) {
  return holdsSecret(text) || new RegExp(`\\b(?:my|our)(?: [a-z'-]+){0,2}? (?:${PERSONAL.join('|')})(?![a-z])`).test(plain(text));
}

module.exports = { holdsSecret, isPrivate };
