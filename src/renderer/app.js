'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const log = $('log');
  const input = $('input');
  const talkButton = $('talk');
  const talkLabel = $('talk-label');
  const speakToggle = $('speak');
  const hint = $('hint');

  // Outside the desktop app (for example when the page is opened in a browser) there is no
  // assistant behind it, so a small stand-in answers and the page says it is a demo.
  const demo = !window.stark;
  const stark = window.stark || {
    ask: async (text) => ({ text: `Demo mode: I heard “${text}”. Run the desktop app to open apps and websites.` }),
    listen: async () => ({ error: 'Voice input is only available in the desktop app on Windows.' }),
    cancelListening: async () => {},
    info: async () => ({ platform: 'browser', voiceAvailable: false, shortcut: 'Ctrl+Alt+Space', version: 'demo' }),
    onTalk: () => {},
  };
  if (demo) $('demo-tag').hidden = false;

  const reactor = new window.Reactor($('reactor'));
  reactor.start();

  const STATES = {
    idle: ['IDLE', 'Standing by'],
    listening: ['LISTENING', 'Speak now'],
    thinking: ['THINKING', 'Working on it'],
    speaking: ['SPEAKING', 'Replying'],
  };
  let state = 'idle';
  let voiceAvailable = false;
  let exchange = 0; // Bumped by every new request, so a stale one can never overwrite a newer one.

  function setState(next) {
    state = next;
    reactor.setMood(next);
    $('state-label').textContent = STATES[next][0];
    $('state-detail').textContent = STATES[next][1];
    const listening = next === 'listening';
    talkButton.classList.toggle('active', listening);
    talkLabel.textContent = listening ? 'LISTENING…' : 'TALK';
    talkButton.setAttribute('aria-pressed', String(listening));
  }

  function addMessage(role, text) {
    const item = document.createElement('li');
    item.className = `msg ${role}`;
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = { user: 'YOU', assistant: 'STARK', system: 'NOTICE' }[role];
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = text; // Always text, never HTML.
    item.append(who, bubble);
    log.append(item);
    log.scrollTop = log.scrollHeight;
  }

  // ---- Speaking --------------------------------------------------------------------------

  const synth = window.speechSynthesis;
  function pickVoice() {
    const voices = synth ? synth.getVoices() : [];
    const english = voices.filter((voice) => /^en/i.test(voice.lang));
    return english.find((voice) => /en-GB/i.test(voice.lang) && /george|ryan|daniel|oliver|arthur/i.test(voice.name))
      || english.find((voice) => /en-GB/i.test(voice.lang))
      || english[0] || null;
  }

  /**
   * Resolves when the text has been spoken, or straight away if speech is off or stopped.
   * Some PCs have no voice installed or never report the end, so a timeout based on the
   * length of the text also ends it; STARK never stays stuck on SPEAKING.
   */
  function speak(text) {
    return new Promise((resolve) => {
      if (!synth || !speakToggle.checked) return resolve();
      synth.cancel();
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 3000 + text.length * 110);
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = pickVoice();
      if (voice) utterance.voice = voice;
      utterance.onboundary = () => reactor.pulse(0.9);
      utterance.onend = finish;
      utterance.onerror = finish;
      synth.speak(utterance);
    });
  }

  function stopSpeaking() { if (synth) synth.cancel(); }

  // ---- Conversation ----------------------------------------------------------------------

  async function submit(text) {
    const message = text.trim();
    if (!message) return;
    const mine = ++exchange;
    stopSpeaking();
    await stark.cancelListening();
    addMessage('user', message);
    setState('thinking');

    const reply = await stark.ask(message);
    if (mine !== exchange) return;
    addMessage(reply.failed ? 'system' : 'assistant', reply.text);

    if (reply.stop) { stopSpeaking(); setState('idle'); return; }
    setState('speaking');
    reactor.pulse(1);
    await speak(reply.text);
    if (mine === exchange) setState('idle');
  }

  async function talk() {
    if (state === 'listening') {
      exchange += 1;
      await stark.cancelListening();
      setState('idle');
      return;
    }
    if (!voiceAvailable) {
      showHint('Voice input needs the Windows version. You can type instead.', true);
      input.focus();
      return;
    }
    const mine = ++exchange;
    stopSpeaking();
    setState('listening');
    const heard = await stark.listen();
    if (mine !== exchange) return;
    if (heard.error) {
      addMessage('system', heard.error);
      setState('idle');
    } else if (!heard.text) {
      addMessage('system', 'I didn’t hear anything.');
      setState('idle');
    } else {
      submit(heard.text);
    }
  }

  function showHint(text, warn = false) {
    hint.textContent = text;
    hint.classList.toggle('warn', warn);
  }

  // ---- Wiring ----------------------------------------------------------------------------

  $('composer').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value;
    input.value = '';
    submit(text);
  });
  talkButton.addEventListener('click', talk);
  stark.onTalk(talk);

  speakToggle.checked = localStorage.getItem('speakReplies') !== 'false';
  speakToggle.addEventListener('change', () => {
    localStorage.setItem('speakReplies', String(speakToggle.checked));
    if (!speakToggle.checked) stopSpeaking();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      exchange += 1;
      stopSpeaking();
      stark.cancelListening();
      setState('idle');
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      talk();
    }
  });

  stark.info().then((info) => {
    voiceAvailable = info.voiceAvailable;
    talkButton.title = voiceAvailable ? `Talk (or press ${info.shortcut} from any app)` : 'Voice input needs Windows';
    showHint(voiceAvailable
      ? `Press TALK, Ctrl+L, or ${info.shortcut} from any app. Press Esc to stop.`
      : 'Voice input needs Windows. You can type commands below.', !voiceAvailable);
  });

  addMessage('assistant', 'STARK LAB online. Type a command below, or press TALK. Say “help” to see what I can do.');
  setState('idle');
})();
