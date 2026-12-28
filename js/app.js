(() => {
  'use strict';

  window.Focusa = window.Focusa || {};

  const VALID_TABS = new Set(['home', 'benson', 'timer', 'break']);
  let currentTab = 'home';
  let initialized = false;

  function getEl(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, durationMs = 2800) {
    const container = getEl('toast-container');
    if (!container || !message) return;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = String(message);
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add('show');
    });

    const hideDelay = Math.max(800, Number(durationMs) || 2800);
    window.setTimeout(() => {
      toast.classList.remove('show');
      window.setTimeout(() => {
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
      }, 220);
    }, hideDelay);
  }

  function getCurrentTab() {
    return currentTab;
  }

  function navigate(tabId) {
    const target = VALID_TABS.has(tabId) ? tabId : 'home';
    currentTab = target;
    document.body.dataset.tab = target;

    const viewMap = {
      home: 'view-home',
      benson: 'view-benson',
      timer: 'view-timer',
      break: 'view-break'
    };

    document.querySelectorAll('.view').forEach((el) => {
      const isActive = el.id === viewMap[target];
      el.classList.toggle('active', isActive);
    });

    document.querySelectorAll('.bottom-nav .nav-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === target;
      btn.classList.toggle('active', isActive);
      if (isActive) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    if (target === 'home') {
      window.Focusa.Planner?.render?.();
    } else if (target === 'benson') {
      window.Focusa.Benson?.render?.();
    } else if (target === 'timer') {
      window.Focusa.Hourglass?.onShow?.();
    } else if (target === 'break') {
      window.Focusa.Break?.onShow?.();
    }
  }

  function startCourseTimer(courseId) {
    navigate('timer');
    window.Focusa.Hourglass?.loadCourse?.(courseId);
  }

  function openBreakFromTimer() {
    navigate('break');
  }

  function openModalElement(modalEl, focusEl) {
    if (!modalEl) return;
    closeAllModals();
    modalEl.classList.add('open');
    modalEl.setAttribute('aria-hidden', 'false');
    if (focusEl) {
      window.setTimeout(() => {
        try {
          focusEl.focus();
          if (typeof focusEl.select === 'function' && focusEl.type === 'text') {
            focusEl.select();
          }
        } catch (_err) {
          // Ignore focus errors
        }
      }, 40);
    }
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop.open').forEach((modal) => {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    });
  }

  function openNameModal() {
    const Storage = window.Focusa.Storage;
    const modal = getEl('modal-name');
    const input = getEl('student-name-input');
    if (input && Storage) {
      input.value = Storage.getState().studentName || '';
    }
    openModalElement(modal, input);
  }

  function syncGoalChips(totalMinutes) {
    document.querySelectorAll('.goal-chip').forEach((chip) => {
      const chipMins = Number(chip.dataset.minutes);
      chip.classList.toggle('active', chipMins === totalMinutes);
    });
  }

  function openGoalModal() {
    const Storage = window.Focusa.Storage;
    const modal = getEl('modal-goal');
    const hoursInput = getEl('goal-hours');
    const minsInput = getEl('goal-minutes');

    const total = Storage ? Storage.getState().dailyGoalMinutes : 180;
    if (hoursInput) hoursInput.value = String(Math.floor(total / 60));
    if (minsInput) minsInput.value = String(total % 60);
    syncGoalChips(total);

    openModalElement(modal, hoursInput);
  }

  function openCourseModal(courseIdOrNull) {
    const Storage = window.Focusa.Storage;
    const modal = getEl('modal-course');
    const titleEl = getEl('modal-course-title');
    const idInput = getEl('course-id');
    const nameInput = getEl('course-name');
    const noteInput = getEl('course-note');
    const targetInput = getEl('course-target');
    const deleteBtn = getEl('btn-delete-course');
    const dayChecks = document.querySelectorAll('input[name="course-days"]');

    const course = courseIdOrNull && Storage ? Storage.getCourseById(courseIdOrNull) : null;

    if (course) {
      if (titleEl) titleEl.textContent = 'Dersi Düzenle';
      if (idInput) idInput.value = course.id;
      if (nameInput) nameInput.value = course.name || '';
      if (noteInput) noteInput.value = course.note || '';
      if (targetInput) targetInput.value = String(course.targetMinutes || 60);
      const daySet = new Set(Array.isArray(course.days) ? course.days : []);
      dayChecks.forEach((cb) => {
        cb.checked = daySet.has(Number(cb.value));
      });
      if (deleteBtn) deleteBtn.classList.remove('hidden');
    } else {
      if (titleEl) titleEl.textContent = 'Ders Ekle';
      if (idInput) idInput.value = '';
      if (nameInput) nameInput.value = '';
      if (noteInput) noteInput.value = '';
      if (targetInput) targetInput.value = '60';
      dayChecks.forEach((cb) => {
        cb.checked = false;
      });
      if (deleteBtn) deleteBtn.classList.add('hidden');
    }

    openModalElement(modal, nameInput);
  }

  function bindNavigation() {
    const nav = document.querySelector('.bottom-nav');
    if (!nav) return;

    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-btn[data-tab]');
      if (!btn) return;
      const tab = btn.dataset.tab;
      if (tab !== currentTab) {
        window.Focusa.Audio?.playChime?.('click');
      }
      navigate(tab);
    });
  }

  function bindModals() {
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          closeAllModals();
        }
      });
    });

    document.querySelectorAll('[data-modal-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeAllModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const hasOpen = document.querySelector('.modal-backdrop.open');
        if (hasOpen) {
          closeAllModals();
        }
      }
    });

    // Course Form
    const courseForm = getEl('form-course');
    if (courseForm) {
      courseForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const Storage = window.Focusa.Storage;
        if (!Storage) return;

        const id = (getEl('course-id')?.value || '').trim();
        const name = (getEl('course-name')?.value || '').trim();
        const note = (getEl('course-note')?.value || '').trim();
        const targetRaw = Number(getEl('course-target')?.value);
        const targetMinutes = Number.isFinite(targetRaw)
          ? Math.min(600, Math.max(5, Math.round(targetRaw)))
          : 60;

        if (!name) {
          showToast('Lütfen ders adı girin.');
          getEl('course-name')?.focus();
          return;
        }

        const days = Array.from(document.querySelectorAll('input[name="course-days"]:checked'))
          .map((cb) => Number(cb.value))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);

        if (id) {
          Storage.updateCourse(id, { name, note, targetMinutes, days });
          showToast('Ders güncellendi.');
        } else {
          Storage.addCourse({ name, note, targetMinutes, days });
          showToast('Yeni ders eklendi.');
        }

        window.Focusa.Audio?.playChime?.('click');
        closeAllModals();
      });
    }

    const deleteCourseBtn = getEl('btn-delete-course');
    if (deleteCourseBtn) {
      deleteCourseBtn.addEventListener('click', () => {
        const Storage = window.Focusa.Storage;
        const id = (getEl('course-id')?.value || '').trim();
        if (!Storage || !id) return;

        if (Storage.deleteCourse(id)) {
          window.Focusa.Audio?.playChime?.('click');
          closeAllModals();
          showToast('Ders silindi.');
        }
      });
    }

    // Goal Form
    const hoursInput = getEl('goal-hours');
    const minsInput = getEl('goal-minutes');

    function readGoalTotal() {
      const h = Math.max(0, Math.min(16, Math.floor(Number(hoursInput?.value) || 0)));
      const m = Math.max(0, Math.min(59, Math.floor(Number(minsInput?.value) || 0)));
      return h * 60 + m;
    }

    if (hoursInput) {
      hoursInput.addEventListener('input', () => syncGoalChips(readGoalTotal()));
    }
    if (minsInput) {
      minsInput.addEventListener('input', () => syncGoalChips(readGoalTotal()));
    }

    document.querySelectorAll('.goal-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const total = Number(chip.dataset.minutes) || 180;
        if (hoursInput) hoursInput.value = String(Math.floor(total / 60));
        if (minsInput) minsInput.value = String(total % 60);
        syncGoalChips(total);
        window.Focusa.Audio?.playChime?.('click');
      });
    });

    const goalForm = getEl('form-goal');
    if (goalForm) {
      goalForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const Storage = window.Focusa.Storage;
        if (!Storage) return;

        const rawTotal = readGoalTotal();
        const saved = Storage.setDailyGoalMinutes(rawTotal);
        window.Focusa.Audio?.playChime?.('click');
        closeAllModals();
        showToast(`Günlük hedef ${Storage.formatDurationShort(saved * 60)} olarak ayarlandı.`);
      });
    }

    // Name Form
    const nameForm = getEl('form-name');
    if (nameForm) {
      nameForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const Storage = window.Focusa.Storage;
        if (!Storage) return;

        const rawName = (getEl('student-name-input')?.value || '').trim();
        Storage.setStudentName(rawName);
        window.Focusa.Audio?.playChime?.('click');
        closeAllModals();
        showToast('Öğrenci adı güncellendi.');
      });
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // Ignore SW registration failures silently
        });
      });
    }
  }

  function init() {
    if (initialized) return;
    initialized = true;

    bindNavigation();
    bindModals();
    registerServiceWorker();

    try {
      window.Focusa.Planner?.init?.();
    } catch (err) {
      console.error('Planner init error:', err);
    }

    try {
      window.Focusa.Benson?.init?.();
    } catch (err) {
      console.error('Benson init error:', err);
    }

    try {
      window.Focusa.Hourglass?.init?.();
    } catch (err) {
      console.error('Hourglass init error:', err);
    }

    try {
      window.Focusa.Break?.init?.();
    } catch (err) {
      console.error('Break init error:', err);
    }

    if (window.Focusa.Storage?.subscribe) {
      window.Focusa.Storage.subscribe(() => {
        window.Focusa.Planner?.render?.();
        window.Focusa.Benson?.render?.();
        window.Focusa.Hourglass?.onStateChange?.();
        window.Focusa.Break?.onStateChange?.();
      });
    }

    navigate(currentTab);
  }

  window.Focusa.App = {
    init,
    navigate,
    getCurrentTab,
    startCourseTimer,
    openBreakFromTimer,
    openNameModal,
    openGoalModal,
    openCourseModal,
    closeAllModals,
    showToast,
    escapeHtml
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
