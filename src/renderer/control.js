'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const stark = window.stark;
  if (!stark) { document.body.textContent = 'The control panel needs the desktop app.'; return; }
  let settings = {};

  async function saveSetting(key, value) {
    if (await stark.settings.set(key, value)) settings[key] = value;
  }

  // ---- Voice -----------------------------------------------------------------------------------

  const synth = window.speechSynthesis;
  const voices = () => (synth ? synth.getVoices().filter((voice) => /^en/i.test(voice.lang)) : []);
  function bestBritishVoice() {
    const english = voices();
    return english.find((voice) => /en-GB/i.test(voice.lang) && /george|ryan|daniel|oliver|arthur/i.test(voice.name))
      || english.find((voice) => /en-GB/i.test(voice.lang)) || english[0] || null;
  }
  const chosenVoice = () => voices().find((voice) => voice.name === settings.voiceName) || bestBritishVoice();

  function fillVoices() {
    const select = $('voice');
    select.replaceChildren(...voices().map((voice) => {
      const option = document.createElement('option');
      option.value = voice.name;
      option.textContent = `${voice.name} (${voice.lang})`;
      return option;
    }));
    const current = chosenVoice();
    if (current) select.value = current.name;
  }

  function testVoice() {
    if (!synth) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance('Good evening. All systems are online, and standing by.');
    const voice = chosenVoice();
    if (voice) utterance.voice = voice;
    utterance.rate = settings.voiceRate;
    utterance.pitch = settings.voicePitch;
    synth.speak(utterance);
  }

  async function loadSettings() {
    settings = await stark.settings.get();
    $('speak').checked = settings.speakReplies;
    $('follow-up').checked = settings.followUp;
    $('rate').value = settings.voiceRate;
    $('pitch').value = settings.voicePitch;
    $('use-3d').checked = settings.use3D;
    $('open-at-login').checked = Boolean(settings.openAtLogin);
    $('clap').checked = Boolean(settings.clapEnabled);
    $('clap-sensitivity').value = settings.clapSensitivity || 'medium';
    fillVoices();
  }

  // ---- ChatGPT ---------------------------------------------------------------------------------

  function showChatGPT(data) {
    $('chatgpt-status').textContent = data.signingIn
      ? 'Finish signing in in your browser…'
      : data.signedIn ? `Signed in to ChatGPT as ${data.email}.` : 'Not signed in. Research opens pages but doesn’t sum them up.';
    $('chatgpt-sign-in').hidden = data.signedIn || data.signingIn;
    $('chatgpt-cancel').hidden = !data.signingIn;
    $('chatgpt-sign-out').hidden = !data.signedIn;
    $('chatgpt-usage').hidden = !data.signedIn;
    $('chatgpt-model-row').hidden = !data.signedIn || !data.models?.length;
    const select = $('chatgpt-model');
    select.replaceChildren(...(data.models ?? []).map((model) => {
      const option = document.createElement('option');
      option.value = model.id;
      option.textContent = model.name;
      return option;
    }));
    if (data.model) select.value = data.model;
    $('chatgpt-problem').hidden = !data.problem;
    $('chatgpt-problem').textContent = data.problem || '';
  }

  // ---- Lists -------------------------------------------------------------------------------------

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
    $('timer-list').replaceChildren(...list.map((timer) => item(
      `${timer.label ? `${timer.label[0].toUpperCase()}${timer.label.slice(1)} ` : ''}${timer.kind}: ${remaining(timer)}`,
      [['CANCEL', async () => { await stark.timers.cancel(timer.id); refreshTimers(); }]],
    )));
    $('timer-note').hidden = list.length > 0;
  }
  setInterval(refreshTimers, 1000);

  async function refreshFiles(data) {
    const info = data || await stark.files.info();
    $('files-on').checked = info.enabled !== false;
    const where = info.folder ? `Folder: ${info.folder}${info.count != null ? ` (${plural(info.count, 'file')})` : ''}` : 'No folder chosen yet.';
    $('files-folder').textContent = info.problem ? `${where}. ${info.problem}` : where;
    $('files-remove').hidden = !info.folder;
  }

  let editing = null;
  async function refreshRoutines() {
    const list = await stark.routines.list();
    $('routine-list').replaceChildren(...list.map((routine) => item(
      `${routine.name} (${plural(routine.steps.length, 'command')})`,
      [
        ['RUN', () => stark.run(routine.name)],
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

  $('speak').addEventListener('change', (e) => saveSetting('speakReplies', e.target.checked));
  $('follow-up').addEventListener('change', (e) => saveSetting('followUp', e.target.checked));
  $('rate').addEventListener('change', (e) => saveSetting('voiceRate', Number(e.target.value)));
  $('pitch').addEventListener('change', (e) => saveSetting('voicePitch', Number(e.target.value)));
  $('voice').addEventListener('change', (e) => saveSetting('voiceName', e.target.value));
  $('voice-test').addEventListener('click', testVoice);
  $('voice-calm').addEventListener('click', async () => {
    const voice = bestBritishVoice();
    if (voice) await saveSetting('voiceName', voice.name);
    await saveSetting('voiceRate', 0.9);
    await saveSetting('voicePitch', 0.86);
    loadSettings();
  });
  $('voice-reset').addEventListener('click', async () => { await saveSetting('voiceRate', 1); await saveSetting('voicePitch', 1); loadSettings(); });
  $('use-3d').addEventListener('change', (e) => saveSetting('use3D', e.target.checked));
  $('clap').addEventListener('change', (e) => saveSetting('clapEnabled', e.target.checked));
  $('clap-sensitivity').addEventListener('change', (e) => saveSetting('clapSensitivity', e.target.value));
  $('open-at-login').addEventListener('change', async (e) => { e.target.checked = Boolean(await stark.settings.setOpenAtLogin(e.target.checked)); });
  $('chatgpt-sign-in').addEventListener('click', async () => showChatGPT(await stark.chatGPT.signIn()));
  $('chatgpt-cancel').addEventListener('click', async () => showChatGPT(await stark.chatGPT.cancel()));
  $('chatgpt-sign-out').addEventListener('click', async () => showChatGPT(await stark.chatGPT.signOut()));
  $('chatgpt-model').addEventListener('change', async (e) => showChatGPT(await stark.chatGPT.chooseModel(e.target.value)));
  $('chatgpt-usage').addEventListener('click', () => stark.chatGPT.openUsage());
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
  if (synth) synth.addEventListener('voiceschanged', fillVoices);
  stark.chatGPT.onChange(showChatGPT);
  stark.onSetting(({ key, value }) => { settings[key] = value; });

  loadSettings();
  stark.chatGPT.info().then(showChatGPT);
  refreshTimers();
  refreshFiles();
  refreshRoutines();
})();
