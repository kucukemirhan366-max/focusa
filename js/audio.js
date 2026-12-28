(() => {
  'use strict';

  window.Focusa = window.Focusa || {};

  let audioCtx = null;

  function getContext() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }

    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;

    audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function scheduleTone(ctx, freq, startOffset, duration, volume, type = 'sine') {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playChime(type) {
    try {
      const storage = window.Focusa.Storage;
      if (storage && storage.getState && !storage.getState().soundEnabled) {
        return;
      }

      const ctx = getContext();
      if (!ctx) return;

      switch (type) {
        case 'click':
          scheduleTone(ctx, 640, 0, 0.055, 0.035, 'sine');
          break;

        case 'hourFlip':
          scheduleTone(ctx, 523.25, 0, 0.36, 0.06, 'triangle');
          scheduleTone(ctx, 783.99, 0.09, 0.45, 0.05, 'sine');
          break;

        case 'studyComplete':
          scheduleTone(ctx, 523.25, 0, 0.4, 0.065, 'sine');
          scheduleTone(ctx, 659.25, 0.11, 0.42, 0.065, 'sine');
          scheduleTone(ctx, 783.99, 0.22, 0.48, 0.065, 'triangle');
          scheduleTone(ctx, 1046.5, 0.34, 0.65, 0.055, 'sine');
          break;

        case 'breakComplete':
          scheduleTone(ctx, 587.33, 0, 0.46, 0.06, 'sine');
          scheduleTone(ctx, 880.0, 0.15, 0.55, 0.05, 'triangle');
          scheduleTone(ctx, 739.99, 0.32, 0.65, 0.05, 'sine');
          break;

        default:
          scheduleTone(ctx, 587.33, 0, 0.15, 0.04, 'sine');
          break;
      }
    } catch (_err) {
      // Never crash the app if Web Audio API is blocked or unavailable
    }
  }

  window.Focusa.Audio = {
    playChime
  };
})();
