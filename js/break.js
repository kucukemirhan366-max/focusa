(function () {
  'use strict';

  window.Focusa = window.Focusa || {};

  const DEFAULT_DURATION_SECONDS = 5 * 60;
  const RUNTIME_STORAGE_KEY = 'focusa_break_runtime_v1';
  const QUICK_DURATIONS = [5, 10, 15];
  const RING_RADIUS = 94;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  const REFRESHMENT_CARDS = [
    {
      id: 'water',
      index: 0,
      label: 'Bir bardak su iç',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path></svg>`
    },
    {
      id: 'eyes',
      index: 1,
      label: '20 sn uzağa bak',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>`
    },
    {
      id: 'stretch',
      index: 2,
      label: 'Omuzlarını esnet',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"></path></svg>`
    }
  ];

  let rootEl = null;
  let timeEl = null;
  let ringProgressEl = null;

  let rafId = null;
  let tickIntervalId = null;
  let isInitialized = false;
  let isPersisting = false;

  let state = {
    status: 'idle', // 'idle' | 'running' | 'paused' | 'completed'
    durationSeconds: DEFAULT_DURATION_SECONDS,
    accumulatedSeconds: 0,
    startedAtMs: null,
    checkedCards: [false, false, false]
  };

  function getStorage() {
    return window.Focusa.Storage || {};
  }

  function getAudio() {
    return window.Focusa.Audio || {};
  }

  function getApp() {
    return window.Focusa.App || {};
  }

  function playChime(name) {
    const audio = getAudio();
    if (typeof audio.playChime === 'function') {
      audio.playChime(name);
    }
  }

  function showToast(msg) {
    const app = getApp();
    if (typeof app.showToast === 'function') {
      app.showToast(msg);
    }
  }

  function formatMS(totalSec) {
    const storage = getStorage();
    if (typeof storage.formatMS === 'function') {
      return storage.formatMS(totalSec);
    }
    const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function isBreakViewVisible() {
    if (document.hidden) return false;
    const view = document.getElementById('view-break');
    if (!view) return false;
    if (!view.classList.contains('active')) return false;
    return window.getComputedStyle(view).display !== 'none';
  }

  function getElapsedFloatSeconds() {
    if (state.status === 'completed') return state.durationSeconds;
    const base = Math.max(0, Number(state.accumulatedSeconds) || 0);
    if (state.status === 'running' && state.startedAtMs) {
      return base + Math.max(0, (Date.now() - state.startedAtMs) / 1000);
    }
    return base;
  }

  function getRemainingFloatSeconds() {
    return Math.max(0, state.durationSeconds - getElapsedFloatSeconds());
  }

  function persistRuntimeOnly() {
    try {
      localStorage.setItem(
        RUNTIME_STORAGE_KEY,
        JSON.stringify({
          status: state.status,
          durationSeconds: state.durationSeconds,
          accumulatedSeconds: state.accumulatedSeconds,
          startedAtMs: state.startedAtMs
        })
      );
    } catch (_err) {
      // Ignore storage quota/private mode errors
    }
  }

  function persistState(syncBreakStorage = true) {
    persistRuntimeOnly();
    if (!syncBreakStorage) return;

    const storage = getStorage();
    if (typeof storage.setBreakState !== 'function') return;

    isPersisting = true;
    try {
      storage.setBreakState({
        durationMinutes: Math.max(1, Math.min(60, Math.round(state.durationSeconds / 60))),
        checkedCards: [
          Boolean(state.checkedCards[0]),
          Boolean(state.checkedCards[1]),
          Boolean(state.checkedCards[2])
        ]
      });
    } finally {
      isPersisting = false;
    }
  }

  function stopLoops() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (tickIntervalId !== null) {
      clearInterval(tickIntervalId);
      tickIntervalId = null;
    }
  }

  function completeBreak(fromInit = false) {
    stopLoops();
    state.status = 'completed';
    state.accumulatedSeconds = state.durationSeconds;
    state.startedAtMs = null;
    persistState(false);

    if (!fromInit) {
      playChime('breakComplete');
    }
    showToast('Mola bitti! Odaklanmaya hazır olduğunda kum saatine dönebilirsin.');
    render();
  }

  function updateRingAndTime() {
    const remainingFloat = getRemainingFloatSeconds();
    if (state.status === 'running' && remainingFloat <= 0) {
      completeBreak(false);
      return true;
    }

    const displaySeconds =
      state.status === 'completed'
        ? 0
        : state.status === 'idle'
          ? state.durationSeconds
          : Math.ceil(remainingFloat);

    if (timeEl) {
      timeEl.textContent = formatMS(displaySeconds);
    }

    if (ringProgressEl) {
      const progress =
        state.status === 'completed'
          ? 0
          : state.durationSeconds > 0
            ? Math.min(1, Math.max(0, remainingFloat / state.durationSeconds))
            : 0;
      const offset = RING_CIRCUMFERENCE * (1 - progress);
      ringProgressEl.style.strokeDashoffset = String(offset);
    }

    return false;
  }

  function startLoopsIfNeeded() {
    if (state.status !== 'running') {
      stopLoops();
      return;
    }

    if (tickIntervalId === null) {
      tickIntervalId = setInterval(() => {
        if (state.status !== 'running') {
          stopLoops();
          return;
        }
        updateRingAndTime();
      }, 1000);
    }

    if (isBreakViewVisible() && rafId === null) {
      const loop = () => {
        if (state.status !== 'running' || !isBreakViewVisible()) {
          rafId = null;
          return;
        }
        const completed = updateRingAndTime();
        if (completed) {
          rafId = null;
          return;
        }
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    }
  }

  /* ------------------------------------------------------------------------
     Actions
     ------------------------------------------------------------------------ */
  function handleMainToggle() {
    playChime('click');

    if (state.status === 'idle' || state.status === 'completed') {
      state.accumulatedSeconds = 0;
      state.status = 'running';
      state.startedAtMs = Date.now();
      persistState(false);
      render();
      startLoopsIfNeeded();
      return;
    }

    if (state.status === 'running') {
      state.accumulatedSeconds = getElapsedFloatSeconds();
      state.startedAtMs = null;
      state.status = 'paused';
      stopLoops();
      persistState(false);
      render();
      return;
    }

    if (state.status === 'paused') {
      state.status = 'running';
      state.startedAtMs = Date.now();
      persistState(false);
      render();
      startLoopsIfNeeded();
    }
  }

  function handleReset() {
    playChime('click');
    stopLoops();
    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    persistState(false);
    render();
  }

  function handleSelectDuration(minutes) {
    if (state.status === 'running' || state.status === 'paused') return;
    playChime('click');
    const clampedMins = Math.max(1, Math.min(120, Math.round(minutes)));
    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    state.durationSeconds = clampedMins * 60;
    persistState(true);
    render();
  }

  function handleCustomDuration(rawValue) {
    if (state.status === 'running' || state.status === 'paused') return;
    const mins = parseInt(rawValue, 10);
    if (!Number.isFinite(mins) || mins < 1 || mins > 120) {
      showToast('Lütfen 1 ile 120 dakika arasında bir süre girin.');
      return;
    }
    handleSelectDuration(mins);
  }

  function handleToggleCard(index) {
    if (index < 0 || index > 2) return;
    playChime('click');
    state.checkedCards[index] = !state.checkedCards[index];
    persistState(true);
    render();
  }

  /* ------------------------------------------------------------------------
     Render & Hydration
     ------------------------------------------------------------------------ */
  function getRingCopy() {
    switch (state.status) {
      case 'running':
        return {
          status: 'MOLA DEVAM EDİYOR',
          hint: 'Derin nefes al, ekranından biraz uzaklaş',
          btnLabel: 'Duraklat'
        };
      case 'paused':
        return {
          status: 'DURAKLATILDI',
          hint: 'Hazır olduğunda molaya devam edebilirsin',
          btnLabel: 'Devam Et'
        };
      case 'completed':
        return {
          status: 'MOLA TAMAMLANDI',
          hint: 'Zihnin tazelendi, odaklanmaya hazırsın',
          btnLabel: 'Tekrar Başlat'
        };
      default:
        return {
          status: 'DİNLENMEYE HAZIR',
          hint: 'Gözlerini dinlendir, omuzlarını bırak',
          btnLabel: 'Molayı Başlat'
        };
    }
  }

  function render() {
    if (!rootEl) {
      rootEl = document.getElementById('break-root');
    }
    if (!rootEl) return;

    const copy = getRingCopy();
    const durationMins = Math.max(1, Math.round(state.durationSeconds / 60));
    const isLocked = state.status === 'running' || state.status === 'paused';
    const remainingFloat = getRemainingFloatSeconds();
    const displaySeconds =
      state.status === 'completed'
        ? 0
        : state.status === 'idle'
          ? state.durationSeconds
          : Math.ceil(remainingFloat);

    const progress =
      state.status === 'completed'
        ? 0
        : state.durationSeconds > 0
          ? Math.min(1, Math.max(0, remainingFloat / state.durationSeconds))
          : 0;
    const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

    rootEl.innerHTML = `
      <div class="brk-shell">
        <div class="brk-header">
          <div class="brk-badge-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
            </svg>
          </div>
          <div class="brk-title-wrap">
            <h2 class="brk-title">Ferah Mola Alanı</h2>
            <p class="brk-subtitle">Zihnini Dinlendir</p>
          </div>
        </div>

        <div class="brk-ring-stage ${state.status === 'running' ? 'is-running' : ''}" id="brk-ring-stage">
          <svg class="brk-ring-svg" viewBox="0 0 220 220" aria-hidden="true">
            <defs>
              <linearGradient id="brkMintGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#34d399" />
                <stop offset="55%" stop-color="#2dd4bf" />
                <stop offset="100%" stop-color="#22d3ee" />
              </linearGradient>
            </defs>
            <circle class="brk-ring-track" cx="110" cy="110" r="${RING_RADIUS}" />
            <circle
              id="brk-ring-progress"
              class="brk-ring-progress"
              cx="110"
              cy="110"
              r="${RING_RADIUS}"
              stroke-dasharray="${RING_CIRCUMFERENCE}"
              stroke-dashoffset="${dashOffset}"
            />
          </svg>
          <div class="brk-ring-center">
            <div class="brk-ring-status" id="brk-ring-status">${copy.status}</div>
            <div class="brk-ring-time" id="brk-ring-time" aria-live="polite">${formatMS(displaySeconds)}</div>
            <div class="brk-ring-hint" id="brk-ring-hint">${copy.hint}</div>
          </div>
        </div>

        <div class="brk-chips-row">
          ${QUICK_DURATIONS.map(
            (min) => `
            <button
              type="button"
              class="brk-chip ${durationMins === min ? 'active' : ''}"
              data-brk-min="${min}"
              ${isLocked ? 'disabled' : ''}
            >${min} dk</button>
          `
          ).join('')}
        </div>

        <div class="brk-custom-row">
          <input
            type="number"
            id="brk-custom-input"
            class="brk-custom-input"
            min="1"
            max="120"
            placeholder="Özel süre (dk)"
            value="${QUICK_DURATIONS.includes(durationMins) ? '' : durationMins}"
            aria-label="Özel süre dakika"
            ${isLocked ? 'disabled' : ''}
          />
          <button
            type="button"
            id="brk-custom-apply"
            class="brk-custom-btn"
            ${isLocked ? 'disabled' : ''}
          >Süreyi Ayarla</button>
        </div>

        <div class="brk-cards-section">
          <div class="brk-section-label">Mini Ferahlama Kartları</div>
          <div class="brk-cards-list">
            ${REFRESHMENT_CARDS.map((card) => {
              const checked = Boolean(state.checkedCards[card.index]);
              return `
                <button
                  type="button"
                  class="brk-card ${checked ? 'is-checked' : ''}"
                  data-card-index="${card.index}"
                  aria-pressed="${checked}"
                >
                  <span class="brk-card-left">
                    <span class="brk-card-icon">${card.icon}</span>
                    <span class="brk-card-text">${card.label}</span>
                  </span>
                  <span class="brk-card-check" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="brk-controls">
          <button
            type="button"
            id="brk-btn-main"
            class="brk-btn-main ${state.status === 'running' ? 'is-running' : ''}"
          >${copy.btnLabel}</button>
          <button type="button" id="brk-btn-reset" class="brk-btn-reset">Sıfırla</button>
        </div>
      </div>
    `;

    ringProgressEl = document.getElementById('brk-ring-progress');
    timeEl = document.getElementById('brk-ring-time');

    bindEvents();
  }

  function bindEvents() {
    if (!rootEl) return;

    rootEl.querySelectorAll('.brk-chip[data-brk-min]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mins = parseInt(btn.getAttribute('data-brk-min'), 10);
        if (mins > 0) handleSelectDuration(mins);
      });
    });

    const customInput = document.getElementById('brk-custom-input');
    const customBtn = document.getElementById('brk-custom-apply');
    if (customBtn && customInput) {
      customBtn.addEventListener('click', () => {
        handleCustomDuration(customInput.value);
      });
      customInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          handleCustomDuration(customInput.value);
        }
      });
    }

    rootEl.querySelectorAll('.brk-card[data-card-index]').forEach((cardBtn) => {
      cardBtn.addEventListener('click', () => {
        const idx = parseInt(cardBtn.getAttribute('data-card-index'), 10);
        if (!Number.isNaN(idx)) handleToggleCard(idx);
      });
    });

    const mainBtn = document.getElementById('brk-btn-main');
    if (mainBtn) {
      mainBtn.addEventListener('click', handleMainToggle);
    }

    const resetBtn = document.getElementById('brk-btn-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', handleReset);
    }
  }

  function hydrateFromStorage() {
    const storage = getStorage();
    const saved = typeof storage.getBreakState === 'function' ? storage.getBreakState() : null;

    let durationSeconds = DEFAULT_DURATION_SECONDS;
    const checked = [false, false, false];

    if (saved && typeof saved === 'object') {
      if (typeof saved.durationMinutes === 'number' && saved.durationMinutes >= 1) {
        durationSeconds = Math.max(60, Math.min(120 * 60, Math.round(saved.durationMinutes) * 60));
      } else if (typeof saved.durationSeconds === 'number' && saved.durationSeconds >= 60) {
        durationSeconds = Math.max(60, Math.min(120 * 60, saved.durationSeconds));
      }

      if (Array.isArray(saved.checkedCards)) {
        for (let i = 0; i < 3; i += 1) {
          checked[i] = Boolean(saved.checkedCards[i]);
        }
      }
    }

    let runtime = null;
    try {
      const raw = localStorage.getItem(RUNTIME_STORAGE_KEY);
      if (raw) runtime = JSON.parse(raw);
    } catch (_err) {
      runtime = null;
    }

    state = {
      status:
        runtime && ['idle', 'running', 'paused', 'completed'].includes(runtime.status)
          ? runtime.status
          : 'idle',
      durationSeconds:
        runtime && typeof runtime.durationSeconds === 'number' && runtime.durationSeconds >= 60
          ? Math.max(60, Math.min(120 * 60, runtime.durationSeconds))
          : durationSeconds,
      accumulatedSeconds:
        runtime && typeof runtime.accumulatedSeconds === 'number'
          ? Math.max(0, runtime.accumulatedSeconds)
          : 0,
      startedAtMs: runtime && runtime.startedAtMs ? Number(runtime.startedAtMs) : null,
      checkedCards: checked
    };

    if (state.status === 'running' && state.startedAtMs) {
      if (getRemainingFloatSeconds() <= 0) {
        completeBreak(true);
      }
    }
  }

  function onTabActivated() {
    if (!isInitialized) {
      init();
      return;
    }
    if (state.status === 'running') {
      const completed = updateRingAndTime();
      if (!completed) {
        startLoopsIfNeeded();
      }
    } else {
      updateRingAndTime();
    }
  }

  function onStateChange() {
    if (!isInitialized || isPersisting) return;
    const storage = getStorage();
    const saved = typeof storage.getBreakState === 'function' ? storage.getBreakState() : null;
    if (saved && Array.isArray(saved.checkedCards)) {
      state.checkedCards = [0, 1, 2].map((i) => Boolean(saved.checkedCards[i]));
    }
    if (state.status !== 'running') {
      render();
    }
  }

  function init() {
    rootEl = document.getElementById('break-root');
    if (!isInitialized) {
      hydrateFromStorage();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && state.status === 'running') {
          const completed = updateRingAndTime();
          if (!completed) {
            startLoopsIfNeeded();
          }
        }
      });
      isInitialized = true;
    }
    render();
    if (state.status === 'running') {
      startLoopsIfNeeded();
    }
  }

  window.Focusa.Break = {
    init,
    render,
    onTabActivated,
    onShow: onTabActivated,
    onStateChange
  };
})();
