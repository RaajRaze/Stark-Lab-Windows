'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const log = $('log');
  const input = $('input');
  const talkButton = $('talk');
  const talkLabel = $('talk-label');
  const hint = $('hint');

  // ---- The bridge to the app, or a stand-in when the page is opened on its own --------------

  const demo = !window.stark;
  const memory = { speakReplies: true, followUp: true, use3D: false, voiceRate: 1, voicePitch: 1, voiceName: '', openAtLogin: false };
  const stark = window.stark || {
    ask: async (text) => ({ text: `Demo mode: I heard “${text}”. Run the desktop app to open apps and websites.` }),
    listen: async () => ({ error: 'Voice input is only available in the desktop app on Windows.' }),
    cancelListening: async () => {},
    info: async () => ({ platform: 'browser', voiceAvailable: false, shortcut: 'Ctrl+Alt+Space', version: 'demo' }),
    onTalk: () => {}, onAlert: () => {}, onSilenced: () => {}, reportState: () => {},
    settings: { get: async () => ({ ...memory }), set: async (k, v) => { memory[k] = v; return true; }, setOpenAtLogin: async (on) => on },
    timers: { list: async () => [], cancel: async () => [], silence: async () => false },
    files: { info: async () => ({ folder: null, enabled: true, count: null }), choose: async () => ({ folder: null, enabled: true }), remove: async () => ({}), enable: async () => ({}) },
    routines: { list: async () => [], save: async () => ({ ok: false, problems: ['Routines need the desktop app.'] }), remove: async () => [] },
  };
  if (demo) $('demo-tag').hidden = false;
  let settings = { ...memory };

  // ---- Reactors: the flat one always, the 3D one when chosen and available ------------------

  const reactor2d = new window.Reactor($('reactor2d'));
  const canvas3d = $('reactor');
  let using3D = false;
  let loading3D = null;

  /** Loads the 3D scene once, from the app's own files. Falls back to the flat reactor if it can't run. */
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
      const ready = await load3D();
      if (!ready) {
        canvas3d.hidden = true;
        $('reactor2d').hidden = false;
        reactor2d.start();
        $('note-3d').textContent = 'This PC’s graphics couldn’t start the 3D view, so the flat reactor is shown.';
        using3D = false;
        return;
      }
      window.STARK.setActive(true);
      window.STARK.setState(state);
      using3D = true;
      $('note-3d').textContent = 'Drag the 3D reactor to turn it. It draws fewer frames when idle and stops when hidden.';
    } else {
      if (window.STARK) window.STARK.setActive(false);
      canvas3d.hidden = true;
      $('reactor2d').hidden = false;
      reactor2d.start();
      using3D = false;
      $('note-3d').textContent = 'The flat reactor is shown. Switch this on for the 3D one.';
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (using3D && window.STARK) window.STARK.setActive(document.visibilityState === 'visible');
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
  let voiceAvailable = false;
  let exchange = 0; // Bumped by every new request, so a stale one can never overwrite a newer one.

  function setState(next) {
    state = next;
    reactor2d.setMood(next);
    if (using3D && window.STARK) window.STARK.setState(next);
    $('state-label').textContent = followingUp && next === 'listening' ? 'LISTENING FOR A REPLY' : STATES[next][0];
    $('state-detail').textContent = followingUp && next === 'listening' ? 'Go ahead, or stay quiet to finish' : STATES[next][1];
    const listening = next === 'listening';
    talkButton.classList.toggle('active', listening);
    talkLabel.textContent = listening ? 'LISTENING…' : 'TALK';
    talkButton.setAttribute('aria-pressed', String(listening));
    stark.reportState({ state: next, transcript: '', reply: next === 'speaking' ? currentReply : '', followUp: followingUp });
    if (next === 'idle') speakNextAnnouncement();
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

  // ---- Speaking --------------------------------------------------------------------------------

  const synth = window.speechSynthesis;
  const voices = () => (synth ? synth.getVoices().filter((voice) => /^en/i.test(voice.lang)) : []);

  function bestBritishVoice() {
    const english = voices();
    return english.find((voice) => /en-GB/i.test(voice.lang) && /george|ryan|daniel|oliver|arthur/i.test(voice.name))
      || english.find((voice) => /en-GB/i.test(voice.lang)) || english[0] || null;
  }

  function chosenVoice() {
    return voices().find((voice) => voice.name === settings.voiceName) || bestBritishVoice();
  }

  /** Resolves when the text has been spoken. A timeout ends it too, so STARK never stays stuck on SPEAKING. */
  function speak(text) {
    return new Promise((resolve) => {
      if (!synth || !settings.speakReplies) return resolve();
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
    } catch {
      // No sound device: the spoken alert and the notification still happen.
    }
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

  stark.onAlert(({ text }) => {
    startChiming();
    announcements.push(text);
    refreshTimers();
    speakNextAnnouncement(); // Only if STARK isn't busy; otherwise it waits.
  });
  stark.onSilenced(() => { stopChiming(); refreshTimers(); });

  // ---- Conversation ----------------------------------------------------------------------------

  async function submit(text, { spoken = false } = {}) {
    const message = text.trim();
    if (!message) return;
    const mine = ++exchange;
    followingUp = false;
    stopSpeaking();
    await stark.cancelListening();
    addMessage('user', message);
    setState('thinking');

    const reply = await stark.ask(message);
    if (mine !== exchange) return;
    addMessage(reply.failed ? 'system' : 'assistant', reply.text);
    refreshTimers();

    if (reply.stop) { stopSpeaking(); stopChiming(); setState('idle'); return; }
    currentReply = reply.text;
    setState('speaking');
    pulse(1);
    await speak(reply.text);
    if (mine !== exchange) return;
    // After a spoken question that invites an answer, listen once more without being asked.
    if (spoken && reply.expectsFollowUp && settings.followUp && voiceAvailable && !announcements.length) {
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
    const heard = await stark.listen({ followUp });
    if (mine !== exchange) return;
    const wasFollowUp = followingUp;
    followingUp = false;
    if (heard.error) {
      addMessage('system', heard.error);
      setState('idle');
    } else if (!heard.text) {
      // A follow-up nobody answered closes quietly.
      if (!wasFollowUp) addMessage('system', 'I didn’t hear anything.');
      setState('idle');
    } else {
      submit(heard.text, { spoken: true });
    }
  }

  async function talk() {
    if (state === 'listening') {
      exchange += 1;
      followingUp = false;
      await stark.cancelListening();
      setState('idle');
      return;
    }
    if (!voiceAvailable) {
      showHint('Voice input needs the Windows version. You can type instead.', true);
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
    stark.cancelListening();
    stark.timers.silence();
    setState('idle');
  }

  function showHint(text, warn = false) {
    hint.textContent = text;
    hint.classList.toggle('warn', warn);
  }

  // ---- Control panel -----------------------------------------------------------------------------

  function showTab(name) {
    for (const tab of ['conversation', 'control']) {
      const active = tab === name;
      $(`tab-${tab}`).classList.toggle('active', active);
      $(`tab-${tab}`).setAttribute('aria-selected', String(active));
      $(`view-${tab}`).hidden = !active;
    }
    if (name === 'control') { refreshTimers(); refreshFiles(); refreshRoutines(); }
  }

  async function saveSetting(key, value) {
    if (await stark.settings.set(key, value)) settings[key] = value;
  }

  function fillVoices() {
    const select = $('voice');
    select.replaceChildren();
    for (const voice of voices()) {
      const option = document.createElement('option');
      option.value = voice.name;
      option.textContent = `${voice.name} (${voice.lang})`;
      select.append(option);
    }
    const current = chosenVoice();
    if (current) select.value = current.name;
  }

  async function loadSettings() {
    settings = { ...settings, ...(await stark.settings.get()) };
    $('speak').checked = settings.speakReplies;
    $('follow-up').checked = settings.followUp;
    $('rate').value = settings.voiceRate;
    $('pitch').value = settings.voicePitch;
    $('use-3d').checked = settings.use3D;
    $('open-at-login').checked = Boolean(settings.openAtLogin);
    fillVoices();
    await show3D(settings.use3D);
  }

  function item(text, buttons) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = text;
    li.append(label);
    for (const [title, action] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hud-button small';
      button.textContent = title;
      button.addEventListener('click', action);
      li.append(button);
    }
    return li;
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function remaining(timer) {
    const seconds = Math.max(0, Math.ceil((new Date(timer.fireDate) - Date.now()) / 1000));
    if (timer.kind === 'alarm') return new Date(timer.fireDate).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', weekday: 'short' });
    if (seconds < 60) return `${plural(seconds, 'second')} left`;
    if (seconds < 3600) return `${plural(Math.floor(seconds / 60), 'minute')} ${seconds % 60}s left`;
    return `${plural(Math.floor(seconds / 3600), 'hour')} ${plural(Math.floor((seconds % 3600) / 60), 'minute')} left`;
  }

  async function refreshTimers() {
    const list = await stark.timers.list();
    const element = $('timer-list');
    element.replaceChildren(...list.map((timer) => item(
      `${timer.label ? `${timer.label[0].toUpperCase()}${timer.label.slice(1)} ` : ''}${timer.kind}: ${remaining(timer)}`,
      [['CANCEL', async () => { await stark.timers.cancel(timer.id); refreshTimers(); }]],
    )));
    $('timer-note').hidden = list.length > 0;
    $('stop-ringing').hidden = !chiming;
  }
  setInterval(() => { if (!$('view-control').hidden) refreshTimers(); }, 1000);

  async function refreshFiles(info) {
    const data = info || await stark.files.info();
    $('files-on').checked = data.enabled !== false;
    const where = data.folder ? `Folder: ${data.folder}${data.count != null ? ` (${plural(data.count, 'file')})` : ''}` : 'No folder chosen yet.';
    $('files-folder').textContent = data.problem ? `${where}. ${data.problem}` : where;
    $('files-remove').hidden = !data.folder;
  }

  let editing = null;
  async function refreshRoutines() {
    const list = await stark.routines.list();
    $('routine-list').replaceChildren(...list.map((routine) => item(
      `${routine.name} (${plural(routine.steps.length, 'command')})`,
      [
        ['RUN', () => { showTab('conversation'); submit(routine.name); }],
        ['EDIT', () => openEditor(routine)],
        ['DELETE', async () => { await stark.routines.remove(routine.id); refreshRoutines(); }],
      ],
    )));
  }

  function openEditor(routine) {
    editing = routine;
    $('routine-name').value = routine ? routine.name : '';
    $('routine-steps').value = routine ? routine.steps.join('\n') : '';
    $('routine-problems').replaceChildren();
    $('routine-editor').hidden = false;
    $('routine-name').focus();
  }

  // ---- Wiring ----------------------------------------------------------------------------------

  $('composer').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value;
    input.value = '';
    submit(text);
  });
  talkButton.addEventListener('click', talk);
  stark.onTalk(talk);
  if (stark.onStop) stark.onStop(stopEverything);
  $('tab-conversation').addEventListener('click', () => showTab('conversation'));
  $('tab-control').addEventListener('click', () => showTab('control'));

  $('speak').addEventListener('change', (e) => { saveSetting('speakReplies', e.target.checked); if (!e.target.checked) stopSpeaking(); });
  $('follow-up').addEventListener('change', (e) => saveSetting('followUp', e.target.checked));
  $('rate').addEventListener('change', (e) => saveSetting('voiceRate', Number(e.target.value)));
  $('pitch').addEventListener('change', (e) => saveSetting('voicePitch', Number(e.target.value)));
  $('voice').addEventListener('change', (e) => saveSetting('voiceName', e.target.value));
  $('voice-test').addEventListener('click', () => speak('Good evening. All systems are online, and standing by.'));
  $('voice-calm').addEventListener('click', async () => {
    const voice = bestBritishVoice();
    if (voice) await saveSetting('voiceName', voice.name);
    await saveSetting('voiceRate', 0.9);
    await saveSetting('voicePitch', 0.86);
    loadSettings();
  });
  $('voice-reset').addEventListener('click', async () => { await saveSetting('voiceRate', 1); await saveSetting('voicePitch', 1); loadSettings(); });
  $('use-3d').addEventListener('change', async (e) => { await saveSetting('use3D', e.target.checked); show3D(e.target.checked); });
  $('open-at-login').addEventListener('change', async (e) => { e.target.checked = Boolean(await stark.settings.setOpenAtLogin(e.target.checked)); });
  $('stop-ringing').addEventListener('click', stopEverything);
  $('files-on').addEventListener('change', async (e) => refreshFiles(await stark.files.enable(e.target.checked)));
  $('files-choose').addEventListener('click', async () => refreshFiles(await stark.files.choose()));
  $('files-remove').addEventListener('click', async () => refreshFiles(await stark.files.remove()));
  $('routine-new').addEventListener('click', () => openEditor(null));
  $('routine-cancel').addEventListener('click', () => { $('routine-editor').hidden = true; });
  $('routine-editor').addEventListener('submit', async (event) => {
    event.preventDefault();
    const steps = $('routine-steps').value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const result = await stark.routines.save({ id: editing ? editing.id : '', name: $('routine-name').value, steps });
    if (result.ok) {
      $('routine-editor').hidden = true;
      refreshRoutines();
    } else {
      $('routine-problems').replaceChildren(...result.problems.map((problem) => {
        const li = document.createElement('li');
        li.textContent = problem;
        return li;
      }));
    }
  });
  if (synth) synth.addEventListener?.('voiceschanged', fillVoices);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') stopEverything();
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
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

  reactor2d.start();
  loadSettings();
  addMessage('assistant', 'STARK LAB online. Type a command below, or press TALK. Say “help” to see what I can do.');
  setState('idle');
})();
