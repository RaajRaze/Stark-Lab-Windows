'use strict';

const crypto = require('node:crypto');

/**
 * "Sign in with ChatGPT" for locally run apps, as OpenAI documents it (read 3 December 2026):
 * https://developers.openai.com/siwc/token-sharing-open-source
 * Ported from the Mac version. A browser sign-in with PKCE and a callback to this PC only. There is no
 * client secret or API key: the first sign-in registers STARK LAB, and the issued client ID is reused.
 */
const SIGN_IN = {
  issuer: 'https://auth.openai.com',
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  revoke: 'https://auth.openai.com/api/accounts/oauth/revoke',
  keys: 'https://auth.openai.com/.well-known/jwks.json',
  resource: 'https://api.openai.com/v1',
  responses: 'https://api.openai.com/v1/responses',
  /** The only places STARK LAB sends anything for ChatGPT. */
  hosts: new Set(['auth.openai.com', 'api.openai.com']),
  usagePage: 'https://chatgpt.com/settings/usage',
  appName: 'STARK LAB',
  /** Used once, to register. Never saved or used to exchange a code. */
  registrationId: 'dynamic_agent_client',
  planScope: 'chatgpt.tokens.use.direct',
  callbackPath: '/auth/callback',
  preferredPort: 1455,
};
SIGN_IN.scopes = `openid profile email offline_access resource.invoke ${SIGN_IN.planScope}`;

class SignInError extends Error {}
const FAILURES = {
  declined: 'Sign-in was cancelled in the browser.',
  planNotAllowed: 'ChatGPT didn’t allow STARK LAB to use your plan. Try again and allow it.',
  badCallback: 'The browser sent back something unexpected, so nothing was saved.',
  badIdentity: 'I couldn’t verify who signed in, so nothing was saved.',
  differentAccount: 'That’s a different ChatGPT account from the one saved. Try signing in again.',
  expired: 'The ChatGPT sign-in has expired. Sign in again in the control panel.',
};
const fail = (kind, message = FAILURES[kind]) => Object.assign(new SignInError(message), { kind });

const base64url = (buffer) => Buffer.from(buffer).toString('base64url');

/** The fresh random values belonging to one attempt. */
function newAttempt() {
  const random = () => base64url(crypto.randomBytes(32));
  const verifier = random();
  return { state: random(), nonce: random(), verifier, challenge: base64url(crypto.createHash('sha256').update(verifier).digest()) };
}

const redirectAddress = (port) => `http://127.0.0.1:${port}${SIGN_IN.callbackPath}`;

/** The page to open in the browser. `registered` is what was saved from an earlier sign-in. */
function authorizeUrl({ attempt, port, hostId, registered }) {
  const items = [];
  const add = (name, value) => items.push([name, value]);
  add('client_id', registered?.clientId ?? SIGN_IN.registrationId);
  if (registered) { if (registered.email) add('login_hint', registered.email); } else add('agent_name_hint', SIGN_IN.appName);
  add('ext_agent_host_id', hostId);
  add('response_type', 'code');
  add('redirect_uri', redirectAddress(port));
  add('scope', SIGN_IN.scopes);
  add('resource', SIGN_IN.resource);
  add('state', attempt.state);
  add('nonce', attempt.nonce);
  add('code_challenge_method', 'S256');
  add('code_challenge', attempt.challenge);
  return `${SIGN_IN.authorize}?${form(items)}`;
}

/** Everything but unreserved characters is percent-encoded, as on the Mac. */
function encode(text) {
  return encodeURIComponent(String(text)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
function form(items) {
  return (Array.isArray(items) ? items : Object.entries(items)).map(([name, value]) => `${encode(name)}=${encode(value)}`).join('&');
}

/** Reads what the browser brought back: the code and the client ID to use with it. */
function callback(query, { attempt, registeredId }) {
  // Anything not carrying this attempt's state isn't ours.
  if (query.state !== attempt.state) throw fail('badCallback');
  if (query.error) throw query.error === 'access_denied' ? fail('declined') : fail('server', `Sign-in failed: ${String(query.error).slice(0, 80)}.`);
  if (!query.code) throw fail('badCallback');
  if (registeredId) {
    if (query.client_id && query.client_id !== registeredId) throw fail('badCallback');
    return { code: query.code, clientId: registeredId };
  }
  if (!query.client_id || query.client_id === SIGN_IN.registrationId) throw fail('badCallback');
  return { code: query.code, clientId: query.client_id };
}

const exchangeForm = ({ code, clientId, attempt, port }) => ({
  grant_type: 'authorization_code', client_id: clientId, code, code_verifier: attempt.verifier,
  redirect_uri: redirectAddress(port), resource: SIGN_IN.resource,
});
const refreshForm = ({ refreshToken, clientId }) => ({
  grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource: SIGN_IN.resource,
});
const revokeForm = ({ refreshToken, clientId }) => ({ token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId });

/** The `error` or `error.code` in a reply, cut short. */
function errorCode(body) {
  try {
    const object = JSON.parse(body);
    const code = typeof object.error === 'string' ? object.error : object.error?.code;
    return typeof code === 'string' ? code.slice(0, 80) : null;
  } catch { return null; }
}

function tokens(body, status) {
  if (status !== 200) {
    const code = errorCode(body);
    const spent = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];
    if (code && spent.includes(code)) throw fail('expired');
    throw fail('server', `OpenAI refused the sign-in (${code ?? `status ${status}`}).`);
  }
  let reply;
  try { reply = JSON.parse(body); } catch { reply = null; }
  if (!reply || typeof reply.access_token !== 'string' || !reply.access_token) throw fail('server', 'OpenAI sent a sign-in reply I couldn’t read.');
  return {
    accessToken: reply.access_token,
    refreshToken: reply.refresh_token ?? null,
    idToken: reply.id_token ?? null,
    lifetime: Number(reply.expires_in) || 3600,
    scopes: typeof reply.scope === 'string' ? reply.scope.split(' ') : null,
  };
}

/** Checks the ID token's signature against OpenAI's published keys, then who it is for. */
function identity({ idToken, keys, clientId, nonce, now = Date.now() }) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw fail('badIdentity');
  let header;
  let claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { throw fail('badIdentity'); }
  if (header.alg !== 'RS256') throw fail('badIdentity');
  const jwk = (keys?.keys ?? []).find((candidate) => candidate.kty === 'RSA' && candidate.kid === header.kid);
  if (!jwk) throw fail('badIdentity');
  let valid = false;
  try {
    const key = crypto.createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
    valid = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
  } catch { valid = false; }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!valid || claims.iss !== SIGN_IN.issuer || !(Number(claims.exp) + 60 > now / 1000) || claims.nonce !== nonce
    || typeof claims.sub !== 'string' || !claims.sub || !audience.includes(clientId)) throw fail('badIdentity');
  return { subject: claims.sub, email: String(claims.email ?? '').slice(0, 120) };
}

// ---- What is kept (encrypted) between runs ----------------------------------------------------

const isSignedIn = (credential) => Boolean(credential?.accessToken && credential.refreshToken && credential.scopes?.includes(SIGN_IN.planScope));
/** Access tokens last an hour; renew with five minutes to spare. */
const needsRefresh = (credential, now = Date.now()) => !credential?.expires || credential.expires - now < 300_000;

function apply(credential, received, now = Date.now()) {
  return {
    ...credential,
    accessToken: received.accessToken,
    refreshToken: received.refreshToken ?? credential.refreshToken,
    idToken: received.idToken ?? credential.idToken,
    expires: now + received.lifetime * 1000,
    scopes: received.scopes ?? credential.scopes ?? [],
  };
}

const signedOut = (credential) => ({ clientId: credential.clientId, subject: credential.subject, email: credential.email, scopes: [] });

// ---- Models --------------------------------------------------------------------------------------

/** The models OpenAI means to be shown, in its order. */
function models(body) {
  try {
    return (JSON.parse(body).models ?? []).filter((item) => item.visibility === 'list')
      .map((item) => ({ id: String(item.slug), name: String(item.display_name ?? item.slug) }));
  } catch { return []; }
}

/** The saved choice if it is still offered, otherwise a small one (quicker, lighter on the plan). */
function pickModel(saved, choices) {
  if (saved && choices.some((choice) => choice.id === saved)) return saved;
  const small = choices.find((choice) => ['luna', 'mini', 'nano'].some((word) => choice.id.toLowerCase().includes(word)));
  return (small ?? choices[0])?.id ?? null;
}

// ---- Answers ------------------------------------------------------------------------------------

/** The request body. This route requires store off and stream on, and rejects temperature and token limits. */
function responsesBody({ model, instructions, prompt }) {
  return JSON.stringify({ model, instructions, input: [{ role: 'user', content: prompt }], store: false, stream: true });
}

/** One line of the event stream: { text }, { done }, { cutShort }, { failed }, or null. */
function event(line) {
  if (!String(line).startsWith('data:')) return null;
  let object;
  try { object = JSON.parse(line.slice(5).trim()); } catch { return null; }
  switch (object.type) {
    case 'response.output_text.delta':
    case 'response.refusal.delta': return typeof object.delta === 'string' ? { text: object.delta } : null;
    case 'response.completed': return { done: true };
    case 'response.incomplete': return { cutShort: true };
    case 'response.failed': return { failed: object.response?.error?.code ?? null };
    case 'error': return { failed: object.code ?? null };
    default: return null;
  }
}

/** OpenAI's refusals in plain words. It never switches to another way of paying by itself. */
function refusal(status, code) {
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) return 'You’ve reached a ChatGPT usage limit. Check Usage in ChatGPT’s settings.';
  if (code === 'subscription_sharing_user_not_eligible') return 'Your ChatGPT account isn’t allowed to use its plan in other apps.';
  if (code === 'subscription_sharing_usage_unavailable' || code === 'subscription_sharing_user_unavailable' || status === 503) return 'ChatGPT isn’t available just now. Try again shortly.';
  if (code === 'model_not_found') return 'Your plan doesn’t include that model. Choose another in the control panel.';
  if (code === 'subscription_sharing_invalid_user' || status === 401) return 'ChatGPT didn’t accept the sign-in. Sign in again in the control panel.';
  if (status === 403) return 'ChatGPT refused the request. It may not be offered where you are.';
  return `ChatGPT couldn’t answer${code ? ` (${String(code).slice(0, 60)})` : status ? ` (status ${status})` : ''}.`;
}

/** Plain text for speaking and showing: no markdown. */
function plainText(text) {
  return String(text).replace(/\*\*|__|`/g, '').replace(/^#+\s*/gm, '').replace(/^\s*[-*•]\s+/gm, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
}

module.exports = {
  SIGN_IN, SignInError, newAttempt, redirectAddress, authorizeUrl, callback, exchangeForm, refreshForm, revokeForm,
  form, errorCode, tokens, identity, isSignedIn, needsRefresh, apply, signedOut, models, pickModel, responsesBody, event,
  refusal, plainText,
};
