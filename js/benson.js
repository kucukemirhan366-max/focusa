/**
 * Focusa — Benson Room Module
 * Purely derives Benson's mood and anger meter from today's study progress.
 */
(function (global) {
  'use strict';

  const Focusa = (global.Focusa = global.Focusa || {});

  const QUOTES = {
    angry: [
      'HEMEN DERSİN BAŞINA GEÇ YOKSA KOVULDUN!!',
      '{NAME}!! ŞAKA MI BU?! DERHAL KUM SAATİNİ BAŞLAT!!',
      '{TIME} İLE Mİ HEDEF TUTTURACAKSIN {NAME}?! BENİ ÇILDIRTMA!!',
      'KUM SAATİ BOŞ DURDUKÇA TANSİYONUM FIRLIYOR! DERSE OTUR!!'
    ],
    tense: [
      '{TIME} Mİ?! {NAME} RESMEN KAYTARIYORSUN! DERS ÇALIŞTIĞINI GÖRMEDİM!',
      'BU KADAR {TIME} YETMEZ! OTUR ŞU MASAYA YOKSA KOVULURSUN!',
      '{NAME}, GÜN BİTİYOR VE HALA YARIDAYIZ! BİRAZ HIZLAN!',
      'PARK İŞLERİ BEKLEMEZ {NAME}! ŞU SÜREYİ HEMEN TOPARLA!'
    ],
    calm: [
      '{TIME} ÇALIŞTIN, SAKİN BIRAKMA! BÖYLE DEVAM ET YOKSA KOVULURSUN!',
      'HEY {NAME}! {TIME} FENA DEĞİL... AMA HEDEFE TAM ULAŞMADAN RAHATLAMA!',
      'İŞTE BU {NAME}! {TIME} GÖRÜNCE BİRAZ OLSUN RAHATLADIM.',
      'GÜZEL GİDİYORSUN {NAME}, BUGÜN KOVULMUYORSUN... ŞİMDİLİK!'
    ]
  };

  let rootEl = null;
  let initialized = false;
  let currentMood = null;
  let quoteIndexByMood = { angry: 0, tense: 0, calm: 0 };
  let lastSnapshot = null;

  function getDeps() {
    return {
      Storage: Focusa.Storage,
      Audio: Focusa.Audio,
      App: Focusa.App,
      Hourglass: Focusa.Hourglass
    };
  }

  function escapeText(value) {
    const app = Focusa.App;
    if (app && typeof app.escapeHtml === 'function') {
      return app.escapeHtml(String(value ?? ''));
    }
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(num, min, max) {
    return Math.min(max, Math.max(min, num));
  }

  function getPixelFaceSvg(mood) {
    if (mood === 'angry') {
      return `
        <svg class="benson-pixel-face" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="12" height="12" fill="#ef4444" />
          <rect x="1" y="4" width="1" height="8" fill="#ef4444" />
          <rect x="14" y="4" width="1" height="8" fill="#ef4444" />
          <rect x="4" y="1" width="8" height="1" fill="#ef4444" />
          <rect x="4" y="14" width="8" height="1" fill="#ef4444" />
          <rect x="3" y="4" width="3" height="1" fill="#450a0a" />
          <rect x="10" y="4" width="3" height="1" fill="#450a0a" />
          <rect x="5" y="5" width="2" height="2" fill="#fef2f2" />
          <rect x="9" y="5" width="2" height="2" fill="#fef2f2" />
          <rect x="6" y="6" width="1" height="1" fill="#1f2937" />
          <rect x="9" y="6" width="1" height="1" fill="#1f2937" />
          <rect x="4" y="10" width="8" height="2" fill="#450a0a" />
          <rect x="5" y="10" width="2" height="1" fill="#ffffff" />
          <rect x="9" y="10" width="2" height="1" fill="#ffffff" />
        </svg>
      `;
    }
    if (mood === 'tense') {
      return `
        <svg class="benson-pixel-face" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="12" height="12" fill="#f59e0b" />
          <rect x="1" y="4" width="1" height="8" fill="#f59e0b" />
          <rect x="14" y="4" width="1" height="8" fill="#f59e0b" />
          <rect x="4" y="1" width="8" height="1" fill="#f59e0b" />
          <rect x="4" y="14" width="8" height="1" fill="#f59e0b" />
          <rect x="4" y="5" width="3" height="1" fill="#451a03" />
          <rect x="9" y="5" width="3" height="1" fill="#451a03" />
          <rect x="4" y="6" width="2" height="2" fill="#fffbeb" />
          <rect x="10" y="6" width="2" height="2" fill="#fffbeb" />
          <rect x="5" y="7" width="1" height="1" fill="#1f2937" />
          <rect x="10" y="7" width="1" height="1" fill="#1f2937" />
          <rect x="5" y="11" width="6" height="1" fill="#451a03" />
        </svg>
      `;
    }
    return `
      <svg class="benson-pixel-face" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="2" y="2" width="12" height="12" fill="#34d399" />
        <rect x="1" y="4" width="1" height="8" fill="#34d399" />
        <rect x="14" y="4" width="1" height="8" fill="#34d399" />
        <rect x="4" y="1" width="8" height="1" fill="#34d399" />
        <rect x="4" y="14" width="8" height="1" fill="#34d399" />
        <rect x="4" y="5" width="2" height="2" fill="#064e3b" />
        <rect x="10" y="5" width="2" height="2" fill="#064e3b" />
        <rect x="4" y="10" width="1" height="1" fill="#064e3b" />
        <rect x="11" y="10" width="1" height="1" fill="#064e3b" />
        <rect x="5" y="11" width="6" height="1" fill="#064e3b" />
      </svg>
    `;
  }

  function computeMoodState() {
    const { Storage, Hourglass } = getDeps();
    const state = Storage && typeof Storage.getState === 'function' ? Storage.getState() : {};
    const savedToday = Storage && typeof Storage.getTodayStudySeconds === 'function' ? Storage.getTodayStudySeconds() : 0;
    const liveExtra = Hourglass && typeof Hourglass.getLiveExtraSeconds === 'function' ? Hourglass.getLiveExtraSeconds() : 0;
    const totalTodaySeconds = Math.max(0, (Number(savedToday) || 0) + (Number(liveExtra) || 0));

    const dailyGoalMinutes = Number(state.dailyGoalMinutes) || 120;
    const goalSeconds = Math.max(1, dailyGoalMinutes * 60);
    const ratio = totalTodaySeconds / goalSeconds;
    const formattedTime =
      Storage && typeof Storage.formatDurationShort === 'function'
        ? Storage.formatDurationShort(totalTodaySeconds)
        : `${Math.floor(totalTodaySeconds / 60)} dk`;

    const rawName = (state.studentName && String(state.studentName).trim()) || 'Öğrenci';

    let mood;
    let badgeText;
    let imageSrc;
    let anger;
    let summaryText;
    let ctaText;

    if (ratio < 0.15) {
      mood = 'angry';
      badgeText = '🔥 ÇOK SİNİRLİ!';
      imageSrc = 'assets/benson-angry.png';
      anger = totalTodaySeconds === 0
        ? 100
        : clamp(Math.round(85 + (1 - Math.min(1, ratio / 0.15)) * 15), 85, 100);
      summaryText = totalTodaySeconds === 0 ? 'Hiç çalışmadın!' : `Hedef %${Math.round(ratio * 100)} • Çok az!`;
      ctaText = "BENSON'I SAKİNLEŞTİR & ÇALIŞ";
    } else if (ratio < 0.6) {
      mood = 'tense';
      badgeText = '⚠ GERGİN';
      imageSrc = 'assets/benson-tense.png';
      anger = clamp(Math.round(75 - ((ratio - 0.15) / 0.45) * 35), 40, 75);
      summaryText = `Çalışma yetersiz! • Hedef %${Math.round(ratio * 100)}`;
      ctaText = 'HEMEN DERSE BAŞLA';
    } else {
      mood = 'calm';
      badgeText = '✓ SAKİN';
      imageSrc = 'assets/benson-calm.png';
      anger = ratio >= 1 ? 0 : clamp(Math.round(25 - ((ratio - 0.6) / 0.4) * 25), 0, 25);
      summaryText = `Hedef %${Math.min(999, Math.round(ratio * 100))}${ratio >= 1 ? ' • Hedef Tamam!' : ''}`;
      ctaText = 'ÇALIŞMAYA DEVAM ET';
    }

    if (currentMood !== mood) {
      currentMood = mood;
      quoteIndexByMood[mood] = 0;
    }

    const pool = QUOTES[mood];
    const qIdx = (quoteIndexByMood[mood] || 0) % pool.length;
    const upperTime = formattedTime.toLocaleUpperCase('tr-TR');
    const upperName = rawName.toLocaleUpperCase('tr-TR');
    const rawQuote = pool[qIdx]
      .replace(/\{TIME\}/g, escapeText(upperTime))
      .replace(/\{NAME\}/g, escapeText(upperName));

    return {
      mood,
      badgeText,
      imageSrc,
      anger,
      activeSegments: clamp(Math.round(anger / 10), 0, 10),
      summaryText,
      ctaText,
      formattedTime,
      studentName: rawName,
      quoteHtml: rawQuote
    };
  }

  function renderBubbleSparks(mood) {
    if (mood !== 'angry') return '';
    return `
      <svg class="benson-bubble-spark benson-bubble-spark--tl" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M13 2L4 14h6l-1 8 11-13h-6z" />
      </svg>
      <svg class="benson-bubble-spark benson-bubble-spark--tr" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M13 2L4 14h6l-1 8 11-13h-6z" />
      </svg>
    `;
  }

  function render() {
    if (!rootEl) {
      rootEl = document.getElementById('benson-root');
      if (!rootEl) return;
    }

    const snap = computeMoodState();
    lastSnapshot = snap;
    const moodClass = `is-${snap.mood}`;

    const segmentsHtml = Array.from({ length: 10 }, (_, idx) => {
      const isActive = idx < snap.activeSegments;
      return `<span class="anger-segment ${isActive ? `active ${moodClass}` : ''}"></span>`;
    }).join('');

    rootEl.innerHTML = `
      <div class="benson-screen">
        <header class="benson-topbar">
          <h2 class="benson-heading">Focusa • Benson Odası</h2>
          <span class="benson-mood-badge ${moodClass}">${escapeText(snap.badgeText)}</span>
        </header>

        <div
          class="benson-stage"
          data-mood="${snap.mood}"
          data-benson-action="cycle-quote"
          role="button"
          tabindex="0"
          aria-label="Benson konuşma balonunu değiştir"
        >
          <button type="button" class="benson-stage-student-pill" data-benson-action="edit-name" aria-label="Öğrenci adını düzenle">
            <span class="focusa-pill-text">Öğrenci: ${escapeText(snap.studentName)}</span>
            <span class="pill-edit-icon" aria-hidden="true">✎</span>
          </button>
          <div class="benson-bubble-zone">
            <div class="benson-bubble" id="benson-speech-bubble">
              ${renderBubbleSparks(snap.mood)}
              <span class="benson-bubble-text">${snap.quoteHtml}</span>
              <span class="benson-bubble-tail" aria-hidden="true"></span>
            </div>
          </div>
          <img
            class="benson-img"
            src="${snap.imageSrc}"
            alt="Benson (${escapeText(snap.badgeText)})"
            decoding="async"
          />
        </div>

        <div class="benson-card">
          <div class="benson-summary-strip">
            <span class="benson-summary-today">BUGÜN: ${escapeText(snap.formattedTime)}</span>
            <span class="benson-summary-status ${moodClass}">• ${escapeText(snap.summaryText)}</span>
          </div>

          <div class="benson-meter-wrap">
            <div class="benson-meter-head">
              <span class="benson-meter-label">ÖFKE BARI: %${snap.anger}</span>
              ${getPixelFaceSvg(snap.mood)}
            </div>
            <div class="anger-segments" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${snap.anger}" aria-label="Benson öfke seviyesi">
              ${segmentsHtml}
            </div>
          </div>

          <button type="button" class="benson-cta-btn ${moodClass}" data-benson-action="go-timer">
            ${escapeText(snap.ctaText)}
          </button>
        </div>

        <p class="benson-whisper">Benson sadece günlük çalışma sürene bakar, cihazını yormaz.</p>
      </div>
    `;
  }

  function cycleQuote() {
    const { Audio } = getDeps();
    const snap = lastSnapshot || computeMoodState();
    const pool = QUOTES[snap.mood] || QUOTES.angry;
    quoteIndexByMood[snap.mood] = ((quoteIndexByMood[snap.mood] || 0) + 1) % pool.length;

    const refreshed = computeMoodState();
    lastSnapshot = refreshed;

    const bubbleEl = rootEl ? rootEl.querySelector('#benson-speech-bubble') : null;
    const textEl = bubbleEl ? bubbleEl.querySelector('.benson-bubble-text') : null;

    if (bubbleEl && textEl) {
      textEl.innerHTML = refreshed.quoteHtml;
      bubbleEl.classList.remove('is-popping');
      void bubbleEl.offsetWidth;
      bubbleEl.classList.add('is-popping');
    } else {
      render();
    }

    if (Audio && typeof Audio.playChime === 'function') {
      Audio.playChime('click');
    }
  }

  function handleAction(action) {
    const { App, Audio } = getDeps();
    if (action === 'edit-name') {
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.openNameModal === 'function') App.openNameModal();
      return;
    }
    if (action === 'cycle-quote') {
      cycleQuote();
      return;
    }
    if (action === 'go-timer') {
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.navigate === 'function') App.navigate('timer');
    }
  }

  function bindEvents() {
    if (!rootEl) return;

    rootEl.addEventListener('click', function (event) {
      const target = event.target.closest('[data-benson-action]');
      if (!target || !rootEl.contains(target)) return;
      handleAction(target.getAttribute('data-benson-action'));
    });

    rootEl.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const stage = event.target.closest('.benson-stage[data-benson-action="cycle-quote"]');
      if (!stage || !rootEl.contains(stage)) return;
      event.preventDefault();
      handleAction('cycle-quote');
    });
  }

  function init() {
    rootEl = document.getElementById('benson-root');
    if (!rootEl) return;
    if (!initialized) {
      bindEvents();
      initialized = true;
    }
    render();
  }

  function onTabActivated() {
    render();
  }

  Focusa.Benson = {
    init,
    render,
    onTabActivated
  };
})(window);
