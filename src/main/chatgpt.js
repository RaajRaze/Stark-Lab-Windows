'use strict';

const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const rules = require('../core/chatgpt');

const SIGN_IN_WAIT = 180_000;

/**
 * The user's own ChatGPT plan, used only to sum up research. The sign-in is kept encrypted by Windows
 * (Electron's safeStorage, which uses DPAPI); if encryption isn't available it isn't kept at all.
 * Only auth.openai.com and api.openai.com are contacted, over HTTPS, and redirects are refused.
 */
class ChatGPTAccount {
  constructor({ file, store, safeStorage, openExternal, onChange = () => {} }) {
    this.file = file;
    this.store = store;
    this.safeStorage = safeStorage;
    this.openExternal = openExternal;
    this.onChange = onChange;
    this.credential = this.#read();
    this.models = [];
    this.problem = null;
    this.signingIn = null;
    this.refreshing = null;
  }

  get signedIn() { return rules.isSignedIn(this.credential); }

  info() {
    return {
      signedIn: this.signedIn,
      signingIn: Boolean(this.signingIn),
      email: this.signedIn ? this.credential.email : '',
      models: this.models,
      model: this.store.get('chatGPTModel') || '',
      problem: this.problem,
      canKeep: this.safeStorage.isEncryptionAvailable(),
    };
  }

  #read() {
    try {
      if (!this.safeStorage.isEncryptionAvailable()) return null;
      return JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.file)));
    } catch { return null; }
  }

  #save(credential) {
    this.credential = credential;
    if (!credential) { fs.rmSync(this.file, { force: true }); return; }
    const temporary = `${this.file}.tmp`;
    fs.writeFileSync(temporary, this.safeStorage.encryptString(JSON.stringify(credential)));
    fs.renameSync(temporary, this.file);
  }

  #changed() { this.onChange(this.info()); }

  hostId() {
    let id = this.store.get('chatGPTHostId');
    if (!id) { id = `urn:uuid:${crypto.randomUUID()}`; this.store.set('chatGPTHostId', id); }
    return id;
  }

  // ---- Network: only OpenAI's two hosts, HTTPS, no redirects ------------------------------------

  static #check(address) {
    const url = new URL(address);
    if (url.protocol !== 'https:' || !rules.SIGN_IN.hosts.has(url.hostname)) throw new Error('Refused to contact that address.');
  }

  static async post(address, form) {
    ChatGPTAccount.#check(address);
    const response = await fetch(address, {
      method: 'POST', redirect: 'manual', body: rules.form(form),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return { status: response.status, body: await response.text() };
  }

  static async get(address, token) {
    ChatGPTAccount.#check(address);
    const response = await fetch(address, { redirect: 'manual', headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (response.status !== 200) throw new Error(`OpenAI answered with status ${response.status}.`);
    return response.text();
  }

  // ---- Signing in ----------------------------------------------------------------------------

  signIn() {
    if (this.signingIn) return this.info();
    if (!this.safeStorage.isEncryptionAvailable()) {
      this.problem = 'Windows can’t encrypt the sign-in on this PC, so STARK won’t keep it.';
      return this.info();
    }
    this.problem = null;
    this.signingIn = this.#authorise()
      .catch((error) => { this.problem = error.message; })
      .finally(() => { this.signingIn = null; this.#changed(); });
    this.#changed();
    return this.info();
  }

  cancelSignIn() { this.listener?.close(); }

  /** A one-off listener on this PC only (127.0.0.1, never the network), for the browser's reply. */
  #listen(attempt) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let answer;
      const replied = new Promise((done, failed) => { answer = { done, failed }; });
      replied.catch(() => {}); // Awaited later; never an unhandled rejection meanwhile.
      const server = http.createServer((request, response) => {
        const url = new URL(request.url, 'http://127.0.0.1');
        if (url.pathname !== rules.SIGN_IN.callbackPath || url.searchParams.get('state') !== attempt.state) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end('<!doctype html><title>STARK LAB</title><p style="font-family:sans-serif">You can close this tab and go back to STARK LAB.</p>');
        server.close();
        answer.done(Object.fromEntries(url.searchParams));
      });
      const timer = setTimeout(() => { server.close(); answer.failed(new Error('Sign-in took too long. Try again.')); }, SIGN_IN_WAIT);
      // Closing after the reply changes nothing; closing before it (Cancel) ends the attempt.
      server.on('close', () => { clearTimeout(timer); answer.failed(new Error('Sign-in was cancelled.')); });
      const start = (port) => server.listen(port, '127.0.0.1');
      server.on('error', (error) => {
        // Another app is using the usual port: let Windows choose one.
        if (!settled && error.code === 'EADDRINUSE') { start(0); return; }
        if (!settled) { settled = true; reject(error); }
      });
      server.on('listening', () => {
        settled = true;
        this.listener = server;
        resolve({ port: server.address().port, replied });
      });
      start(rules.SIGN_IN.preferredPort);
    });
  }

  async #authorise() {
    const attempt = rules.newAttempt();
    const registered = this.credential;
    const { port, replied } = await this.#listen(attempt);
    try {
      await this.openExternal(rules.authorizeUrl({ attempt, port, hostId: this.hostId(), registered }));
    } catch (error) {
      this.listener?.close();
      throw error;
    }
    const query = await replied;
    const { code, clientId } = rules.callback(query, { attempt, registeredId: registered?.clientId });
    // Keep the registration even if what follows fails.
    if (!registered) this.#save({ clientId, subject: '', email: '', scopes: [] });

    const exchanged = await ChatGPTAccount.post(rules.SIGN_IN.token, rules.exchangeForm({ code, clientId, attempt, port }));
    const received = rules.tokens(exchanged.body, exchanged.status);
    if (!received.idToken) throw new Error('I couldn’t verify who signed in, so nothing was saved.');
    const keys = JSON.parse(await ChatGPTAccount.get(rules.SIGN_IN.keys));
    const who = rules.identity({ idToken: received.idToken, keys, clientId, nonce: attempt.nonce });
    if (registered?.subject && registered.subject !== who.subject) throw new Error('That’s a different ChatGPT account from the one saved. Try signing in again.');
    const credential = rules.apply({ clientId, subject: who.subject, email: who.email, scopes: [] }, received);
    if (!credential.scopes.includes(rules.SIGN_IN.planScope)) throw new Error('ChatGPT didn’t allow STARK LAB to use your plan. Try again and allow it.');
    this.#save(credential);
    await this.loadModels();
  }

  signOut() {
    const current = this.credential;
    if (!current) return this.info();
    this.models = [];
    this.problem = null;
    this.#save(rules.signedOut(current));
    if (current.refreshToken) {
      (async () => {
        for (const wait of [0, 1000, 3000]) {
          await new Promise((resolve) => setTimeout(resolve, wait));
          try {
            if ((await ChatGPTAccount.post(rules.SIGN_IN.revoke, rules.revokeForm({ refreshToken: current.refreshToken, clientId: current.clientId }))).status === 200) return;
          } catch { /* try again */ }
        }
        this.problem = 'Signed out on this PC, but OpenAI didn’t confirm it. You can disconnect STARK LAB in ChatGPT’s settings.';
        this.#changed();
      })();
    }
    this.#changed();
    return this.info();
  }

  // ---- Tokens and models ---------------------------------------------------------------------

  async accessToken() {
    if (!this.signedIn) throw new Error('Sign in to ChatGPT in the control panel first.');
    if (rules.needsRefresh(this.credential)) {
      // One renewal at a time: each one replaces the refresh token.
      this.refreshing ??= this.#refresh().finally(() => { this.refreshing = null; });
      await this.refreshing;
    }
    if (!this.credential?.accessToken) throw new Error('Sign in to ChatGPT again in the control panel.');
    return this.credential.accessToken;
  }

  async #refresh() {
    const current = this.credential;
    let reply;
    try {
      reply = await ChatGPTAccount.post(rules.SIGN_IN.token, rules.refreshForm({ refreshToken: current.refreshToken, clientId: current.clientId }));
    } catch {
      // A passing network problem must not erase the sign-in.
      throw new Error('I couldn’t renew the ChatGPT sign-in. Check your internet connection.');
    }
    try {
      const received = rules.tokens(reply.body, reply.status);
      // Signing out while this was under way must stay signed out.
      if (this.credential?.refreshToken === current.refreshToken) this.#save(rules.apply(current, received));
    } catch (error) {
      if (error.kind === 'expired') { this.#save(rules.signedOut(current)); this.problem = error.message; this.#changed(); }
      throw error;
    }
  }

  async loadModels() {
    if (!this.signedIn) return this.info();
    try {
      this.models = rules.models(await ChatGPTAccount.get(`${rules.SIGN_IN.resource}/models`, await this.accessToken()));
      const chosen = rules.pickModel(this.store.get('chatGPTModel'), this.models);
      if (chosen) this.store.set('chatGPTModel', chosen);
      if (!this.models.length) this.problem = 'ChatGPT didn’t list any models for your account.';
    } catch (error) {
      this.problem = `I couldn’t get the list of models. ${error.message}`;
    }
    this.#changed();
    return this.info();
  }

  chooseModel(id) {
    if (this.models.some((model) => model.id === id)) this.store.set('chatGPTModel', id);
    return this.info();
  }

  /** Sends one request with no tools and nothing stored, and returns the finished text. */
  async answer({ instructions, prompt }) {
    const token = await this.accessToken();
    if (!this.store.get('chatGPTModel')) await this.loadModels();
    const model = this.store.get('chatGPTModel');
    if (!model) throw new Error('I don’t have a ChatGPT model to use. Open the control panel.');
    let response;
    try {
      response = await fetch(rules.SIGN_IN.responses, {
        method: 'POST', redirect: 'manual',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: rules.responsesBody({ model, instructions, prompt }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      throw new Error('I couldn’t reach OpenAI. Check your internet connection.');
    }
    if (response.status !== 200) throw new Error(rules.refusal(response.status, rules.errorCode((await response.text()).slice(0, 4000))));
    let text = '';
    let finished = false;
    const decoder = new TextDecoder();
    let pending = '';
    for await (const chunk of response.body) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        const event = rules.event(line);
        if (!event) continue;
        if (event.text) text += event.text;
        if (event.done || (event.cutShort && text)) finished = true;
        if ('failed' in event) throw new Error(rules.refusal(null, event.failed));
      }
      if (finished) break;
    }
    if (!finished) throw new Error('The answer from ChatGPT was interrupted.');
    if (!text) throw new Error('ChatGPT sent back an empty answer.');
    return rules.plainText(text);
  }
}

module.exports = { ChatGPTAccount };
