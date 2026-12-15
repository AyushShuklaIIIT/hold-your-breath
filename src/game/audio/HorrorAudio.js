/**
 * Zero-asset Web Audio API horror soundscape synthesizer.
 * Lazily unlocks on first user gesture and closes all nodes cleanly on destroy().
 */
export class HorrorAudio {
  #ctx = null;
  #masterGain = null;
  #visorFilter = null;
  #droneOscA = null;
  #droneOscB = null;
  #droneFilter = null;
  #droneGain = null;
  #noiseBuffer = null;
  #heartbeatTimerMs = 0;
  #footstepTimerMs = 0;
  #masterVolume = 0.75;
  #paused = false;
  #destroyed = false;

  setMasterVolume(volume) {
    const clamped = Math.max(0, Math.min(1, Number(volume) || 0));
    this.#masterVolume = clamped;
    if (this.#destroyed || !this.#ctx || !this.#masterGain) return;

    const now = this.#ctx.currentTime;
    const targetGain = this.#paused ? 0 : this.#masterVolume * 0.85;
    this.#masterGain.gain.setTargetAtTime(targetGain, now, 0.03);
  }

  setPaused(paused) {
    this.#paused = Boolean(paused);
    if (this.#destroyed || !this.#ctx) return;

    const now = this.#ctx.currentTime;
    if (this.#paused) {
      if (this.#masterGain) {
        this.#masterGain.gain.setTargetAtTime(0, now, 0.02);
      }
      if (this.#ctx.state === 'running') {
        this.#ctx.suspend().catch(() => {});
      }
    } else {
      if (this.#ctx.state === 'suspended') {
        this.#ctx.resume().catch(() => {});
      }
      if (this.#masterGain) {
        this.#masterGain.gain.setTargetAtTime(
          this.#masterVolume * 0.85,
          now,
          0.03,
        );
      }
    }
  }

  unlock() {
    if (this.#destroyed) return;

    if (!this.#ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.#ctx = new AudioCtx();
      this.#masterGain = this.#ctx.createGain();
      this.#masterGain.gain.value = this.#paused
        ? 0
        : this.#masterVolume * 0.85;
      this.#masterGain.connect(this.#ctx.destination);

      this.#visorFilter = this.#ctx.createBiquadFilter();
      this.#visorFilter.type = 'lowpass';
      this.#visorFilter.frequency.value = 8500;
      this.#visorFilter.Q.value = 0.9;
      this.#visorFilter.connect(this.#masterGain);

      this.#startCorridorDrone();
      this.#noiseBuffer = this.#createNoiseBuffer(1.0);
    }

    if (!this.#paused && this.#ctx.state === 'suspended') {
      this.#ctx.resume().catch(() => {});
    }
  }

  /** Reset transient filter/cadence state on retry without closing the unlocked AudioContext. */
  reset() {
    this.#heartbeatTimerMs = 0;
    this.#footstepTimerMs = 0;
    this.#paused = false;
    if (this.#destroyed || !this.#ctx || !this.#visorFilter) return;

    const now = this.#ctx.currentTime;
    this.#visorFilter.frequency.setTargetAtTime(8500, now, 0.05);
    if (this.#masterGain) {
      this.#masterGain.gain.setTargetAtTime(
        this.#masterVolume * 0.85,
        now,
        0.03,
      );
    }
    if (this.#ctx.state === 'suspended') {
      this.#ctx.resume().catch(() => {});
    }
  }

  update(
    deltaMs,
    { isHoldingBreath, pulseBpm, stalkerDistance, stalkerMoving, stalkerState },
  ) {
    if (
      this.#destroyed ||
      this.#paused ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const targetCutoff = isHoldingBreath ? 360 : 8500;
    this.#visorFilter.frequency.setTargetAtTime(targetCutoff, now, 0.08);

    // Heartbeat speeds up and intensifies when Stalker closes in.
    const proximity = Math.max(0, Math.min(1, 1 - stalkerDistance / 18));
    const panicBpm = 68 + proximity * 78 + (stalkerState === 'CHASE' ? 20 : 0);
    const effectiveBpm = Math.max(pulseBpm || 75, panicBpm);
    const beatIntervalMs = 60000 / Math.max(45, Math.min(175, effectiveBpm));

    this.#heartbeatTimerMs += deltaMs;
    if (this.#heartbeatTimerMs >= beatIntervalMs) {
      this.#heartbeatTimerMs %= beatIntervalMs;
      const beatGain = 0.08 + proximity * 0.24 + (isHoldingBreath ? 0.06 : 0);
      this.#playHeartbeat(beatGain);
    }

    // Stalker heavy footsteps scale with state and proximity.
    if (stalkerMoving && stalkerDistance < 20) {
      const stepIntervalMs =
        stalkerState === 'CHASE'
          ? 340
          : stalkerState === 'INVESTIGATE'
            ? 520
            : stalkerState === 'SEARCH'
              ? 680
              : 740;
      this.#footstepTimerMs += deltaMs;
      if (this.#footstepTimerMs >= stepIntervalMs) {
        this.#footstepTimerMs %= stepIntervalMs;
        this.playFootstep(1 - stalkerDistance / 20);
      }
    } else {
      this.#footstepTimerMs = 0;
    }
  }

  playGasp() {
    if (
      this.#destroyed ||
      !this.#ctx ||
      this.#ctx.state !== 'running' ||
      !this.#noiseBuffer
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const src = this.#ctx.createBufferSource();
    src.buffer = this.#noiseBuffer;

    const filter = this.#ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.48);
    filter.Q.value = 1.8;

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.42, now + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.#masterGain);

    src.start(now);
    src.stop(now + 0.52);
  }

  playBlinkSting() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;
    const osc = this.#ctx.createOscillator();
    const oscSub = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.22);

    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(92, now);
    oscSub.frequency.exponentialRampToValueAtTime(42, now + 0.24);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(gain);
    oscSub.connect(gain);
    gain.connect(this.#masterGain);

    osc.start(now);
    oscSub.start(now);
    osc.stop(now + 0.27);
    oscSub.stop(now + 0.27);
  }

  playFootstep(proximity) {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;
    const level = Math.max(0.02, Math.min(1, proximity)) * 0.3;

    const now = this.#ctx.currentTime;
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.#visorFilter);

    osc.start(now);
    osc.stop(now + 0.19);
  }

  playCaughtSting() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;
    const freqs = [110, 155.56, 233.08, 622.25];
    for (let i = 0; i < freqs.length; i += 1) {
      const osc = this.#ctx.createOscillator();
      const gain = this.#ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, now + 0.65);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

      osc.connect(gain);
      gain.connect(this.#masterGain);
      osc.start(now);
      osc.stop(now + 0.72);
    }
  }

  /** Loud mechanical breaker throw + electrical surge clank. */
  playBreakerClank() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;

    const clank = this.#ctx.createOscillator();
    const clankGain = this.#ctx.createGain();
    clank.type = 'square';
    clank.frequency.setValueAtTime(195, now);
    clank.frequency.exponentialRampToValueAtTime(58, now + 0.16);
    clankGain.gain.setValueAtTime(0.001, now);
    clankGain.gain.linearRampToValueAtTime(0.32, now + 0.008);
    clankGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    clank.connect(clankGain);
    clankGain.connect(this.#masterGain);
    clank.start(now);
    clank.stop(now + 0.22);

    const hum = this.#ctx.createOscillator();
    const humGain = this.#ctx.createGain();
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(110, now + 0.06);
    hum.frequency.exponentialRampToValueAtTime(220, now + 0.45);
    humGain.gain.setValueAtTime(0.001, now + 0.06);
    humGain.gain.linearRampToValueAtTime(0.16, now + 0.14);
    humGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    hum.connect(humGain);
    humGain.connect(this.#masterGain);
    hum.start(now + 0.06);
    hum.stop(now + 0.57);

    if (this.#noiseBuffer) {
      const spark = this.#ctx.createBufferSource();
      spark.buffer = this.#noiseBuffer;
      const bp = this.#ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      bp.Q.value = 2.0;
      const spGain = this.#ctx.createGain();
      spGain.gain.setValueAtTime(0.001, now);
      spGain.gain.linearRampToValueAtTime(0.24, now + 0.02);
      spGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      spark.connect(bp);
      bp.connect(spGain);
      spGain.connect(this.#masterGain);
      spark.start(now);
      spark.stop(now + 0.24);
    }
  }

  /** Airlock unlock / victory release chord. */
  playEscapeChime() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;
    const notes = [261.63, 329.63, 392.0, 523.25];
    for (let i = 0; i < notes.length; i += 1) {
      const t = now + i * 0.08;
      const osc = this.#ctx.createOscillator();
      const gain = this.#ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
      osc.connect(gain);
      gain.connect(this.#masterGain);
      osc.start(t);
      osc.stop(t + 0.78);
    }
  }

  /** Distinct two-tone descending cue when live camera falls back to keyboard override. */
  playSensorOfflineCue() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;
    const tones = [520, 330];
    for (let i = 0; i < tones.length; i += 1) {
      const start = now + i * 0.14;
      const osc = this.#ctx.createOscillator();
      const gain = this.#ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(tones[i], start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(this.#masterGain);
      osc.start(start);
      osc.stop(start + 0.2);
    }
  }

  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;

    try {
      this.#droneOscA?.stop();
      this.#droneOscB?.stop();
    } catch {
      // Ignore stop errors if oscillators were never started.
    }

    try {
      this.#droneOscA?.disconnect();
      this.#droneOscB?.disconnect();
      this.#droneFilter?.disconnect();
      this.#droneGain?.disconnect();
      this.#visorFilter?.disconnect();
      this.#masterGain?.disconnect();
    } catch {
      // Ignore disconnect errors on teardown.
    }

    if (this.#ctx) {
      this.#ctx.close().catch(() => {});
    }

    this.#ctx = null;
    this.#masterGain = null;
    this.#visorFilter = null;
    this.#droneOscA = null;
    this.#droneOscB = null;
    this.#droneFilter = null;
    this.#droneGain = null;
    this.#noiseBuffer = null;
  }

  #startCorridorDrone() {
    this.#droneFilter = this.#ctx.createBiquadFilter();
    this.#droneFilter.type = 'lowpass';
    this.#droneFilter.frequency.value = 190;

    this.#droneGain = this.#ctx.createGain();
    this.#droneGain.gain.value = 0.085;

    this.#droneOscA = this.#ctx.createOscillator();
    this.#droneOscA.type = 'triangle';
    this.#droneOscA.frequency.value = 52;

    this.#droneOscB = this.#ctx.createOscillator();
    this.#droneOscB.type = 'sawtooth';
    this.#droneOscB.frequency.value = 52.8;

    this.#droneOscA.connect(this.#droneFilter);
    this.#droneOscB.connect(this.#droneFilter);
    this.#droneFilter.connect(this.#droneGain);
    this.#droneGain.connect(this.#visorFilter);

    this.#droneOscA.start();
    this.#droneOscB.start();
  }

  #playHeartbeat(peakGain) {
    const now = this.#ctx.currentTime;
    this.#scheduleThump(now, peakGain);
    this.#scheduleThump(now + 0.18, peakGain * 0.72);
  }

  #scheduleThump(startTime, peakGain) {
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(66, startTime);
    osc.frequency.exponentialRampToValueAtTime(30, startTime + 0.12);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.14);

    osc.connect(gain);
    gain.connect(this.#visorFilter);
    osc.start(startTime);
    osc.stop(startTime + 0.15);
  }

  #createNoiseBuffer(seconds) {
    const sampleCount = Math.floor(this.#ctx.sampleRate * seconds);
    const buffer = this.#ctx.createBuffer(1, sampleCount, this.#ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
