'use strict';

const SMALL = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const OPERATORS = [
  ['multiplied by', '*'], ['divided by', '/'], ['to the power of', '^'],
  ['plus', '+'], ['minus', '-'], ['times', '*'], ['over', '/'], ['x', '*'],
];

/** Turns "twenty five" into 25 where it can, leaving other words alone. */
function numberWords(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const word = tokens[i];
    if (Object.hasOwn(TENS, word)) {
      const next = tokens[i + 1];
      if (next && Object.hasOwn(SMALL, next) && SMALL[next] >= 1 && SMALL[next] <= 9) {
        out.push(String(TENS[word] + SMALL[next]));
        i += 1;
      } else {
        out.push(String(TENS[word]));
      }
    } else if (Object.hasOwn(SMALL, word)) {
      out.push(String(SMALL[word]));
    } else if (word === 'hundred' && out.length && /^\d+$/.test(out[out.length - 1])) {
      out.push(String(Number(out.pop()) * 100));
    } else {
      out.push(word);
    }
  }
  return out;
}

/** Spoken or typed arithmetic as an expression made only of numbers, + - * / ^ and brackets. */
function toExpression(text) {
  let spoken = String(text).toLowerCase().replace(/,/g, '').replace(/\bwhat'?s\b|\bwhat is\b|\bcalculate\b|\bcompute\b|\bsolve\b|\bhow much is\b|\btell me\b|\bcan you\b|\bcould you\b|\bplease\b|\bhey stark\b|\bstark\b|\bequals?\b|\?/g, ' ');
  for (const [word, symbol] of OPERATORS.filter(([word]) => word.includes(' '))) spoken = spoken.split(word).join(` ${symbol} `);
  const tokens = numberWords(spoken.replace(/([+\-*/^()])/g, ' $1 ').split(/\s+/).filter(Boolean));
  const mapped = tokens.map((token) => (OPERATORS.find(([word]) => word === token) || [null, token])[1]);
  const expression = mapped.join(' ');
  return /^[\d\s.+\-*/^()]+$/.test(expression) && /\d/.test(expression) && /[+\-*/^]/.test(expression)
    ? expression
    : null;
}

/** A small recursive-descent calculator. It never uses eval. Returns null if the expression is invalid. */
function evaluate(expression) {
  const tokens = expression.match(/\d+(?:\.\d+)?|\.\d+|[+\-*/^()]/g);
  if (!tokens || tokens.join('').length !== expression.replace(/\s+/g, '').length) return null;
  let position = 0;

  const peek = () => tokens[position];
  const take = () => tokens[position++];

  function primary() {
    const token = take();
    if (token === undefined) throw new Error('end');
    if (token === '(') {
      const value = additive();
      if (take() !== ')') throw new Error('bracket');
      return value;
    }
    if (token === '-') return -primary();
    if (token === '+') return primary();
    if (/^[\d.]/.test(token)) return Number(token);
    throw new Error('token');
  }
  function power() {
    const base = primary();
    if (peek() === '^') {
      take();
      return base ** power();
    }
    return base;
  }
  function multiplicative() {
    let value = power();
    while (peek() === '*' || peek() === '/') value = take() === '*' ? value * power() : value / power();
    return value;
  }
  function additive() {
    let value = multiplicative();
    while (peek() === '+' || peek() === '-') value = take() === '+' ? value + multiplicative() : value - multiplicative();
    return value;
  }

  try {
    const value = additive();
    return position === tokens.length && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Reads a sum from a sentence and returns { expression, value }, or null if it isn't one. */
function solve(text) {
  const expression = toExpression(text);
  if (!expression) return null;
  const value = evaluate(expression);
  return value === null ? null : { expression, value };
}

function format(value) {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1e8) / 1e8);
}

module.exports = { solve, evaluate, toExpression, format };
