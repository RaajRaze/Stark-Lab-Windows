'use strict';

(function () {
  const element = document.getElementById('badge');
  const bars = document.getElementById('bars');
  const title = document.getElementById('title');
  const detail = document.getElementById('detail');
  const more = document.getElementById('more');

  window.badge.onUpdate((update) => {
    const state = update && update.state;
    element.classList.toggle('reply', state === 'speaking');
    element.classList.toggle('clickable', state === 'speaking');
    bars.classList.toggle('thinking', state === 'thinking');
    if (state === 'listening') {
      title.textContent = update.followUp ? 'LISTENING FOR A REPLY' : 'LISTENING';
      detail.textContent = update.transcript ? `“${update.transcript}”` : (update.followUp ? 'Go ahead, or stay quiet to finish.' : 'Speak now. It sends when you pause.');
    } else if (state === 'thinking') {
      title.textContent = 'THINKING';
      detail.textContent = 'Working on it…';
    } else if (state === 'speaking') {
      title.textContent = 'STARK';
      detail.textContent = String(update.reply || ''); // Always text, never HTML.
    }
    // Shown only when the reply needs more than three lines.
    requestAnimationFrame(() => { more.hidden = !(state === 'speaking' && detail.scrollHeight > detail.clientHeight + 1); });
  });

  element.addEventListener('click', () => { if (element.classList.contains('clickable')) window.badge.open(); });
})();
