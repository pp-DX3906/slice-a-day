(() => {
  // The toppings page remains open while its assembly iframe is showing.
  if (window.parent !== window) return;

  const preferenceKey = 'day-by-slice:bgm-enabled';
  const positionKey = 'day-by-slice:bgm-position';
  const audio = new Audio(new URL('cake-bgm.mp3', document.currentScript.src));
  audio.loop = true;
  audio.preload = 'metadata';

  const button = document.createElement('button');
  button.id = 'cake-bgm-toggle';
  button.type = 'button';
  button.setAttribute('aria-label', '背景音乐');
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.45">
    <path d="M3 9h4l5-5v16l-5-5H3zM17 7q6 5 0 10"/>
    <path class="bgm-slash" d="m3 3 18 18"/>
  </svg>`;

  function readPreference() {
    try { return localStorage.getItem(preferenceKey) !== 'off'; }
    catch { return true; }
  }

  let enabled = readPreference();

  function restorePosition() {
    try {
      const position = Number(sessionStorage.getItem(positionKey));
      if (Number.isFinite(position) && position >= 0) {
        audio.currentTime = Number.isFinite(audio.duration) && audio.duration > 0
          ? position % audio.duration : position;
      }
    } catch {}
  }

  function savePosition() {
    if (!audio.currentTime && audio.readyState === 0) return;
    try { sessionStorage.setItem(positionKey, String(audio.currentTime)); }
    catch {}
  }

  function updateButton() {
    button.setAttribute('aria-pressed', String(!audio.paused));
    button.title = audio.paused ? '开启背景音乐' : '关闭背景音乐';
  }

  function start() {
    // Browsers may require a click or key press before allowing audible playback.
    if (enabled && audio.paused) audio.play().catch(updateButton);
  }

  button.addEventListener('click', () => {
    enabled = audio.paused;
    try { localStorage.setItem(preferenceKey, enabled ? 'on' : 'off'); }
    catch {}
    if (enabled) start();
    else {
      audio.pause();
      savePosition();
    }
    updateButton();
  });

  function startOnGesture(event) {
    if (!event.isTrusted || button.contains(event.target)) return;
    if (event.type === 'click' || event.key === 'Enter' || event.key === ' ') start();
  }

  document.addEventListener('click', startOnGesture, true);
  document.addEventListener('keydown', startOnGesture, true);
  audio.addEventListener('play', updateButton);
  audio.addEventListener('pause', updateButton);
  audio.addEventListener('error', updateButton);
  window.addEventListener('pagehide', () => {
    savePosition();
    audio.pause();
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    enabled = readPreference();
    restorePosition();
    start();
  });
  window.addEventListener('storage', event => {
    if (event.key !== preferenceKey) return;
    enabled = readPreference();
    if (!enabled) audio.pause();
  });

  document.body.append(button);
  restorePosition();
  updateButton();
  start();
})();
