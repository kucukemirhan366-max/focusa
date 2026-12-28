(() => {
  'use strict';

  window.Focusa = window.Focusa || {};

  const STORAGE_KEY = 'focusa_v1';
  const DEFAULT_STUDENT_NAME = 'Mordecai & Rigby';

  const subscribers = new Set();

  function pad2(n) {
    return String(Math.floor(Math.max(0, n))).padStart(2, '0');
  }

  function formatDateKey(date) {
    const y = date.getFullYear();
    const m = pad2(date.getMonth() + 1);
    const d = pad2(date.getDate());
    return `${y}-${m}-${d}`;
  }

  function createDefaultState() {
    return {
      studentName: DEFAULT_STUDENT_NAME,
      dailyGoalMinutes: 180,
      soundEnabled: true,
      courses: [],
      dailySeconds: {},
      activeTimer: null,
      breakState: {
        durationMinutes: 10,
        checkedCards: [false, false, false]
      }
    };
  }

  function sanitizeDays(days) {
    if (!Array.isArray(days)) return [];
    const unique = new Set();
    for (const d of days) {
      const num = Number(d);
      if (Number.isInteger(num) && num >= 1 && num <= 7) {
        unique.add(num);
      }
    }
    return Array.from(unique).sort((a, b) => a - b);
  }

  function sanitizeCourse(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : generateId();
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
    if (!name) return null;

    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';
    const targetRaw = Number(raw.targetMinutes);
    const targetMinutes = Number.isFinite(targetRaw)
      ? Math.min(600, Math.max(5, Math.round(targetRaw)))
      : 60;

    const completedSecondsByDate = {};
    if (raw.completedSecondsByDate && typeof raw.completedSecondsByDate === 'object') {
      for (const [k, v] of Object.entries(raw.completedSecondsByDate)) {
        const secs = Math.floor(Number(v));
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && secs > 0) {
          completedSecondsByDate[k] = secs;
        }
      }
    }

    return {
      id,
      name,
      note,
      targetMinutes,
      days: sanitizeDays(raw.days),
      completedSecondsByDate
    };
  }

  function sanitizeBreakState(raw) {
    const fallback = { durationMinutes: 10, checkedCards: [false, false, false] };
    if (!raw || typeof raw !== 'object') return fallback;

    const dur = Number(raw.durationMinutes);
    const durationMinutes = Number.isFinite(dur)
      ? Math.min(60, Math.max(1, Math.round(dur)))
      : 10;

    const cards = Array.isArray(raw.checkedCards)
      ? [0, 1, 2].map((i) => Boolean(raw.checkedCards[i]))
      : [false, false, false];

    return { durationMinutes, checkedCards: cards };
  }

  function loadState() {
    const defaults = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaults;

      const studentName = typeof parsed.studentName === 'string' && parsed.studentName.trim()
        ? parsed.studentName.trim().slice(0, 40)
        : DEFAULT_STUDENT_NAME;

      const goalRaw = Number(parsed.dailyGoalMinutes);
      const dailyGoalMinutes = Number.isFinite(goalRaw)
        ? Math.min(960, Math.max(15, Math.round(goalRaw)))
        : 180;

      const soundEnabled = typeof parsed.soundEnabled === 'boolean'
        ? parsed.soundEnabled
        : true;

      const courses = Array.isArray(parsed.courses)
        ? parsed.courses.map(sanitizeCourse).filter(Boolean)
        : [];

      const dailySeconds = {};
      if (parsed.dailySeconds && typeof parsed.dailySeconds === 'object') {
        for (const [k, v] of Object.entries(parsed.dailySeconds)) {
          const secs = Math.floor(Number(v));
          if (/^\d{4}-\d{2}-\d{2}$/.test(k) && secs > 0) {
            dailySeconds[k] = secs;
          }
        }
      }

      const activeTimer = parsed.activeTimer && typeof parsed.activeTimer === 'object'
        ? parsed.activeTimer
        : null;

      const breakState = sanitizeBreakState(parsed.breakState);

      return {
        studentName,
        dailyGoalMinutes,
        soundEnabled,
        courses,
        dailySeconds,
        activeTimer,
        breakState
      };
    } catch (_err) {
      return defaults;
    }
  }

  let state = loadState();

  function generateId() {
    return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function persistOnly() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore quota / private mode storage errors safely
    }
  }

  function notify() {
    for (const fn of Array.from(subscribers)) {
      try {
        fn(state);
      } catch (err) {
        console.error('Focusa.Storage subscriber error:', err);
      }
    }
  }

  function getTodayKey() {
    return formatDateKey(new Date());
  }

  function getWeekDates() {
    const now = new Date();
    const day = now.getDay(); // 0=Sun, 1=Mon..6=Sat
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday, 12, 0, 0);
    const dates = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      dates.push(formatDateKey(d));
    }
    return dates;
  }

  function getState() {
    return state;
  }

  function save() {
    persistOnly();
    notify();
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  }

  function setStudentName(name) {
    const cleaned = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    state.studentName = cleaned || DEFAULT_STUDENT_NAME;
    save();
    return state.studentName;
  }

  function setDailyGoalMinutes(mins) {
    const num = Math.round(Number(mins));
    const clamped = Number.isFinite(num) ? Math.min(960, Math.max(15, num)) : 180;
    state.dailyGoalMinutes = clamped;
    save();
    return clamped;
  }

  function setSoundEnabled(bool) {
    state.soundEnabled = Boolean(bool);
    save();
    return state.soundEnabled;
  }

  function addCourse({ name, note, targetMinutes, days }) {
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : '';
    if (!cleanName) return null;

    const targetNum = Number(targetMinutes);
    const clampedTarget = Number.isFinite(targetNum)
      ? Math.min(600, Math.max(5, Math.round(targetNum)))
      : 60;

    const course = {
      id: generateId(),
      name: cleanName,
      note: typeof note === 'string' ? note.trim().slice(0, 120) : '',
      targetMinutes: clampedTarget,
      days: sanitizeDays(days),
      completedSecondsByDate: {}
    };

    state.courses.push(course);
    save();
    return course;
  }

  function getCourseById(id) {
    if (!id) return null;
    return state.courses.find((c) => c.id === id) || null;
  }

  function updateCourse(id, patch) {
    const course = getCourseById(id);
    if (!course || !patch || typeof patch !== 'object') return null;

    if (typeof patch.name === 'string') {
      const cleanName = patch.name.trim().slice(0, 60);
      if (cleanName) course.name = cleanName;
    }
    if (typeof patch.note === 'string') {
      course.note = patch.note.trim().slice(0, 120);
    }
    if (patch.targetMinutes !== undefined) {
      const targetNum = Number(patch.targetMinutes);
      if (Number.isFinite(targetNum)) {
        course.targetMinutes = Math.min(600, Math.max(5, Math.round(targetNum)));
      }
    }
    if (patch.days !== undefined) {
      course.days = sanitizeDays(patch.days);
    }

    save();
    return course;
  }

  function deleteCourse(id) {
    const idx = state.courses.findIndex((c) => c.id === id);
    if (idx === -1) return false;

    state.courses.splice(idx, 1);
    if (state.activeTimer && state.activeTimer.courseId === id) {
      state.activeTimer.courseId = null;
    }
    save();
    return true;
  }

  function addStudySeconds(seconds, courseId) {
    const secs = Math.floor(Number(seconds));
    if (!Number.isFinite(secs) || secs < 1) return;

    const today = getTodayKey();
    state.dailySeconds[today] = (Number(state.dailySeconds[today]) || 0) + secs;

    if (courseId) {
      const course = getCourseById(courseId);
      if (course) {
        if (!course.completedSecondsByDate || typeof course.completedSecondsByDate !== 'object') {
          course.completedSecondsByDate = {};
        }
        course.completedSecondsByDate[today] = (Number(course.completedSecondsByDate[today]) || 0) + secs;
      }
    }

    save();
  }

  function getTodayStudySeconds() {
    const today = getTodayKey();
    return Number(state.dailySeconds[today]) || 0;
  }

  function getCourseWeekSeconds(course) {
    if (!course || !course.completedSecondsByDate) return 0;
    const weekDates = getWeekDates();
    let total = 0;
    for (const dateKey of weekDates) {
      total += Number(course.completedSecondsByDate[dateKey]) || 0;
    }
    return total;
  }

  function getCourseTodaySeconds(course) {
    if (!course || !course.completedSecondsByDate) return 0;
    return Number(course.completedSecondsByDate[getTodayKey()]) || 0;
  }

  function getStreakDays() {
    const now = new Date();
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
    const todaySecs = Number(state.dailySeconds[formatDateKey(cursor)]) || 0;

    if (todaySecs < 60) {
      cursor.setDate(cursor.getDate() - 1);
    }

    let streak = 0;
    for (let i = 0; i < 3650; i += 1) {
      const key = formatDateKey(cursor);
      const secs = Number(state.dailySeconds[key]) || 0;
      if (secs >= 60) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    return streak;
  }

  function getWeeklyCourseStats() {
    const totalCourses = state.courses.length;
    if (totalCourses === 0) {
      return { totalCourses: 0, completedCourses: 0, percent: 0 };
    }

    let completedCourses = 0;
    for (const course of state.courses) {
      const weekSecs = getCourseWeekSeconds(course);
      if (weekSecs >= course.targetMinutes * 60) {
        completedCourses += 1;
      }
    }

    const percent = Math.round((completedCourses / totalCourses) * 100);
    return { totalCourses, completedCourses, percent };
  }

  function setActiveTimer(objOrNull, silent = true) {
    state.activeTimer = objOrNull && typeof objOrNull === 'object' ? objOrNull : null;
    if (silent) {
      persistOnly();
    } else {
      save();
    }
    return state.activeTimer;
  }

  function getActiveTimer() {
    return state.activeTimer;
  }

  function setBreakState(patch) {
    if (!patch || typeof patch !== 'object') return state.breakState;
    const merged = {
      ...state.breakState,
      ...patch
    };
    state.breakState = sanitizeBreakState(merged);
    save();
    return state.breakState;
  }

  function getBreakState() {
    return state.breakState;
  }

  function formatDurationShort(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    if (s === 0) return '0 dk';
    if (s < 60) return `${s} sn`;

    const totalMins = Math.floor(s / 60);
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;

    if (hours === 0) return `${mins} dk`;
    return `${hours}s ${pad2(mins)}dk`;
  }

  function formatHMS(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
  }

  function formatMS(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${pad2(mins)}:${pad2(secs)}`;
  }

  window.Focusa.Storage = {
    getTodayKey,
    getWeekDates,
    getState,
    save,
    subscribe,
    setStudentName,
    setDailyGoalMinutes,
    setSoundEnabled,
    addCourse,
    updateCourse,
    deleteCourse,
    getCourseById,
    addStudySeconds,
    getTodayStudySeconds,
    getCourseWeekSeconds,
    getCourseTodaySeconds,
    getStreakDays,
    getWeeklyCourseStats,
    setActiveTimer,
    getActiveTimer,
    setBreakState,
    getBreakState,
    formatDurationShort,
    formatHMS,
    formatMS
  };
})();
