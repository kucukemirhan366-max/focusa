(function () {
  'use strict';

  window.Focusa = window.Focusa || {};

  const CYCLE_SECONDS = 3600; // 60 minutes per hourglass cycle in free mode
  const DEFAULT_TARGET_SECONDS = 25 * 60;
  const QUICK_PRESETS = [25, 45, 60, 120];
  const CANVAS_W = 280;
  const CANVAS_H = 330;

  let rootEl = null;
  let canvasEl = null;
  let ctx = null;
  let canvasWrapEl = null;
  let timeDisplayEl = null;
  let subDisplayEl = null;
  let cycleBadgeEl = null;
  let finishBtnEl = null;
  let pauseBtnEl = null;
  let footerTotalEl = null;
  let stageEl = null;

  let rafId = null;
  let tickIntervalId = null;
  let flipTimeoutId = null;
  let isInitialized = false;
  let showCustomInputs = false;

  // Deterministic pseudo-random helper for consistent crystal sand grain sparkle patterns
  function seededRand(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  // 300 pre-seeded crystal sand grains for upper bulb (clustered naturally toward lit surface)
  const sandGrainsTop = Array.from({ length: 300 }, (_, i) => ({
    nx: (seededRand(i * 3.17 + 1.1) * 2 - 1) * 0.94,
    ny: Math.pow(seededRand(i * 7.31 + 2.3), 1.35),
    r: 0.45 + seededRand(i * 5.73 + 3.7) * 1.15,
    a: 0.28 + seededRand(i * 11.91 + 4.1) * 0.68,
    kind: seededRand(i * 13.37 + 5.9)
  }));

  // 300 pre-seeded crystal sand grains for lower two-tone pyramid cone
  const sandGrainsBot = Array.from({ length: 300 }, (_, i) => ({
    nx: (seededRand(i * 4.73 + 91.2) * 2 - 1) * 0.95,
    ny: seededRand(i * 6.19 + 92.7),
    r: 0.45 + seededRand(i * 8.33 + 93.4) * 1.15,
    a: 0.26 + seededRand(i * 9.77 + 94.1) * 0.68,
    kind: seededRand(i * 17.13 + 95.8)
  }));

  // 68 falling luminous crystal grains + splash sparks (reused each frame, zero GC churn)
  const particles = Array.from({ length: 68 }, (_, i) => ({
    y: 165 + seededRand(i * 2.13 + 11) * 125,
    vy: 82 + (i % 9) * 14,
    spread: seededRand(i * 19.31 + 41.2) * 2 - 1,
    size: 0.55 + (i % 4) * 0.34,
    alpha: 0.36 + (i % 5) * 0.14,
    phase: i * 0.79,
    isSplash: i >= 56
  }));

  let state = createDefaultState();

  function createDefaultState() {
    return {
      mode: 'free', // 'free' | 'timed'
      status: 'idle', // 'idle' | 'running' | 'paused' | 'completed'
      accumulatedSeconds: 0,
      startedAtMs: null,
      targetSeconds: DEFAULT_TARGET_SECONDS,
      courseId: null,
      lastCycleIndex: 0
    };
  }

  function getStorage() {
    return window.Focusa.Storage || {};
  }

  function getAudio() {
    return window.Focusa.Audio || {};
  }

  function getApp() {
    return window.Focusa.App || {};
  }

  function escapeHtml(str) {
    const app = getApp();
    if (typeof app.escapeHtml === 'function') {
      return app.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatHMS(totalSec) {
    const storage = getStorage();
    if (typeof storage.formatHMS === 'function') {
      return storage.formatHMS(totalSec);
    }
    const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  }

  function formatDurationShort(totalSec) {
    const storage = getStorage();
    if (typeof storage.formatDurationShort === 'function') {
      return storage.formatDurationShort(totalSec);
    }
    const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h} sa ${m} dk`;
    if (m > 0) return `${m} dk ${s} sn`;
    return `${s} sn`;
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

  function getElapsedFloatSeconds() {
    if (state.status === 'completed') return 0;
    const base = Math.max(0, Number(state.accumulatedSeconds) || 0);
    if (state.status === 'running' && state.startedAtMs) {
      return base + Math.max(0, (Date.now() - state.startedAtMs) / 1000);
    }
    return base;
  }

  function getLiveExtraSeconds() {
    if (state.status === 'completed') return 0;
    return Math.max(0, Math.floor(getElapsedFloatSeconds()));
  }

  function persistState(clearWhenIdle = false) {
    const storage = getStorage();
    if (typeof storage.setActiveTimer !== 'function') return;
    if (clearWhenIdle && state.status === 'idle' && state.accumulatedSeconds === 0 && !state.courseId && state.mode === 'free') {
      storage.setActiveTimer(null, true);
      return;
    }
    storage.setActiveTimer(
      {
        mode: state.mode,
        status: state.status,
        accumulatedSeconds: state.accumulatedSeconds,
        startedAtMs: state.startedAtMs,
        targetSeconds: state.targetSeconds,
        courseId: state.courseId,
        lastCycleIndex: state.lastCycleIndex
      },
      true
    );
  }

  function clearActiveTimerStorage() {
    const storage = getStorage();
    if (typeof storage.setActiveTimer === 'function') {
      storage.setActiveTimer(null, true);
    }
  }

  function isTimerViewVisible() {
    if (document.hidden) return false;
    const view = document.getElementById('view-timer');
    if (!view) return false;
    if (!view.classList.contains('active')) return false;
    return window.getComputedStyle(view).display !== 'none';
  }

  function getCourseTodaySeconds(course) {
    if (!course) return 0;
    const storage = getStorage();
    if (typeof storage.getCourseTodaySeconds === 'function') {
      return Math.max(0, Number(storage.getCourseTodaySeconds(course)) || 0);
    }
    if (course.completedSecondsByDate && typeof storage.getTodayKey === 'function') {
      return Math.max(0, Number(course.completedSecondsByDate[storage.getTodayKey()]) || 0);
    }
    return 0;
  }

  function getAttachedCourse() {
    if (!state.courseId) return null;
    const storage = getStorage();
    if (typeof storage.getCourseById === 'function') {
      return storage.getCourseById(state.courseId) || null;
    }
    return null;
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

  function triggerFlipAnimation() {
    if (!canvasWrapEl) return;
    canvasWrapEl.classList.remove('flipping');
    // Force reflow so rapid consecutive flips restart cleanly
    void canvasWrapEl.offsetWidth;
    canvasWrapEl.classList.add('flipping');
    if (flipTimeoutId) clearTimeout(flipTimeoutId);
    flipTimeoutId = setTimeout(() => {
      if (canvasWrapEl) canvasWrapEl.classList.remove('flipping');
      flipTimeoutId = null;
    }, 920);
  }

  function completeTimedSession(fromInit = false) {
    const storage = getStorage();
    const elapsedToSave = Math.max(1, Math.round(state.targetSeconds));

    stopLoops();
    if (typeof storage.addStudySeconds === 'function') {
      storage.addStudySeconds(elapsedToSave, state.courseId || null);
    }
    clearActiveTimerStorage();

    state.status = 'completed';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;

    if (!fromInit) {
      playChime('studyComplete');
    }
    showToast('Harika! Süreli çalışma tamamlandı ve kaydedildi.');
    render();
  }

  function checkRunningMilestones() {
    if (state.status !== 'running') return false;
    const elapsedFloat = getElapsedFloatSeconds();

    if (state.mode === 'timed') {
      if (elapsedFloat >= state.targetSeconds) {
        completeTimedSession(false);
        return true;
      }
    } else {
      const currentCycle = Math.floor(elapsedFloat / CYCLE_SECONDS);
      if (currentCycle > state.lastCycleIndex) {
        state.lastCycleIndex = currentCycle;
        persistState();
        triggerFlipAnimation();
        playChime('hourFlip');
        if (cycleBadgeEl) {
          cycleBadgeEl.textContent = `${currentCycle + 1}. Saat`;
          cycleBadgeEl.classList.toggle('hg-cycle-badge--hidden', currentCycle < 1);
        }
      }
    }
    return false;
  }

  function updateDynamicDisplays() {
    const elapsedFloat = getElapsedFloatSeconds();
    const unsavedInt = getLiveExtraSeconds();

    if (timeDisplayEl) {
      if (state.mode === 'timed') {
        if (state.status === 'completed') {
          timeDisplayEl.textContent = formatHMS(0);
        } else {
          const remainingSec = Math.max(0, state.targetSeconds - elapsedFloat);
          timeDisplayEl.textContent = formatHMS(Math.ceil(remainingSec));
        }
      } else {
        timeDisplayEl.textContent = formatHMS(Math.floor(elapsedFloat));
      }
    }

    if (subDisplayEl) {
      if (state.mode === 'timed') {
        const mins = Math.round(state.targetSeconds / 60);
        subDisplayEl.textContent = state.status === 'completed' ? 'TAMAMLANDI' : `HEDEF ${mins} DK`;
      } else {
        subDisplayEl.textContent = `DÖNGÜ ${state.lastCycleIndex + 1}`;
      }
    }

    if (cycleBadgeEl && state.mode === 'free') {
      cycleBadgeEl.textContent = `${state.lastCycleIndex + 1}. Saat`;
      cycleBadgeEl.classList.toggle('hg-cycle-badge--hidden', state.lastCycleIndex < 1);
    }

    if (finishBtnEl) {
      finishBtnEl.disabled = unsavedInt < 1;
    }

    if (footerTotalEl) {
      const storage = getStorage();
      const baseToday = typeof storage.getTodayStudySeconds === 'function' ? storage.getTodayStudySeconds() : 0;
      const totalWithLive = Math.max(0, Number(baseToday) || 0) + unsavedInt;
      footerTotalEl.textContent = formatDurationShort(totalWithLive);
    }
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
        const completed = checkRunningMilestones();
        if (!completed) {
          updateDynamicDisplays();
        }
      }, 1000);
    }

    if (isTimerViewVisible() && rafId === null) {
      let lastFrameMs = performance.now();
      const loop = (nowMs) => {
        if (state.status !== 'running' || !isTimerViewVisible()) {
          rafId = null;
          return;
        }
        const dt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
        lastFrameMs = nowMs;

        const completed = checkRunningMilestones();
        if (completed) {
          rafId = null;
          return;
        }
        updateDynamicDisplays();
        drawHourglassFrame(dt, nowMs);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    }
  }

  /* ------------------------------------------------------------------------
     High-DPI HTML5 Canvas Neon Cyan-Teal Glass Hourglass Renderer
     ------------------------------------------------------------------------ */
  function computeFillLevels() {
    const elapsedFloat = getElapsedFloatSeconds();
    if (state.mode === 'timed') {
      if (state.status === 'completed') {
        return { upperFill: 0, lowerFill: 1 };
      }
      const prog = state.targetSeconds > 0 ? Math.min(1, Math.max(0, elapsedFloat / state.targetSeconds)) : 1;
      return { upperFill: 1 - prog, lowerFill: prog };
    }
    const cycleElapsed = elapsedFloat % CYCLE_SECONDS;
    const prog = Math.min(1, Math.max(0, cycleElapsed / CYCLE_SECONDS));
    return { upperFill: 1 - prog, lowerFill: prog };
  }

  function traceGlassSilhouette(c, inset = 0) {
    const cx = CANVAS_W / 2;
    const topY = 36 + inset;
    const botY = 294 - inset;
    const waistY = 165;
    const neckW = Math.max(5.5, 11.5 - inset * 0.65);
    const shoulderX = 76 - inset;
    const bellyX = 88 - inset;

    c.beginPath();
    c.moveTo(cx - shoulderX, topY);
    c.lineTo(cx + shoulderX, topY);
    // Upper right sculptural bulb -> waist
    c.bezierCurveTo(
      cx + bellyX, topY + 26,
      cx + bellyX * 0.98, waistY - 46,
      cx + neckW, waistY
    );
    // Lower right waist -> sculptural bulb
    c.bezierCurveTo(
      cx + bellyX * 0.98, waistY + 46,
      cx + bellyX, botY - 26,
      cx + shoulderX, botY
    );
    c.lineTo(cx - shoulderX, botY);
    // Lower left sculptural bulb -> waist
    c.bezierCurveTo(
      cx - bellyX, botY - 26,
      cx - bellyX * 0.98, waistY + 46,
      cx - neckW, waistY
    );
    // Upper left waist -> sculptural bulb
    c.bezierCurveTo(
      cx - bellyX * 0.98, waistY - 46,
      cx - bellyX, topY + 26,
      cx - shoulderX, topY
    );
    c.closePath();
  }

  function traceTopInnerChamber(c) {
    const cx = CANVAS_W / 2;
    const topY = 41;
    const waistY = 162;
    const neckW = 5.5;
    const bellyX = 80;

    c.beginPath();
    c.moveTo(cx - 70, topY);
    c.lineTo(cx + 70, topY);
    c.bezierCurveTo(cx + bellyX, topY + 24, cx + bellyX * 0.96, waistY - 42, cx + neckW, waistY);
    c.lineTo(cx - neckW, waistY);
    c.bezierCurveTo(cx - bellyX * 0.96, waistY - 42, cx - bellyX, topY + 24, cx - 70, topY);
    c.closePath();
  }

  function traceBottomInnerChamber(c) {
    const cx = CANVAS_W / 2;
    const waistY = 168;
    const botY = 289;
    const neckW = 5.5;
    const bellyX = 80;

    c.beginPath();
    c.moveTo(cx - neckW, waistY);
    c.lineTo(cx + neckW, waistY);
    c.bezierCurveTo(cx + bellyX * 0.96, waistY + 42, cx + bellyX, botY - 24, cx + 70, botY);
    c.ellipse(cx, botY, 70, 10.5, 0, 0, Math.PI, false);
    c.bezierCurveTo(cx - bellyX, botY - 24, cx - bellyX * 0.96, waistY + 42, cx - neckW, waistY);
    c.closePath();
  }

  function drawGlassDisc(c, cy, rx, ry, thickness, isTop) {
    const cx = CANVAS_W / 2;

    c.save();
    // Soft radiant cyan floor halo beneath bottom glass plinth
    if (!isTop) {
      const floorGlow = c.createRadialGradient(cx, cy + 12, 12, cx, cy + 12, rx * 1.24);
      floorGlow.addColorStop(0, 'rgba(69, 214, 224, 0.34)');
      floorGlow.addColorStop(0.55, 'rgba(28, 126, 152, 0.14)');
      floorGlow.addColorStop(1, 'rgba(9, 15, 27, 0)');
      c.fillStyle = floorGlow;
      c.beginPath();
      c.ellipse(cx, cy + 14, rx * 1.24, ry * 2.4, 0, 0, Math.PI * 2);
      c.fill();
    }

    // Thick architectural cylindrical glass plinth skirt
    const topEdgeY = isTop ? cy - thickness : cy;
    const botEdgeY = isTop ? cy : cy + thickness;
    const skirtGrad = c.createLinearGradient(cx - rx, cy, cx + rx, cy);
    skirtGrad.addColorStop(0, '#193b4f');
    skirtGrad.addColorStop(0.12, '#3a677e');
    skirtGrad.addColorStop(0.28, '#1a384a');
    skirtGrad.addColorStop(0.5, '#2b677e');
    skirtGrad.addColorStop(0.72, '#1a384a');
    skirtGrad.addColorStop(0.88, '#3a677e');
    skirtGrad.addColorStop(1, '#193b4f');

    c.beginPath();
    c.ellipse(cx, botEdgeY, rx, ry, 0, 0, Math.PI, false);
    c.lineTo(cx - rx, topEdgeY);
    c.ellipse(cx, topEdgeY, rx, ry, 0, Math.PI, 0, true);
    c.closePath();
    c.fillStyle = skirtGrad;
    c.fill();

    // Vertical glossy side bevel glints on the cylindrical glass wall
    c.save();
    c.clip();
    c.fillStyle = 'rgba(184, 242, 255, 0.24)';
    c.fillRect(cx - rx * 0.82, topEdgeY - ry, rx * 0.12, thickness + ry * 2);
    c.fillRect(cx + rx * 0.7, topEdgeY - ry, rx * 0.12, thickness + ry * 2);
    c.fillStyle = 'rgba(184, 242, 255, 0.14)';
    c.fillRect(cx - rx * 0.18, topEdgeY - ry, rx * 0.36, thickness + ry * 2);
    c.restore();

    // Frosted dark teal inner disc face
    const faceGrad = c.createRadialGradient(cx, topEdgeY, 6, cx, topEdgeY, rx);
    faceGrad.addColorStop(0, 'rgba(37, 112, 135, 0.42)');
    faceGrad.addColorStop(0.68, 'rgba(13, 30, 44, 0.86)');
    faceGrad.addColorStop(1, 'rgba(58, 134, 158, 0.56)');
    c.beginPath();
    c.ellipse(cx, topEdgeY, rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = faceGrad;
    c.fill();

    // Crisp icy-cyan outer elliptical rims
    c.lineWidth = 1.6;
    c.strokeStyle = 'rgba(148, 228, 244, 0.84)';
    c.beginPath();
    c.ellipse(cx, topEdgeY, rx, ry, 0, 0, Math.PI * 2);
    c.stroke();

    c.lineWidth = 1.4;
    c.strokeStyle = 'rgba(116, 212, 232, 0.68)';
    c.beginPath();
    c.ellipse(cx, botEdgeY, rx, ry, 0, 0, Math.PI, false);
    c.stroke();

    // Side vertical glass edge strokes
    c.beginPath();
    c.moveTo(cx - rx, topEdgeY);
    c.lineTo(cx - rx, botEdgeY);
    c.moveTo(cx + rx, topEdgeY);
    c.lineTo(cx + rx, botEdgeY);
    c.strokeStyle = 'rgba(148, 228, 244, 0.72)';
    c.lineWidth = 1.3;
    c.stroke();

    // Inner recessed bulb seat ring
    c.lineWidth = 1.05;
    c.strokeStyle = 'rgba(184, 242, 255, 0.36)';
    c.beginPath();
    c.ellipse(cx, isTop ? cy - thickness + 1 : cy + 1, rx * 0.81, ry * 0.76, 0, 0, Math.PI * 2);
    c.stroke();

    // Razor-bright icy front lip highlight
    c.strokeStyle = 'rgba(220, 252, 255, 0.85)';
    c.lineWidth = 1.8;
    c.lineCap = 'round';
    c.beginPath();
    c.ellipse(cx, (isTop ? topEdgeY : botEdgeY) + 0.3, rx * 0.56, ry * 0.92, 0, Math.PI * 0.14, Math.PI * 0.86, false);
    c.stroke();
    c.restore();
  }

  function drawHourglassFrame(dt = 0, nowMs = performance.now()) {
    if (!canvasEl || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(CANVAS_W * dpr);
    const targetH = Math.round(CANVAS_H * dpr);
    if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
      canvasEl.width = targetW;
      canvasEl.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    const cx = CANVAS_W / 2;
    const isRunning = state.status === 'running';
    const { upperFill, lowerFill } = computeFillLevels();

    // 1. Bottom architectural 3D glass plinth (behind lower bulb)
    drawGlassDisc(ctx, 290, 92, 13, 16, false);

    // 2. Translucent smoke-glass bulb volume + soft 3D cheek gradients
    ctx.save();
    traceGlassSilhouette(ctx, 0);
    const glassBody = ctx.createLinearGradient(cx - 88, 36, cx + 88, 294);
    glassBody.addColorStop(0, 'rgba(72, 178, 198, 0.28)');
    glassBody.addColorStop(0.18, 'rgba(22, 54, 74, 0.28)');
    glassBody.addColorStop(0.5, 'rgba(8, 20, 34, 0.44)');
    glassBody.addColorStop(0.82, 'rgba(22, 54, 74, 0.28)');
    glassBody.addColorStop(1, 'rgba(72, 178, 198, 0.28)');
    ctx.fillStyle = glassBody;
    ctx.fill();
    ctx.restore();

    // 3. Sculpted 3D Upper Sand Volume (wavy saddle surface + central funnel + 300 crystal grains)
    if (upperFill > 0.002) {
      ctx.save();
      traceTopInnerChamber(ctx);
      ctx.clip();

      const topFullY = 66;
      const topEmptyY = 162;
      const adjustedFill = Math.pow(upperFill, 0.8);
      const surfaceY = topEmptyY - adjustedFill * (topEmptyY - topFullY);
      const sandHeight = Math.max(6, topEmptyY - surfaceY);
      const widthFrac = Math.min(1, Math.pow(sandHeight / (topEmptyY - topFullY), 0.5));
      const surfRx = Math.max(14, 73 * widthFrac);
      const surfRy = Math.max(4, 15 * widthFrac);
      const dip = (isRunning ? 10 : 5) * widthFrac;

      // Deep shaded crystal teal body
      const topSandGrad = ctx.createLinearGradient(cx - surfRx, surfaceY, cx + surfRx, topEmptyY);
      topSandGrad.addColorStop(0, '#45c7bd');
      topSandGrad.addColorStop(0.28, '#25989b');
      topSandGrad.addColorStop(0.58, '#17758a');
      topSandGrad.addColorStop(0.85, '#135d74');
      topSandGrad.addColorStop(1, '#2f8fa1');

      ctx.beginPath();
      ctx.moveTo(cx - surfRx - 4, surfaceY);
      // Wavy saddle crest dropping toward funnel center
      ctx.bezierCurveTo(
        cx - surfRx * 0.45, surfaceY + dip * 0.95,
        cx + surfRx * 0.45, surfaceY + dip * 0.95,
        cx + surfRx + 4, surfaceY
      );
      ctx.bezierCurveTo(cx + surfRx, surfaceY + sandHeight * 0.48, cx + 16, topEmptyY - 12, cx + 5.5, topEmptyY + 2);
      ctx.lineTo(cx - 5.5, topEmptyY + 2);
      ctx.bezierCurveTo(cx - 16, topEmptyY - 12, cx - surfRx, surfaceY + sandHeight * 0.48, cx - surfRx - 4, surfaceY);
      ctx.closePath();
      ctx.fillStyle = topSandGrad;
      ctx.fill();

      // Sunlit upper sand surface bowl (bright mint outer rim + deep teal funnel)
      const bowlGrad = ctx.createRadialGradient(cx, surfaceY + dip * 0.15, 2, cx, surfaceY, surfRx);
      bowlGrad.addColorStop(0, isRunning ? '#147788' : '#2fb0b0');
      bowlGrad.addColorStop(0.45, '#45c7bd');
      bowlGrad.addColorStop(0.82, '#71efe3');
      bowlGrad.addColorStop(1, '#25989b');

      ctx.beginPath();
      ctx.ellipse(cx, surfaceY - 1, surfRx, surfRy, 0, 0, Math.PI * 2);
      ctx.fillStyle = bowlGrad;
      ctx.fill();

      // Luminous front wave crest highlight
      ctx.strokeStyle = 'rgba(186, 255, 248, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - surfRx * 0.94, surfaceY + 1);
      ctx.bezierCurveTo(cx - surfRx * 0.35, surfaceY + surfRy * 0.92, cx + surfRx * 0.12, surfaceY - 2, cx + surfRx * 0.94, surfaceY + 1);
      ctx.stroke();

      // 300 sparkling crystal sand grains inside upper bulb
      for (let i = 0; i < sandGrainsTop.length; i++) {
        const g = sandGrainsTop[i];
        const gy = surfaceY - surfRy * 0.35 + g.ny * (sandHeight + surfRy * 0.35);
        const rowFrac = Math.max(0.1, (topEmptyY - gy) / Math.max(1, sandHeight));
        const gx = cx + g.nx * surfRx * Math.pow(rowFrac, 0.56);
        if (g.kind > 0.68) {
          ctx.fillStyle = `rgba(220, 255, 252, ${g.a * 0.95})`;
        } else if (g.kind > 0.32) {
          ctx.fillStyle = `rgba(113, 239, 227, ${g.a * 0.82})`;
        } else {
          ctx.fillStyle = `rgba(12, 74, 90, ${g.a * 0.58})`;
        }
        ctx.beginPath();
        ctx.arc(gx, gy, g.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. Lower 3D Two-Tone Triangular Sand Pyramid (bright left slope, shaded right slope)
    const botBaseY = 290;
    const visualLower = lowerFill <= 0.002 ? 0 : Math.min(1, Math.max(0.08, lowerFill));
    const coneH = visualLower > 0 ? 18 + Math.pow(visualLower, 0.72) * 86 : 0;
    const moundPeakY = Math.max(188, botBaseY - coneH);
    const moundSpread = visualLower > 0 ? Math.min(72, 26 + Math.pow(visualLower, 0.55) * 48) : 0;

    if (visualLower > 0) {
      ctx.save();
      traceBottomInnerChamber(ctx);
      ctx.clip();

      // Radiant aqua caustic glow onto bottom glass plate
      const caustic = ctx.createRadialGradient(cx, botBaseY - 4, 6, cx, botBaseY - 4, moundSpread * 1.12);
      caustic.addColorStop(0, 'rgba(113, 239, 227, 0.36)');
      caustic.addColorStop(1, 'rgba(20, 80, 102, 0)');
      ctx.fillStyle = caustic;
      ctx.beginPath();
      ctx.ellipse(cx, botBaseY - 2, moundSpread * 1.12, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Left sunlit slope (#71EFE3 -> #3CC2B8)
      const leftSlopeGrad = ctx.createLinearGradient(cx - moundSpread, botBaseY, cx, moundPeakY);
      leftSlopeGrad.addColorStop(0, '#2a8f9a');
      leftSlopeGrad.addColorStop(0.55, '#45c7bd');
      leftSlopeGrad.addColorStop(1, '#9cfbf0');
      ctx.beginPath();
      ctx.moveTo(cx, moundPeakY);
      ctx.quadraticCurveTo(cx - moundSpread * 0.42, botBaseY - coneH * 0.25, cx - moundSpread, botBaseY + 2);
      ctx.lineTo(cx, botBaseY + 8);
      ctx.closePath();
      ctx.fillStyle = leftSlopeGrad;
      ctx.fill();

      // Right shaded slope (#2A788F -> #145066)
      const rightSlopeGrad = ctx.createLinearGradient(cx, moundPeakY, cx + moundSpread, botBaseY);
      rightSlopeGrad.addColorStop(0, '#4bbec2');
      rightSlopeGrad.addColorStop(0.42, '#2a788f');
      rightSlopeGrad.addColorStop(1, '#144f65');
      ctx.beginPath();
      ctx.moveTo(cx, moundPeakY);
      ctx.quadraticCurveTo(cx + moundSpread * 0.42, botBaseY - coneH * 0.25, cx + moundSpread, botBaseY + 2);
      ctx.lineTo(cx, botBaseY + 8);
      ctx.closePath();
      ctx.fillStyle = rightSlopeGrad;
      ctx.fill();

      // Bright ridge highlight along pyramid peak
      const crownGlow = ctx.createRadialGradient(cx, moundPeakY + 4, 1, cx, moundPeakY + 4, 26);
      crownGlow.addColorStop(0, isRunning ? 'rgba(232, 255, 253, 0.92)' : 'rgba(178, 253, 255, 0.52)');
      crownGlow.addColorStop(0.5, 'rgba(113, 239, 227, 0.28)');
      crownGlow.addColorStop(1, 'rgba(113, 239, 227, 0)');
      ctx.fillStyle = crownGlow;
      ctx.beginPath();
      ctx.arc(cx, moundPeakY + 4, 26, 0, Math.PI * 2);
      ctx.fill();

      // 300 shimmering crystal sand grains dusted across both pyramid slopes
      for (let i = 0; i < sandGrainsBot.length; i++) {
        const g = sandGrainsBot[i];
        const gy = moundPeakY + 2 + g.ny * (coneH + 2);
        const coneHalfW = Math.max(2, g.ny * moundSpread);
        const gx = cx + g.nx * coneHalfW;
        if (gy > botBaseY + 6) continue;
        const onLeft = gx < cx;
        if (g.kind > 0.65) {
          ctx.fillStyle = `rgba(225, 255, 253, ${g.a * (onLeft ? 0.95 : 0.62)})`;
        } else if (g.kind > 0.3) {
          ctx.fillStyle = `rgba(113, 239, 227, ${g.a * (onLeft ? 0.85 : 0.5)})`;
        } else {
          ctx.fillStyle = `rgba(12, 62, 78, ${g.a * (onLeft ? 0.38 : 0.72)})`;
        }
        ctx.beginPath();
        ctx.arc(gx, gy, g.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Luminous Misty Falling Sand Stream & Peak Splash Sparkles
    if (isRunning && upperFill > 0.002) {
      ctx.save();
      traceBottomInnerChamber(ctx);
      ctx.clip();

      const streamTop = 162;
      const streamBottom = Math.max(streamTop + 14, visualLower > 0 ? moundPeakY + 3 : botBaseY - 2);

      // Soft misty cyan column around stream
      const mistGrad = ctx.createLinearGradient(0, streamTop, 0, streamBottom);
      mistGrad.addColorStop(0, 'rgba(113, 239, 227, 0.24)');
      mistGrad.addColorStop(0.5, 'rgba(113, 239, 227, 0.14)');
      mistGrad.addColorStop(1, 'rgba(178, 253, 255, 0.32)');
      ctx.fillStyle = mistGrad;
      ctx.fillRect(cx - 5, streamTop, 10, streamBottom - streamTop);

      // Razor-thin glowing stream core
      ctx.shadowColor = 'rgba(113, 239, 227, 0.95)';
      ctx.shadowBlur = 10;
      const coreGrad = ctx.createLinearGradient(0, streamTop, 0, streamBottom);
      coreGrad.addColorStop(0, 'rgba(232, 255, 253, 0.92)');
      coreGrad.addColorStop(0.5, 'rgba(113, 239, 227, 0.72)');
      coreGrad.addColorStop(1, 'rgba(232, 255, 253, 0.95)');
      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, streamTop);
      ctx.lineTo(cx, streamBottom);
      ctx.stroke();

      // 68 falling grains + peak splash flecks
      const stepDt = dt > 0 ? dt : 0.016;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.y += p.vy * stepDt;
        if (p.isSplash) {
          const cycle = ((nowMs * 0.0028 + p.phase) % 1);
          const sx = cx + p.spread * (6 + cycle * 26);
          const sy = streamBottom - Math.sin(cycle * Math.PI) * 16 + cycle * 12;
          ctx.fillStyle = `rgba(218, 255, 252, ${p.alpha * (1 - cycle) * 0.95})`;
          ctx.beginPath();
          ctx.arc(sx, sy, p.size * 0.9, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        if (p.y >= streamBottom + 2 || p.y < streamTop) {
          p.y = streamTop + seededRand(nowMs * 0.01 + i) * 10;
        }
        const t = Math.max(0, Math.min(1, (p.y - streamTop) / Math.max(12, streamBottom - streamTop)));
        const fan = 1.5 + t * t * 18;
        const px = cx + p.spread * fan + Math.sin(nowMs * 0.005 + p.phase) * 0.8;
        ctx.fillStyle = `rgba(220, 255, 252, ${p.alpha * (0.48 + (1 - t * 0.3) * 0.52)})`;
        ctx.beginPath();
        ctx.arc(px, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6. Double-Walled Sculptural Crystal Glass Bulbs & Soft Milky Reflections
    ctx.save();
    // Outer Fresnel rim bloom
    traceGlassSilhouette(ctx, 0);
    ctx.shadowColor = isRunning ? 'rgba(69, 214, 224, 0.62)' : 'rgba(56, 189, 216, 0.36)';
    ctx.shadowBlur = isRunning ? 18 : 12;
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = isRunning ? 'rgba(178, 246, 255, 0.88)' : 'rgba(148, 228, 244, 0.68)';
    ctx.stroke();

    // Inner glass wall line (shows glass thickness)
    ctx.shadowBlur = 0;
    traceGlassSilhouette(ctx, 4.5);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(207, 250, 254, 0.34)';
    ctx.stroke();

    // Wide feathered milky-cyan glass-cheek glow left & right
    ctx.lineCap = 'round';
    const drawCheek = (side, alpha, width) => {
      ctx.beginPath();
      ctx.moveTo(cx + side * 62, 48);
      ctx.bezierCurveTo(cx + side * 83, 82, cx + side * 74, 128, cx + side * 20, 158);
      ctx.moveTo(cx + side * 20, 172);
      ctx.bezierCurveTo(cx + side * 74, 202, cx + side * 83, 248, cx + side * 62, 282);
      ctx.strokeStyle = `rgba(215, 250, 255, ${alpha})`;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    drawCheek(-1, 0.14, 12);
    drawCheek(-1, 0.56, 3.6);
    drawCheek(1, 0.11, 10);
    drawCheek(1, 0.36, 2.8);

    // Subtle crisp inner glass specular threads
    ctx.beginPath();
    ctx.moveTo(cx - 50, 56);
    ctx.bezierCurveTo(cx - 64, 86, cx - 56, 120, cx - 18, 144);
    ctx.moveTo(cx - 50, 274);
    ctx.bezierCurveTo(cx - 64, 244, cx - 56, 210, cx - 18, 186);
    ctx.strokeStyle = 'rgba(235, 254, 255, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    // 7. Top architectural 3D glass plinth (in front of upper bulb rim)
    drawGlassDisc(ctx, 41, 92, 13, 16, true);
  }

  /* ------------------------------------------------------------------------
     User Actions
     ------------------------------------------------------------------------ */
  function commitStudySession(secondsToSave, toastMsg) {
    const storage = getStorage();
    const sec = Math.max(0, Math.floor(secondsToSave));
    stopLoops();

    if (sec >= 1 && typeof storage.addStudySeconds === 'function') {
      storage.addStudySeconds(sec, state.courseId || null);
    }

    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    state.lastCycleIndex = 0;
    persistState(true);

    if (toastMsg) {
      showToast(toastMsg);
    }
    render();
  }

  function handlePrimaryToggle() {
    playChime('click');
    if (state.status === 'idle' || state.status === 'completed') {
      if (state.status === 'completed') {
        state.accumulatedSeconds = 0;
      }
      state.status = 'running';
      state.startedAtMs = Date.now();
      state.lastCycleIndex = state.mode === 'free' ? Math.floor(state.accumulatedSeconds / CYCLE_SECONDS) : 0;
      persistState();
      render();
      startLoopsIfNeeded();
      return;
    }

    if (state.status === 'running') {
      state.accumulatedSeconds = getElapsedFloatSeconds();
      state.startedAtMs = null;
      state.status = 'paused';
      stopLoops();
      persistState();
      render();
      return;
    }

    if (state.status === 'paused') {
      state.status = 'running';
      state.startedAtMs = Date.now();
      persistState();
      render();
      startLoopsIfNeeded();
    }
  }

  function handleFinishAndSave() {
    const unsaved = getLiveExtraSeconds();
    if (unsaved < 1) return;
    playChime('studyComplete');
    commitStudySession(unsaved, `${formatDurationShort(unsaved)} çalışma kaydedildi.`);
  }

  function handleBreakClick() {
    playChime('click');
    const unsaved = getLiveExtraSeconds();
    if ((state.status === 'running' || state.status === 'paused') && unsaved >= 5) {
      commitStudySession(unsaved, `Mola öncesi ${formatDurationShort(unsaved)} kaydedildi.`);
    }
    const app = getApp();
    if (typeof app.openBreakFromTimer === 'function') {
      app.openBreakFromTimer();
    } else if (typeof app.navigate === 'function') {
      app.navigate('break');
    }
  }

  function handleModeSwitch(newMode) {
    if (state.mode === newMode) return;
    playChime('click');

    const unsaved = getLiveExtraSeconds();
    if (unsaved >= 1) {
      const storage = getStorage();
      if (typeof storage.addStudySeconds === 'function') {
        storage.addStudySeconds(unsaved, state.courseId || null);
      }
      showToast(`Önceki oturumdan ${formatDurationShort(unsaved)} kaydedildi.`);
    }

    stopLoops();
    state.mode = newMode;
    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    state.lastCycleIndex = 0;
    if (newMode === 'timed' && (!state.targetSeconds || state.targetSeconds < 60)) {
      state.targetSeconds = DEFAULT_TARGET_SECONDS;
    }
    persistState(true);
    render();
  }

  function handleSelectPreset(minutes) {
    if (state.status === 'running' || state.status === 'paused') return;
    playChime('click');
    showCustomInputs = false;
    state.mode = 'timed';
    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    state.targetSeconds = Math.max(60, Math.round(minutes * 60));
    showCustomInputs = false;
    persistState();
    render();
  }

  function handleApplyCustomTime(hoursVal, minutesVal) {
    if (state.status === 'running' || state.status === 'paused') return;
    const h = Math.max(0, Math.min(12, parseInt(hoursVal, 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(minutesVal, 10) || 0));
    const totalMinutes = h * 60 + m;
    if (totalMinutes < 1) {
      showToast('Lütfen en az 1 dakikalık bir hedef girin.');
      return;
    }
    playChime('click');
    showCustomInputs = false;
    state.mode = 'timed';
    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    state.targetSeconds = totalMinutes * 60;
    persistState();
    render();
  }

  function handleDetachCourse() {
    playChime('click');
    state.courseId = null;
    persistState(true);
    render();
  }

  function loadCourse(courseId) {
    const storage = getStorage();
    const course = typeof storage.getCourseById === 'function' ? storage.getCourseById(courseId) : null;
    if (!course) {
      showToast('Ders bulunamadı.');
      return;
    }

    stopLoops();
    const fullTargetMinutes = Math.max(1, Number(course.targetMinutes || course.dailyTargetMinutes || 25));
    const doneSeconds = getCourseTodaySeconds(course);
    const fullTargetSeconds = fullTargetMinutes * 60;
    const remainingMinutes = Math.ceil((fullTargetSeconds - doneSeconds) / 60);
    const chosenMinutes = remainingMinutes > 0 ? remainingMinutes : fullTargetMinutes;

    state.mode = 'timed';
    state.status = 'idle';
    state.accumulatedSeconds = 0;
    state.startedAtMs = null;
    state.lastCycleIndex = 0;
    state.courseId = course.id;
    state.targetSeconds = chosenMinutes * 60;

    persistState();
    render();
  }

  /* ------------------------------------------------------------------------
     Render & DOM Binding
     ------------------------------------------------------------------------ */
  function getStatusMeta() {
    switch (state.status) {
      case 'running':
        return {
          cls: 'status-running',
          icon: 'clock',
          html: 'Zaman Akıyor • Benson Süreni Takip Ediyor • <span class="hg-live-tag">Canlı</span>'
        };
      case 'paused':
        return {
          cls: 'status-paused',
          icon: 'dot',
          html: 'Duraklatıldı • Benson Bekliyor'
        };
      case 'completed':
        return {
          cls: 'status-completed',
          icon: 'clock',
          html: 'Hedef Tamamlandı • Benson Kaydetti'
        };
      default:
        return {
          cls: 'status-idle',
          icon: 'clock',
          html: 'Hazır • Benson Başlamanı Bekliyor'
        };
    }
  }

  function getPauseButtonContent() {
    if (state.status === 'paused') {
      return `
        <svg class="hg-btn-ico hg-btn-ico--play" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M6.5 4.8a1 1 0 0 1 1.5-.86l12 7.2a1 1 0 0 1 0 1.72l-12 7.2a1 1 0 0 1-1.5-.86V4.8Z"></path>
        </svg>
        <span>Devam Et</span>
      `;
    }
    return `
      <svg class="hg-btn-ico hg-btn-ico--pause" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="6" y="4" width="4.5" height="16" rx="1.4"></rect>
        <rect x="13.5" y="4" width="4.5" height="16" rx="1.4"></rect>
      </svg>
      <span>Duraklat</span>
    `;
  }

  function handleMainAction() {
    if (state.status === 'running' || state.status === 'paused') {
      handleBreakClick();
      return;
    }
    handlePrimaryToggle();
  }

  function handlePauseToggle() {
    if (state.status !== 'running' && state.status !== 'paused') return;
    handlePrimaryToggle();
  }

  function render() {
    if (!rootEl) {
      rootEl = document.getElementById('hourglass-root');
    }
    if (!rootEl) return;

    const storage = getStorage();
    const appState = typeof storage.getState === 'function' ? storage.getState() : {};
    const studentName = appState && appState.studentName ? appState.studentName : 'Öğrenci';
    const course = getAttachedCourse();
    if (state.courseId && !course) {
      state.courseId = null;
    }

    const statusMeta = getStatusMeta();
    const targetMinutes = Math.max(1, Math.round(state.targetSeconds / 60));
    const customHours = Math.floor(targetMinutes / 60);
    const customMins = targetMinutes % 60;
    const isStarted = state.status === 'running' || state.status === 'paused';
    const unsavedInt = getLiveExtraSeconds();

    const baseToday = typeof storage.getTodayStudySeconds === 'function' ? storage.getTodayStudySeconds() : 0;
    const totalTodayWithLive = Math.max(0, Number(baseToday) || 0) + unsavedInt;

    const elapsedFloat = getElapsedFloatSeconds();
    let initialTimeStr = formatHMS(0);
    if (state.mode === 'timed') {
      initialTimeStr =
        state.status === 'completed'
          ? formatHMS(0)
          : formatHMS(Math.ceil(Math.max(0, state.targetSeconds - elapsedFloat)));
    } else {
      initialTimeStr = formatHMS(Math.floor(elapsedFloat));
    }

    rootEl.innerHTML = `
      <div class="hg-shell ${state.mode === 'timed' ? 'is-timed-mode' : ''}">
        <header class="hg-header-bar">
          <div class="hg-header-left">
            <span class="hg-header-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="url(#hgStopGrad)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <defs>
                  <linearGradient id="hgStopGrad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#38bdf8"></stop>
                    <stop offset="55%" stop-color="#2dd4bf"></stop>
                    <stop offset="100%" stop-color="#a78bfa"></stop>
                  </linearGradient>
                </defs>
                <line x1="9" y1="2" x2="15" y2="2"></line>
                <line x1="12" y1="2" x2="12" y2="5"></line>
                <circle cx="12" cy="13.5" r="7.5"></circle>
                <line x1="12" y1="13.5" x2="12" y2="9.5"></line>
              </svg>
            </span>
            <div class="hg-header-titles">
              <h2 class="hg-header-title">${state.mode === 'free' ? 'Serbest Odaklanma' : 'Süreli Odaklanma'}</h2>
              <p class="hg-header-sub">${state.mode === 'free' ? 'Ders Sınırı Yok • Kronometre Modu' : `Hedef ${targetMinutes} dk • Geri Sayım`}</p>
            </div>
          </div>
        </header>

        <div class="hg-subbar">
          <button type="button" class="hg-student-pill" id="hg-student-pill" title="Öğrenci adını düzenle">
            <span>Öğrenci: <strong>${escapeHtml(studentName)}</strong></span>
          </button>

          <div class="hg-subbar-right">
            ${
              state.mode === 'free' && state.lastCycleIndex >= 1
                ? `<span class="hg-cycle-badge" id="hg-cycle-badge">${state.lastCycleIndex + 1}. Saat</span>`
                : `<span class="hg-cycle-badge hg-cycle-badge--hidden" id="hg-cycle-badge"></span>`
            }
            <div class="hg-mode-switcher hg-mode-switcher--compact" role="tablist" aria-label="Zamanlayıcı Modu">
              <button
                type="button"
                class="hg-mode-btn ${state.mode === 'free' ? 'active' : ''}"
                data-mode="free"
                role="tab"
                aria-selected="${state.mode === 'free'}"
              >
                Serbest
              </button>
              <button
                type="button"
                class="hg-mode-btn ${state.mode === 'timed' ? 'active' : ''}"
                data-mode="timed"
                role="tab"
                aria-selected="${state.mode === 'timed'}"
              >
                Süreli
              </button>
            </div>
          </div>
        </div>

        ${
          course
            ? `
          <div class="hg-course-chip">
            <div class="hg-course-chip-left">
              <span class="hg-course-dot"></span>
              <span class="hg-course-name">${escapeHtml(course.name)}</span>
            </div>
            <button type="button" class="hg-course-detach" id="hg-detach-course" aria-label="Dersi çıkar" title="Dersi çıkar">✕</button>
          </div>
        `
            : ''
        }

        ${
          state.mode === 'timed' && !isStarted
            ? `
          <div class="hg-timed-panel">
            <div class="hg-chips-row hg-chips-row--five">
              ${QUICK_PRESETS.map(
                (min) => `
                <button
                  type="button"
                  class="hg-chip ${!showCustomInputs && targetMinutes === min ? 'active' : ''}"
                  data-preset="${min}"
                >${min} dk</button>
              `
              ).join('')}
              <button
                type="button"
                class="hg-chip ${showCustomInputs ? 'active' : ''}"
                id="hg-toggle-custom"
              >Özel</button>
            </div>
            ${
              showCustomInputs
                ? `
              <div class="hg-custom-row">
                <label class="hg-custom-field">
                  <input
                    type="number"
                    id="hg-input-hours"
                    class="hg-custom-input"
                    min="0"
                    max="12"
                    value="${customHours}"
                    aria-label="Saat"
                  />
                  <span class="hg-custom-label">Saat</span>
                </label>
                <label class="hg-custom-field">
                  <input
                    type="number"
                    id="hg-input-minutes"
                    class="hg-custom-input"
                    min="0"
                    max="59"
                    value="${customMins}"
                    aria-label="Dakika"
                  />
                  <span class="hg-custom-label">Dakika</span>
                </label>
                <button type="button" class="hg-custom-apply" id="hg-apply-custom">Ayarla</button>
              </div>
            `
                : ''
            }
          </div>
        `
            : ''
        }

        ${
          state.status === 'completed' && state.mode === 'timed'
            ? `
          <div class="hg-complete-banner" role="status">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
            <span>Harika! Süreli çalışma tamamlandı ve kaydedildi.</span>
          </div>
        `
            : ''
        }

        <div class="hourglass-stage ${state.status === 'running' ? 'is-running' : ''}" id="hg-stage">
          <div class="hourglass-canvas-wrap" id="hg-canvas-wrap">
            <canvas class="hourglass-canvas" id="hg-canvas" aria-label="Dijital Kum Saati"></canvas>
          </div>
          <div class="hourglass-readout-overlay" aria-live="polite">
            <div class="hourglass-time-text" id="hg-time-display">${initialTimeStr}</div>
          </div>
        </div>

        <div class="hg-status-strip ${statusMeta.cls}">
          ${
            statusMeta.icon === 'clock'
              ? `<svg class="hg-status-clock" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7.5 12 12 15 13.8"></polyline></svg>`
              : `<span class="hg-status-dot"></span>`
          }
          <span class="hg-status-text">${statusMeta.html}</span>
        </div>

        <div class="hg-actions">
          <button
            type="button"
            class="hg-btn-main ${isStarted ? 'is-break' : 'is-start'}"
            id="hg-btn-main"
          >
            ${
              isStarted
                ? '<span>MOLA VER</span>'
                : `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.5 4.8a1 1 0 0 1 1.5-.86l12 7.2a1 1 0 0 1 0 1.72l-12 7.2a1 1 0 0 1-1.5-.86V4.8Z"></path></svg><span>BAŞLAT</span>`
            }
          </button>

          <div class="hg-actions-row">
            <button
              type="button"
              class="hg-btn-secondary ${state.status === 'paused' ? 'is-resume' : ''}"
              id="hg-btn-pause"
              ${!isStarted ? 'disabled' : ''}
            >
              ${getPauseButtonContent()}
            </button>
            <button
              type="button"
              class="hg-btn-danger"
              id="hg-btn-finish"
              ${unsavedInt < 1 ? 'disabled' : ''}
            >
              <span class="hg-stop-dot" aria-hidden="true"></span>
              <span>Bitir &amp; Kaydet</span>
            </button>
          </div>
        </div>

        <div class="hg-footer-total">
          Bugünkü Toplam Süre: <strong id="hg-footer-total">${escapeHtml(formatDurationShort(totalTodayWithLive))}</strong>
        </div>
      </div>
    `;

    // Cache live DOM refs
    stageEl = document.getElementById('hg-stage');
    canvasWrapEl = document.getElementById('hg-canvas-wrap');
    canvasEl = document.getElementById('hg-canvas');
    ctx = canvasEl ? canvasEl.getContext('2d') : null;
    timeDisplayEl = document.getElementById('hg-time-display');
    subDisplayEl = document.getElementById('hg-sub-display');
    cycleBadgeEl = document.getElementById('hg-cycle-badge');
    finishBtnEl = document.getElementById('hg-btn-finish');
    pauseBtnEl = document.getElementById('hg-btn-pause');
    footerTotalEl = document.getElementById('hg-footer-total');

    bindEvents();
    drawHourglassFrame(0, performance.now());
  }

  function bindEvents() {
    if (!rootEl) return;

    rootEl.querySelectorAll('.hg-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mode');
        if (mode === 'free' || mode === 'timed') {
          handleModeSwitch(mode);
        }
      });
    });

    const studentPillBtn = document.getElementById('hg-student-pill');
    if (studentPillBtn) {
      studentPillBtn.addEventListener('click', () => {
        playChime('click');
        const app = getApp();
        if (typeof app.openNameModal === 'function') app.openNameModal();
      });
    }

    rootEl.querySelectorAll('.hg-chip[data-preset]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const mins = parseInt(chip.getAttribute('data-preset'), 10);
        if (mins > 0) handleSelectPreset(mins);
      });
    });

    const detachBtn = document.getElementById('hg-detach-course');
    if (detachBtn) {
      detachBtn.addEventListener('click', handleDetachCourse);
    }

    const customToggleBtn = document.getElementById('hg-toggle-custom');
    if (customToggleBtn) {
      customToggleBtn.addEventListener('click', () => {
        playChime('click');
        showCustomInputs = !showCustomInputs;
        render();
      });
    }

    const applyBtn = document.getElementById('hg-apply-custom');
    const hoursInput = document.getElementById('hg-input-hours');
    const minsInput = document.getElementById('hg-input-minutes');
    if (applyBtn && hoursInput && minsInput) {
      applyBtn.addEventListener('click', () => {
        handleApplyCustomTime(hoursInput.value, minsInput.value);
      });
      const onEnter = (e) => {
        if (e.key === 'Enter') {
          handleApplyCustomTime(hoursInput.value, minsInput.value);
        }
      };
      hoursInput.addEventListener('keydown', onEnter);
      minsInput.addEventListener('keydown', onEnter);
    }

    const mainBtn = document.getElementById('hg-btn-main');
    if (mainBtn) {
      mainBtn.addEventListener('click', handleMainAction);
    }

    if (pauseBtnEl) {
      pauseBtnEl.addEventListener('click', handlePauseToggle);
    }

    if (finishBtnEl) {
      finishBtnEl.addEventListener('click', handleFinishAndSave);
    }
  }

  function hydrateFromStorage() {
    const storage = getStorage();
    const saved = typeof storage.getActiveTimer === 'function' ? storage.getActiveTimer() : null;
    if (!saved || typeof saved !== 'object') {
      state = createDefaultState();
      return;
    }

    state = {
      mode: saved.mode === 'timed' ? 'timed' : 'free',
      status: ['idle', 'running', 'paused', 'completed'].includes(saved.status) ? saved.status : 'idle',
      accumulatedSeconds: Math.max(0, Number(saved.accumulatedSeconds) || 0),
      startedAtMs: saved.startedAtMs ? Number(saved.startedAtMs) : null,
      targetSeconds: Math.max(60, Number(saved.targetSeconds) || DEFAULT_TARGET_SECONDS),
      courseId: saved.courseId || null,
      lastCycleIndex: Math.max(0, Number(saved.lastCycleIndex) || 0)
    };

    if (state.status === 'running' && state.startedAtMs) {
      const elapsedNow = getElapsedFloatSeconds();
      if (state.mode === 'timed' && elapsedNow >= state.targetSeconds) {
        completeTimedSession(true);
        return;
      }
      if (state.mode === 'free') {
        state.lastCycleIndex = Math.floor(elapsedNow / CYCLE_SECONDS);
      }
    }
  }

  function onTabActivated() {
    if (!isInitialized) {
      init();
      return;
    }
    if (state.status === 'running') {
      const completed = checkRunningMilestones();
      if (!completed) {
        updateDynamicDisplays();
        drawHourglassFrame(0, performance.now());
        startLoopsIfNeeded();
      }
    } else {
      updateDynamicDisplays();
      drawHourglassFrame(0, performance.now());
    }
  }

  function onStateChange() {
    if (!isInitialized) return;
    if (state.courseId && !getAttachedCourse()) {
      state.courseId = null;
    }
    if (state.status === 'running') {
      updateDynamicDisplays();
      const studentEl = rootEl ? rootEl.querySelector('.hg-student-pill strong') : null;
      const storage = getStorage();
      const appState = typeof storage.getState === 'function' ? storage.getState() : null;
      if (studentEl && appState && appState.studentName) {
        studentEl.textContent = appState.studentName;
      }
    } else {
      render();
    }
  }

  function init() {
    rootEl = document.getElementById('hourglass-root');
    if (!isInitialized) {
      hydrateFromStorage();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && state.status === 'running') {
          const completed = checkRunningMilestones();
          if (!completed) {
            updateDynamicDisplays();
            drawHourglassFrame(0, performance.now());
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

  window.Focusa.Hourglass = {
    init,
    render,
    loadCourse,
    getLiveExtraSeconds,
    onTabActivated,
    onShow: onTabActivated,
    onStateChange
  };
})();
