'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const log = $('log');
  const input = $('input');
  const talkButton = $('talk');
  const hint = $('hint');

  // ---- The bridge to the app, or a stand-in when the page is opened on its own --------------

  const demo = !window.stark;
  const memory = {
    speakReplies: true, followUp: true, use3D: false, voiceRate: 1, voicePitch: 1, voiceName: '', openAtLogin: false,
    clapEnabled: false, clapSensitivity: 'medium',
  };
  const stark = window.stark || {
    ask: async (text) => ({ text: `Demo mode: I heard “${text}”. Run the desktop app to open apps and websites.` }),
    transcribe: async () => ({ error: 'Voice input needs the Windows app.' }),
    cancelListening: async () => {},
    info: async () => ({ platform: 'browser', voiceAvailable: false, voiceProblem: 'Voice input needs the Windows app.', shortcut: 'Ctrl+Alt+Space', version: 'demo' }),
    onTalk: () => {}, onAlert: () => {}, onSilenced: () => {}, onStop: () => {}, reportState: () => {},
    clap: () => {}, showControl: async () => {}, telemetry: async () => ({}), onClapPause: () => {}, onStageFront: () => {}, onSetting: () => {},
    settings: { get: async () => ({ ...memory }), set: async (k, v) => { memory[k] = v; return true; }, setOpenAtLogin: async (on) => on },
    timers: { list: async () => [], cancel: async () => [], silence: async () => false },
    chatGPT: { info: async () => ({ signedIn: false }), onChange: () => {} },
  };
  if (demo) $('demo-tag').hidden = false;
  let settings = { ...memory };
  let info = { voiceAvailable: false };
  let chatGPT = { signedIn: false };

  // ---- Header clock ----------------------------------------------------------------------------

  function tick() {
    const now = new Date();
    $('clock-time').textContent = now.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).toUpperCase();
    $('clock-date').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
  }
  tick();
  setInterval(tick, 1000);

  // ---- Reactors: the flat one always, the 3D one when chosen and available ------------------

  const reactor2d = new window.Reactor($('reactor2d'));
  const canvas3d = $('reactor');
  let using3D = false;
  let loading3D = null;

  function load3D() {
    if (window.STARK) return Promise.resolve(true);
    if (loading3D) return loading3D;
    loading3D = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = '3d/reactor3d.js';
      script.onload = () => resolve(Boolean(window.STARK));
      script.onerror = () => resolve(false);
      document.body.append(script);
    });
    return loading3D;
  }

  async function show3D(on) {
    if (on) {
      canvas3d.hidden = false;
      $('reactor2d').hidden = true;
      reactor2d.stop();
      if (!(await load3D())) { show3D(false); return; }
      window.STARK.setActive(document.visibilityState === 'visible');
      window.STARK.setState(state);
      using3D = true;
    } else {
      if (window.STARK) window.STARK.setActive(false);
      canvas3d.hidden = true;
      $('reactor2d').hidden = false;
      reactor2d.start();
      using3D = false;
    }
  }

  document.addEventListener('visibilitychange', () => {
    const visible = document.visibilityState === 'visible';
    if (using3D && window.STARK) window.STARK.setActive(visible);
    if (visible) refreshTelemetry();
  });

  function pulse(strength) {
    reactor2d.pulse(strength);
    if (using3D && window.STARK) window.STARK.pulse(Math.min(strength, 1));
  }

  // ---- State -----------------------------------------------------------------------------------

  const STATES = {
    idle: ['IDLE', 'Standing by'],
    listening: ['LISTENING', 'Speak now'],
    thinking: ['THINKING', 'Working on it'],
    speaking: ['SPEAKING', 'Replying'],
  };
  let state = 'idle';
  let followingUp = false;
  let currentReply = '';
  let exchange = 0; // Bumped by every new request, so a stale one can never overwrite a newer one.

  function setState(next) {
    state = next;
    reactor2d.setMood(next);
    if (using3D && window.STARK) window.STARK.setState(next);
    $('state-label').textContent = followingUp && next === 'listening' ? 'LISTENING' : STATES[next][0];
    $('state-detail').textContent = followingUp && next === 'listening' ? 'Go ahead, or stay quiet to finish' : STATES[next][1];
    for (const bar of document.querySelectorAll('.state-bars span')) bar.classList.toggle('active', bar.dataset.state === next);
    const listening = next === 'listening';
    talkButton.classList.toggle('active', listening);
    talkButton.setAttribute('aria-pressed', String(listening));
    stark.reportState({ state: next, transcript: '', reply: next === 'speaking' ? currentReply : '', followUp: followingUp });
    if (next === 'idle') speakNextAnnouncement();
  }

  let messageCount = 0;
  function addMessage(role, text, extra = {}) {
    const item = document.createElement('li');
    item.className = `msg ${role}`;
    const who = document.createElement('div');
    who.className = 'who';
    const time = new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
    const tag = extra.answeredBy === 'chatgpt' ? '  ·  CHATGPT' : '';
    who.textContent = `${{ user: 'YOU', assistant: 'STARK', system: 'SYSTEM' }[role]}  ${time}${tag}`;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = text; // Always text, never HTML.
    item.append(who, bubble);
    log.append(item);
    log.scrollTop = log.scrollHeight;
    messageCount += 1;
    $('message-count').textContent = `${messageCount} MSG`;
  }

  // ---- Speaking --------------------------------------------------------------------------------

  const synth = window.speechSynthesis;
  const voices = () => (synth ? synth.getVoices().filter((voice) => /^en/i.test(voice.lang)) : []);
  function bestBritishVoice() {
    const english = voices();
    return english.find((voice) => /en-GB/i.test(voice.lang) && /george|ryan|daniel|oliver|arthur/i.test(voice.name))
      || english.find((voice) => /en-GB/i.test(voice.lang)) || english[0] || null;
  }
  const chosenVoice = () => voices().find((voice) => voice.name === settings.voiceName) || bestBritishVoice();

  /** Resolves when the text has been spoken. A timeout ends it too, so STARK never stays stuck on SPEAKING. */
  function speak(text) {
    return new Promise((resolve) => {
      if (!synth || !settings.speakReplies || !text) return resolve();
      synth.cancel();
      let finished = false;
      const finish = () => { if (!finished) { finished = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(finish, 3000 + text.length * 110);
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = chosenVoice();
      if (voice) utterance.voice = voice;
      utterance.rate = settings.voiceRate;
      utterance.pitch = settings.voicePitch;
      utterance.onboundary = () => pulse(0.9);
      utterance.onend = finish;
      utterance.onerror = finish;
      synth.speak(utterance);
    });
  }
  function stopSpeaking() { if (synth) synth.cancel(); }

  // ---- Timer and alarm alerts: a chime, and an announcement once STARK is free ----------------

  const announcements = [];
  let chiming = null;
  let audio = null;
  function chime() {
    try {
      audio = audio || new AudioContext();
      const start = audio.currentTime;
      for (const [offset, frequency] of [[0, 880], [0.18, 1320]]) {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start + offset);
        gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.5);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start(start + offset);
        oscillator.stop(start + offset + 0.55);
      }
    } catch { /* No sound device: the spoken alert and the notification still happen. */ }
  }
  function startChiming() {
    stopChiming();
    let count = 0;
    chime();
    chiming = setInterval(() => { count += 1; if (count >= 20) stopChiming(); else chime(); }, 3000);
  }
  function stopChiming() { clearInterval(chiming); chiming = null; }

  function speakNextAnnouncement() {
    if (state !== 'idle' || !announcements.length) return;
    const text = announcements.shift();
    const mine = ++exchange;
    addMessage('assistant', text);
    currentReply = text;
    setState('speaking');
    speak(text).then(() => { if (mine === exchange) setState('idle'); });
  }

  stark.onAlert(({ text }) => { startChiming(); announcements.push(text); speakNextAnnouncement(); });
  stark.onSilenced(() => stopChiming());

  // ---- Listening: the microphone, Whisper, and claps -----------------------------------------

  const microphone = new window.Microphone({
    onLevel: (level) => { if (level > 0.02) pulse(Math.min(level * 6, 1)); },
    onDoubleClap: () => { stark.clap(); refreshModules(); },
  });

  // ---- Conversation ----------------------------------------------------------------------------

  async function submit(text, { spoken = false } = {}) {
    const message = text.trim();
    if (!message) return;
    const mine = ++exchange;
    followingUp = false;
    stopSpeaking();
    microphone.stop();
    addMessage('user', message);
    setState('thinking');

    const reply = await stark.ask(message);
    if (mine !== exchange) return;
    addMessage(reply.failed ? 'system' : 'assistant', reply.text, reply);

    if (reply.stop) { stopSpeaking(); stopChiming(); setState('idle'); return; }
    currentReply = reply.text;
    setState('speaking');
    pulse(1);
    // A long research summary is shown and not read out unless asked for; `spoken` says what to say instead.
    await speak(typeof reply.spoken === 'string' ? reply.spoken : reply.text);
    if (mine !== exchange) return;
    // After a spoken question that invites an answer, listen once more without being asked.
    if (spoken && reply.expectsFollowUp && settings.followUp && info.voiceAvailable && !announcements.length) {
      listen({ followUp: true });
    } else {
      setState('idle');
    }
  }

  async function listen({ followUp = false } = {}) {
    const mine = ++exchange;
    followingUp = followUp;
    stopSpeaking();
    setState('listening');
    let recording;
    try {
      recording = await microphone.record({ followUp });
    } catch (error) {
      if (mine !== exchange) return;
      followingUp = false;
      addMessage('system', error.message);
      setState('idle');
      return;
    }
    if (mine !== exchange) return;
    const wasFollowUp = followingUp;
    followingUp = false;
    if (!recording) {
      // A follow-up nobody answered closes quietly.
      if (!wasFollowUp) addMessage('system', 'I didn’t hear anything.');
      setState('idle');
      return;
    }
    setState('thinking');
    const heard = await stark.transcribe(recording);
    if (mine !== exchange) return;
    if (heard.error) {
      addMessage('system', heard.error);
      setState('idle');
    } else if (!heard.text) {
      if (!wasFollowUp) addMessage('system', 'I didn’t catch that. Try again, a little closer to the microphone.');
      setState('idle');
    } else {
      submit(heard.text, { spoken: true });
    }
  }

  async function talk() {
    // Pressing again while listening finishes the sentence, as on the Mac.
    if (state === 'listening') { microphone.finish(); return; }
    if (!info.voiceAvailable) {
      showHint(info.voiceProblem || 'Voice input isn’t available. You can type instead.', true);
      input.focus();
      return;
    }
    listen();
  }

  function stopEverything() {
    exchange += 1;
    followingUp = false;
    announcements.length = 0;
    stopSpeaking();
    stopChiming();
    microphone.stop();
    stark.cancelListening();
    stark.timers.silence();
    setState('idle');
  }

  function showHint(text, warn = false) {
    hint.textContent = text;
    hint.classList.toggle('warn', warn);
  }

  // ---- SYSTEM and MODULES panels ---------------------------------------------------------------

  const history = [];
  function bar(element, value) {
    if (!element.children.length) for (let i = 0; i < 28; i += 1) element.append(document.createElement('i'));
    [...element.children].forEach((segment, i) => segment.classList.toggle('on', value != null && i / 28 < value));
  }
  function sparkline() {
    const canvas = $('cpu-history');
    const context = canvas.getContext('2d');
    const { width, height } = canvas;
    context.clearRect(0, 0, width, height);
    if (history.length < 2) return;
    const step = width / 47;
    const start = width - step * (history.length - 1);
    context.beginPath();
    history.forEach((value, i) => {
      const x = start + i * step;
      const y = height - 1 - value * (height - 2);
      if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
    });
    context.strokeStyle = '#3de6ff';
    context.lineWidth = 1.2;
    context.stroke();
    context.lineTo(width, height);
    context.lineTo(start, height);
    const fill = context.createLinearGradient(0, 0, 0, height);
    fill.addColorStop(0, 'rgba(31, 133, 255, 0.35)');
    fill.addColorStop(1, 'rgba(31, 133, 255, 0)');
    context.fillStyle = fill;
    context.fill();
  }
  const percent = (value) => (value == null ? '—' : `${Math.round(value * 100)}%`);

  async function refreshTelemetry() {
    if (document.visibilityState !== 'visible') return;
    const data = await stark.telemetry();
    if (data.cpu != null) {
      history.push(data.cpu);
      if (history.length > 48) history.shift();
    }
    $('cpu-value').textContent = percent(data.cpu);
    bar($('cpu-bar'), data.cpu);
    sparkline();
    if (data.totalMemory) $('memory-label').textContent = `MEMORY  ${Math.round(data.totalMemory / 1073741824)} GB`;
    $('memory-value').textContent = percent(data.memory);
    bar($('memory-bar'), data.memory);
    $('power-value').textContent = data.onBattery ? 'BATTERY' : 'PLUGGED IN';
    if (data.uptime != null) {
      const minutes = Math.floor(data.uptime / 60);
      $('uptime-value').textContent = `${Math.floor(minutes / 1440)}D ${Math.floor(minutes / 60) % 24}H ${minutes % 60}M`;
    }
    refreshModules();
  }
  setInterval(refreshTelemetry, 2000);

  function refreshModules() {
    const rows = [
      ['INTERFACE', true, 'ONLINE'],
      ['VOICE INPUT', info.voiceAvailable, info.voiceAvailable ? 'WHISPER' : 'UNAVAILABLE'],
      ['SPEECH OUTPUT', settings.speakReplies, settings.speakReplies ? 'ONLINE' : 'MUTED'],
      ['INTELLIGENCE', chatGPT.signedIn, chatGPT.signedIn ? 'CHATGPT' : 'COMMANDS ONLY'],
      ['AUTOMATION', true, 'APPS AND SITES'],
      ['BROWSER CONTROL', Boolean(info.browserControl), info.browserControl ? 'DEFAULT BROWSER' : 'UNAVAILABLE'],
      ['CLAP TO RETURN', microphone.clapStatus === 'MIC ON', microphone.clapStatus],
    ];
    $('modules').replaceChildren(...rows.map(([name, online, value]) => {
      const row = document.createElement('li');
      row.className = online ? 'online' : '';
      const dot = document.createElement('span');
      dot.className = 'dot';
      const label = document.createElement('span');
      label.textContent = name;
      const shown = document.createElement('span');
      shown.className = 'value';
      shown.textContent = value;
      row.append(dot, label, shown);
      return row;
    }));
  }

  // ---- Settings ----------------------------------------------------------------------------------

  async function applyClap() {
    await microphone.setClap(Boolean(settings.clapEnabled), settings.clapSensitivity);
    refreshModules();
  }

  async function loadSettings() {
    settings = { ...settings, ...(await stark.settings.get()) };
    await show3D(settings.use3D);
    await applyClap();
  }

  stark.onSetting(({ key, value }) => {
    settings[key] = value;
    if (key === 'use3D') show3D(value);
    if (key === 'speakReplies' && !value) stopSpeaking();
    if (key === 'clapEnabled' || key === 'clapSensitivity') applyClap();
    refreshModules();
  });
  // Claps aren't listened for while STARK is in front (there is nothing to bring back), while
  // recording, or while the PC is locked or asleep.
  stark.onStageFront((front) => microphone.pauseClap('front', front).then(refreshModules));
  stark.onClapPause(({ reason, on }) => microphone.pauseClap(reason, on).then(refreshModules));
  stark.chatGPT.onChange((data) => { chatGPT = data; refreshModules(); });

  // ---- Wiring ----------------------------------------------------------------------------------

  $('composer').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value;
    input.value = '';
    submit(text);
  });
  talkButton.addEventListener('click', talk);
  stark.onTalk(talk);
  stark.onStop(stopEverything);
  if (stark.onRun) stark.onRun((text) => submit(text));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') stopEverything();
    else if (event.ctrlKey && event.key.toLowerCase() === 'l') { event.preventDefault(); talk(); }
    else if (event.ctrlKey && event.key === '0') { event.preventDefault(); stark.showControl(); }
  });

  stark.info().then((data) => {
    info = data;
    talkButton.title = info.voiceAvailable ? `Talk (or press ${info.shortcut} from any app)` : (info.voiceProblem || 'Voice input isn’t available');
    if (!info.voiceAvailable) showHint(info.voiceProblem || 'Voice input isn’t available. You can type commands.', true);
    refreshModules();
  });
  stark.chatGPT.info().then((data) => { chatGPT = data; refreshModules(); });

  reactor2d.start();
  loadSettings();
  addMessage('assistant', 'STARK LAB interface online. Ask me to open an app or a website, play something on YouTube or Netflix, or research a topic. Press Ctrl+L or the microphone button to talk.');
  setState('idle');
  refreshTelemetry();
  setTimeout(refreshTelemetry, 600);
})();
