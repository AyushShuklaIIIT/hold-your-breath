/**
 * Procedural Web Audio API dark-ambient horror theme for the Title Screen.
 * Guards every async fade/close behind a session counter so React StrictMode
 * double-mounts or rapid screen transitions never overlap or close new contexts.
 */
export class TitleAudio {
  #sessionId = 0;
  #ctx = null;
  #masterGain = null;
  #masterVolume = 0.75;
  #active = false;
  #oscillators = [];
  #noiseBuffer = null;
  #pulseIntervalId = null;
  #groanTimeoutId = null;
  #fadeTimeoutId = null;
  #gestureHandler = null;

  start(initialVolume = this.#masterVolume) {
    const clamped = Math.max(0, Math.min(1, Number(initialVolume) || 0));
    this.#masterVolume = clamped;

    if (this.#active && this.#ctx) {
      this.setMasterVolume(clamped);
      return;
    }

    const sessionId = ++this.#sessionId;
    this.#clearFadeTimer();
    this.#teardownSync();

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.#active = true;
    const ctx = new AudioCtx();
    this.#ctx = ctx;

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.setTargetAtTime(this.#masterVolume * 0.62, now, 0.35);
    masterGain.connect(ctx.destination);
    this.#masterGain = masterGain;

    this.#noiseBuffer = this.#createNoiseBuffer(ctx, 1.4);
    this.#buildSubDrone(ctx, masterGain, now);
    this.#buildPadSwell(ctx, masterGain, now);
    this.#startTensionPulse(sessionId);
    this.#scheduleMetallicGroan(sessionId);

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      this.#attachGestureUnlock(sessionId);
    }
  }

  setMasterVolume(volume) {
    const clamped = Math.max(0, Math.min(1, Number(volume) || 0));
    this.#masterVolume = clamped;
    if (!this.#active || !this.#ctx || !this.#masterGain) return;

    const now = this.#ctx.currentTime;
    this.#masterGain.gain.setTargetAtTime(this.#masterVolume * 0.62, now, 0.04);
  }

  stop({ immediate = false } = {}) {
    const sessionId = ++this.#sessionId;
    this.#active = false;
    this.#clearLoopTimers();
    this.#clearFadeTimer();
    this.#detachGestureUnlock();

    if (!this.#ctx) return;

    if (immediate) {
      this.#teardownSync();
      return;
    }

    const now = this.#ctx.currentTime;
    if (this.#masterGain) {
      this.#masterGain.gain.cancelScheduledValues(now);
      this.#masterGain.gain.setTargetAtTime(0.0001, now, 0.06);
    }

    this.#fadeTimeoutId = window.setTimeout(() => {
      this.#fadeTimeoutId = null;
      if (this.#sessionId !== sessionId) return;
      this.#teardownSync();
    }, 250);
  }

  #buildSubDrone(ctx, masterGain, now) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(128, now);
    filter.Q.setValueAtTime(1.8, now);

    const filterLfo = ctx.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.setValueAtTime(0.085, now);
    const filterLfoGain = ctx.createGain();
    filterLfoGain.gain.setValueAtTime(42, now);
    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(filter.frequency);

    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.36, now);

    const subA = ctx.createOscillator();
    subA.type = 'triangle';
    subA.frequency.setValueAtTime(36.71, now); // D1 rumble

    const subB = ctx.createOscillator();
    subB.type = 'sine';
    subB.frequency.setValueAtTime(54.8, now); // Fifth detuned slightly flat

    subA.connect(filter);
    subB.connect(filter);
    filter.connect(droneGain);
    droneGain.connect(masterGain);

    subA.start(now);
    subB.start(now);
    filterLfo.start(now);
    this.#oscillators.push(subA, subB, filterLfo);
  }

  #buildPadSwell(ctx, masterGain, now) {
    // Minor / tritone cluster: D2, F2, G#2, A2 bowed-metal texture
    const freqs = [73.42, 87.31, 103.83, 110.0];
    const detunes = [-8, 6, -5, 9];

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'bandpass';
    padFilter.frequency.setValueAtTime(420, now);
    padFilter.Q.setValueAtTime(1.35, now);

    const sweepLfo = ctx.createOscillator();
    sweepLfo.type = 'sine';
    sweepLfo.frequency.setValueAtTime(0.055, now);
    const sweepDepth = ctx.createGain();
    sweepDepth.gain.setValueAtTime(220, now);
    sweepLfo.connect(sweepDepth);
    sweepDepth.connect(padFilter.frequency);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.14, now);

    const swellLfo = ctx.createOscillator();
    swellLfo.type = 'sine';
    swellLfo.frequency.setValueAtTime(0.042, now);
    const swellDepth = ctx.createGain();
    swellDepth.gain.setValueAtTime(0.08, now);
    swellLfo.connect(swellDepth);
    swellDepth.connect(padGain.gain);

    for (let i = 0; i < freqs.length; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.detune.setValueAtTime(detunes[i], now);
      osc.connect(padFilter);
      osc.start(now);
      this.#oscillators.push(osc);
    }

    padFilter.connect(padGain);
    padGain.connect(masterGain);
    sweepLfo.start(now);
    swellLfo.start(now);
    this.#oscillators.push(sweepLfo, swellLfo);
  }

  #startTensionPulse(sessionId) {
    this.#pulseIntervalId = window.setInterval(() => {
      if (this.#sessionId !== sessionId || !this.#active) return;
      const ctx = this.#ctx;
      const masterGain = this.#masterGain;
      if (!ctx || !masterGain || ctx.state !== 'running') return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(56, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.22);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    }, 1180);
  }

  #scheduleMetallicGroan(sessionId) {
    const delayMs = 4600 + Math.random() * 4200;
    this.#groanTimeoutId = window.setTimeout(() => {
      this.#groanTimeoutId = null;
      if (this.#sessionId !== sessionId || !this.#active) return;
      this.#triggerMetallicGroan();
      this.#scheduleMetallicGroan(sessionId);
    }, delayMs);
  }

  #triggerMetallicGroan() {
    const ctx = this.#ctx;
    const masterGain = this.#masterGain;
    if (!ctx || !masterGain || !this.#noiseBuffer || ctx.state !== 'running') {
      return;
    }

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.#noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq = 195 + Math.random() * 190;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.frequency.exponentialRampToValueAtTime(baseFreq * 0.68, now + 1.3);
    filter.Q.setValueAtTime(14, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.38);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    src.start(now);
    src.stop(now + 1.38);
  }

  #createNoiseBuffer(ctx, durationSec) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  #attachGestureUnlock(sessionId) {
    if (this.#gestureHandler) return;
    this.#gestureHandler = () => {
      if (this.#sessionId !== sessionId || !this.#active || !this.#ctx) {
        this.#detachGestureUnlock();
        return;
      }
      if (this.#ctx.state === 'suspended') {
        this.#ctx.resume().catch(() => {});
      }
      this.#detachGestureUnlock();
    };
    window.addEventListener('pointerdown', this.#gestureHandler, {
      passive: true,
    });
    window.addEventListener('keydown', this.#gestureHandler, { passive: true });
  }

  #detachGestureUnlock() {
    if (!this.#gestureHandler) return;
    window.removeEventListener('pointerdown', this.#gestureHandler);
    window.removeEventListener('keydown', this.#gestureHandler);
    this.#gestureHandler = null;
  }

  #clearLoopTimers() {
    if (this.#pulseIntervalId !== null) {
      window.clearInterval(this.#pulseIntervalId);
      this.#pulseIntervalId = null;
    }
    if (this.#groanTimeoutId !== null) {
      window.clearTimeout(this.#groanTimeoutId);
      this.#groanTimeoutId = null;
    }
  }

  #clearFadeTimer() {
    if (this.#fadeTimeoutId !== null) {
      window.clearTimeout(this.#fadeTimeoutId);
      this.#fadeTimeoutId = null;
    }
  }

  #teardownSync() {
    for (let i = 0; i < this.#oscillators.length; i += 1) {
      try {
        this.#oscillators[i].stop();
      } catch {
        // Ignore already stopped oscillators
      }
      try {
        this.#oscillators[i].disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.#oscillators.length = 0;
    this.#noiseBuffer = null;

    if (this.#masterGain) {
      try {
        this.#masterGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.#masterGain = null;
    }

    if (this.#ctx) {
      const closingCtx = this.#ctx;
      this.#ctx = null;
      if (closingCtx.state !== 'closed') {
        closingCtx.close().catch(() => {});
      }
    }
  }
}

export const titleAudio = new TitleAudio();
