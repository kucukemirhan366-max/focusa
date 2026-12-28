/**
 * Focusa — Study Planner Module
 * Renders the home tab with KPIs, day filters, course cards, and quick actions.
 */
(function (global) {
  'use strict';

  const Focusa = (global.Focusa = global.Focusa || {});

  const DAY_FILTERS = [
    { id: 0, label: 'Tüm Hafta' },
    { id: 1, label: 'Pazartesi' },
    { id: 2, label: 'Salı' },
    { id: 3, label: 'Çarşamba' },
    { id: 4, label: 'Perşembe' },
    { id: 5, label: 'Cuma' },
    { id: 6, label: 'Cumartesi' },
    { id: 7, label: 'Pazar' }
  ];

  const DAY_SHORT = {
    1: 'Pzt',
    2: 'Sal',
    3: 'Çar',
    4: 'Per',
    5: 'Cum',
    6: 'Cmt',
    7: 'Paz'
  };

  let rootEl = null;
  let initialized = false;
  let selectedDay = 0;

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

  function formatDuration(seconds) {
    const { Storage } = getDeps();
    const safeSec = Math.max(0, Number(seconds) || 0);
    if (Storage && typeof Storage.formatDurationShort === 'function') {
      return Storage.formatDurationShort(safeSec);
    }
    const mins = Math.floor(safeSec / 60);
    if (mins < 60) return `${mins} dk`;
    const hours = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hours}s ${rem}d` : `${hours}s`;
  }

  function formatDaysPill(days) {
    if (!Array.isArray(days) || days.length === 0 || days.length >= 7) {
      return 'Her gün';
    }
    const sorted = [...days]
      .map((d) => Number(d))
      .filter((d) => DAY_SHORT[d])
      .sort((a, b) => a - b);

    if (sorted.length === 0 || sorted.length >= 7) {
      return 'Her gün';
    }
    return sorted.map((d) => DAY_SHORT[d]).join(', ');
  }

  function getSoundIconSvg(enabled) {
    if (enabled) {
      return `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
        </svg>
      `;
    }
    return `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
        <line x1="23" y1="9" x2="17" y2="15"></line>
        <line x1="17" y1="9" x2="23" y2="15"></line>
      </svg>
    `;
  }

  function getEmptyBookIconSvg() {
    return `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
        <line x1="9" y1="7" x2="15" y2="7"></line>
        <line x1="9" y1="11" x2="13" y2="11"></line>
      </svg>
    `;
  }

  function renderCourseCard(course) {
    const { Storage } = getDeps();
    const courseId = String(course.id || '');
    const title = course.name || course.title || 'İsimsiz Ders';
    const note = course.note ? String(course.note).trim() : '';
    const targetMinutes = Math.max(1, Number(course.targetMinutes) || 60);
    const weekSeconds =
      Storage && typeof Storage.getCourseWeekSeconds === 'function'
        ? Number(Storage.getCourseWeekSeconds(course)) || 0
        : 0;
    const targetSeconds = targetMinutes * 60;
    const progressPct = Math.min(100, Math.max(0, Math.round((weekSeconds / targetSeconds) * 100)));
    const isDone = weekSeconds >= targetSeconds;
    const daysLabel = formatDaysPill(course.days);

    return `
      <article class="planner-course-card" data-course-id="${escapeText(courseId)}">
        <div class="planner-course-top">
          <div class="planner-course-info">
            <h3 class="planner-course-name">${escapeText(title)}</h3>
            ${note ? `<p class="planner-course-note">${escapeText(note)}</p>` : ''}
          </div>
          <div class="planner-course-actions">
            <button
              type="button"
              class="planner-course-edit-btn"
              data-planner-action="edit-course"
              data-course-id="${escapeText(courseId)}"
              aria-label="${escapeText(title)} dersini düzenle"
            >✎</button>
            <button
              type="button"
              class="planner-course-start-btn"
              data-planner-action="start-course"
              data-course-id="${escapeText(courseId)}"
            >▶ Başlat</button>
          </div>
        </div>

        <div class="planner-course-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPct}">
          <div class="planner-course-progress-fill ${isDone ? 'is-done' : ''}" style="width: ${progressPct}%"></div>
        </div>

        <div class="planner-course-meta">
          <span class="planner-course-duration">${escapeText(formatDuration(weekSeconds))} / ${targetMinutes} dk</span>
          <span class="planner-course-days-pill">${escapeText(daysLabel)}</span>
        </div>
      </article>
    `;
  }

  function renderCoursesArea(courses, filteredCourses) {
    if (courses.length === 0) {
      return `
        <div class="planner-empty-card">
          <div class="planner-empty-icon">${getEmptyBookIconSvg()}</div>
          <h3 class="planner-empty-title">Henüz ders eklemedin</h3>
          <p class="planner-empty-desc">Kendi derslerini ve hedeflerini ekleyerek hemen çalışmaya başlayabilirsin.</p>
          <button type="button" class="planner-primary-btn" data-planner-action="add-course">
            + İlk Dersini Ekle
          </button>
        </div>
      `;
    }

    if (filteredCourses.length === 0) {
      return `
        <div class="planner-empty-card planner-empty-card--compact">
          <p class="planner-empty-desc">Bu güne planlanmış ders yok.</p>
          <button type="button" class="planner-primary-btn" data-planner-action="add-course">
            + Ders Ekle
          </button>
        </div>
      `;
    }

    return `
      <div class="planner-courses-list">
        ${filteredCourses.map(renderCourseCard).join('')}
      </div>
    `;
  }

  function render() {
    if (!rootEl) {
      rootEl = document.getElementById('planner-root');
      if (!rootEl) return;
    }

    const prevStrip = rootEl.querySelector('.planner-day-strip');
    const prevStripScroll = prevStrip ? prevStrip.scrollLeft : 0;

    const { Storage, Hourglass } = getDeps();
    const state = Storage && typeof Storage.getState === 'function' ? Storage.getState() : {};
    const courses = Array.isArray(state.courses) ? state.courses : [];
    const studentName = (state.studentName && String(state.studentName).trim()) || 'Öğrenci';
    const soundEnabled = state.soundEnabled !== false;
    const dailyGoalMinutes = Math.max(1, Number(state.dailyGoalMinutes) || 120);

    const streakDays =
      Storage && typeof Storage.getStreakDays === 'function' ? Number(Storage.getStreakDays()) || 0 : 0;

    const savedToday =
      Storage && typeof Storage.getTodayStudySeconds === 'function' ? Number(Storage.getTodayStudySeconds()) || 0 : 0;
    const liveExtra =
      Hourglass && typeof Hourglass.getLiveExtraSeconds === 'function' ? Number(Hourglass.getLiveExtraSeconds()) || 0 : 0;
    const todaySeconds = Math.max(0, savedToday + liveExtra);

    const weeklyStats =
      Storage && typeof Storage.getWeeklyCourseStats === 'function'
        ? Storage.getWeeklyCourseStats() || {}
        : {};
    const statsPercent = Math.max(0, Math.min(100, Math.round(Number(weeklyStats.percent) || 0)));
    const completedCourses = Number(weeklyStats.completedCourses) || 0;
    const totalCourses = Number(weeklyStats.totalCourses) ?? courses.length;

    const filteredCourses =
      selectedDay === 0
        ? courses
        : courses.filter(
            (course) => !Array.isArray(course.days) || course.days.length === 0 || course.days.includes(selectedDay)
          );

    const dayChipsHtml = DAY_FILTERS.map((day) => {
      const isActive = day.id === selectedDay;
      return `
        <button
          type="button"
          class="planner-day-chip ${isActive ? 'is-active' : ''}"
          data-planner-action="select-day"
          data-day-id="${day.id}"
          aria-pressed="${isActive ? 'true' : 'false'}"
        >${escapeText(day.label)}</button>
      `;
    }).join('');

    const showFloatingAdd = courses.length > 0 && filteredCourses.length > 0;
    const activeDayObj = DAY_FILTERS.find((d) => d.id === selectedDay) || DAY_FILTERS[0];

    rootEl.innerHTML = `
      <div class="planner-screen">
        <header class="planner-header">
          <div class="planner-brand">
            <div class="planner-logo-wrap">
              <img class="planner-logo" src="assets/icon-192.png" alt="Focusa" width="38" height="38" />
            </div>
            <div class="planner-brand-text">
              <h1 class="planner-title">Focusa</h1>
              <p class="planner-subtitle">Haftalık Ders Programı</p>
            </div>
          </div>

          <button
            type="button"
            class="planner-sound-btn ${soundEnabled ? '' : 'is-muted'}"
            data-planner-action="toggle-sound"
            aria-label="${soundEnabled ? 'Sesi kapat' : 'Sesi aç'}"
            aria-pressed="${soundEnabled ? 'true' : 'false'}"
          >
            ${getSoundIconSvg(soundEnabled)}
          </button>
        </header>

        <div class="planner-pills-row">
          <span class="planner-streak-pill" title="Günlük çalışma serisi">
            🔥 ${streakDays} Gün Seri
          </span>
          <button
            type="button"
            class="focusa-pill-btn"
            data-planner-action="edit-name"
            aria-label="Öğrenci adını düzenle"
          >
            <span class="focusa-pill-text">Öğrenci: ${escapeText(studentName)}</span>
            <span class="pill-edit-icon" aria-hidden="true">✎</span>
          </button>
        </div>

        <section class="planner-kpi-grid" aria-label="Haftalık ve günlük özet">
          <div class="planner-kpi-card">
            <span class="planner-kpi-label">Haftalık</span>
            <span class="planner-kpi-value planner-kpi-value--purple">%${statsPercent}</span>
            <span class="planner-kpi-sub">(${completedCourses}/${totalCourses} Ders)</span>
          </div>

          <div class="planner-kpi-card">
            <span class="planner-kpi-label">Bugünkü Süre</span>
            <span class="planner-kpi-value planner-kpi-value--cyan">${escapeText(formatDuration(todaySeconds))}</span>
            <span class="planner-kpi-sub">Toplam odak</span>
          </div>

          <button
            type="button"
            class="planner-kpi-card planner-kpi-card--interactive"
            data-planner-action="edit-goal"
            aria-label="Günlük hedefi düzenle"
          >
            <span class="planner-kpi-label">
              <span>Günlük Hedef</span>
              <span class="planner-kpi-edit" aria-hidden="true">✎</span>
            </span>
            <span class="planner-kpi-value">${escapeText(formatDuration(dailyGoalMinutes * 60))}</span>
            <span class="planner-kpi-sub">Düzenle</span>
          </button>
        </section>

        <nav class="planner-day-strip" aria-label="Gün filtresi">
          ${dayChipsHtml}
        </nav>

        <section aria-label="Dersler">
          <div class="planner-section-head" style="margin-bottom: 10px;">
            <h2 class="planner-section-title">${escapeText(activeDayObj.label)} Dersleri</h2>
            <span class="planner-section-count">${filteredCourses.length} ders</span>
          </div>
          ${renderCoursesArea(courses, filteredCourses)}
        </section>

        ${
          showFloatingAdd
            ? `
          <div class="planner-fab-dock">
            <button type="button" class="planner-fab-btn" data-planner-action="add-course">
              + Ders Ekle
            </button>
          </div>
        `
            : ''
        }
      </div>
    `;

    const nextStrip = rootEl.querySelector('.planner-day-strip');
    if (nextStrip && prevStripScroll > 0) {
      nextStrip.scrollLeft = prevStripScroll;
    }
  }

  function handleAction(actionEl) {
    const action = actionEl.getAttribute('data-planner-action');
    const { Storage, Audio, App } = getDeps();

    if (action === 'toggle-sound') {
      const state = Storage && typeof Storage.getState === 'function' ? Storage.getState() : {};
      const nextEnabled = !(state.soundEnabled !== false);
      if (Storage && typeof Storage.setSoundEnabled === 'function') {
        Storage.setSoundEnabled(nextEnabled);
      }
      if (nextEnabled && Audio && typeof Audio.playChime === 'function') {
        Audio.playChime('click');
      }
      if (App && typeof App.showToast === 'function') {
        App.showToast(nextEnabled ? 'Ses efektleri açıldı' : 'Ses efektleri kapatıldı');
      }
      return;
    }

    if (action === 'edit-name') {
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.openNameModal === 'function') App.openNameModal();
      return;
    }

    if (action === 'edit-goal') {
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.openGoalModal === 'function') App.openGoalModal();
      return;
    }

    if (action === 'select-day') {
      const nextDay = Number(actionEl.getAttribute('data-day-id')) || 0;
      if (nextDay !== selectedDay) {
        selectedDay = nextDay;
        if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
        render();
      }
      return;
    }

    if (action === 'add-course') {
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.openCourseModal === 'function') App.openCourseModal(null);
      return;
    }

    if (action === 'edit-course') {
      const courseId = actionEl.getAttribute('data-course-id');
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.openCourseModal === 'function') App.openCourseModal(courseId);
      return;
    }

    if (action === 'start-course') {
      const courseId = actionEl.getAttribute('data-course-id');
      if (Audio && typeof Audio.playChime === 'function') Audio.playChime('click');
      if (App && typeof App.startCourseTimer === 'function') App.startCourseTimer(courseId);
    }
  }

  function bindEvents() {
    if (!rootEl) return;

    rootEl.addEventListener('click', function (event) {
      const actionEl = event.target.closest('[data-planner-action]');
      if (!actionEl || !rootEl.contains(actionEl)) return;
      handleAction(actionEl);
    });
  }

  function init() {
    rootEl = document.getElementById('planner-root');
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

  Focusa.Planner = {
    init,
    render,
    onTabActivated
  };
})(window);
