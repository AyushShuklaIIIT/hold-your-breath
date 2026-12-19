const AUDIO_BASE = `${import.meta.env.BASE_URL}assets/audio/`;
const AUDIO_FILES = {
  industrial_drone: `${AUDIO_BASE}industrial_drone.mp3`,
  pipe_clang: `${AUDIO_BASE}pipe_clang.mp3`,
  metal_groan: `${AUDIO_BASE}metal_groan.mp3`,
  whisper: `${AUDIO_BASE}whisper.mp3`,
  jumpscare: `${AUDIO_BASE}jumpscare.mp3`,
  bone_cracking: `${AUDIO_BASE}bone_cracking.mp3`,
  zombie_eating_flesh: `${AUDIO_BASE}zombie_eating_flesh.mp3`,
  broken_glass_walk: `${AUDIO_BASE}broken_glass_walk.mp3`,
  water_step_puddle: `${AUDIO_BASE}water_step_puddle.mp3`,
  warning_siren_loopable: `${AUDIO_BASE}warning_siren_loopable.mp3`,
  metal_locker: `${AUDIO_BASE}metal_locker.mp3`,
  electric_sparks: `${AUDIO_BASE}electric_sparks.mp3`,
  airlock_door: `${AUDIO_BASE}airlock_door.mp3`,
  water_drip_echo: `${AUDIO_BASE}water_drip_echo.mp3`,
  radio_static: `${AUDIO_BASE}radio_static.mp3`,
  metal_bang: `${AUDIO_BASE}metal_bang.mp3`,
};

const rawAudioCache = new Map();
const rawAudioPending = new Map();

function loadArrayBufferXhr(url) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
        if (xhr.response instanceof ArrayBuffer) {
          resolve(xhr.response);
          return;
        }
      }
      reject(new Error(`XHR ${xhr.status} for ${url}`));
    };
    xhr.onerror = () => reject(new Error(`XHR error for ${url}`));
    xhr.send();
  });
}

async function fetchCachedAudioBytes(url) {
  if (rawAudioCache.has(url)) {
    return rawAudioCache.get(url);
  }
  if (rawAudioPending.has(url)) {
    return rawAudioPending.get(url);
  }

  const job = (async () => {
    let buffer = null;
    try {
      const response = await fetch(url);
      if (response.ok) {
        buffer = await response.arrayBuffer();
      }
    } catch {
      // Packaged file:// builds may reject fetch(); fall back to XHR arraybuffer.
    }

    if (!buffer) {
      buffer = await loadArrayBufferXhr(url);
    }

    rawAudioCache.set(url, buffer);
    return buffer;
  })().finally(() => {
    rawAudioPending.delete(url);
  });

  rawAudioPending.set(url, job);
  return job;
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * Zero-asset + preloaded MP3 Web Audio API horror soundscape synthesizer.
 * Lazily unlocks on first user gesture and cleans up all nodes on pause/end/destroy.
 */
export class HorrorAudio {
  #ctx = null;
  #masterGain = null;
  #compressor = null;
  #visorFilter = null;
  #stalkerPanner = null;
  #heartbeatGain = null;
  #droneOscA = null;
  #droneOscB = null;
  #droneFilter = null;
  #droneGain = null;
  #droneBufferSource = null;
  #droneBufferGain = null;
  #sirenSource = null;
  #sirenFilter = null;
  #sirenGain = null;
  #evacuationSirenActive = false;
  #noiseBuffer = null;
  #decodedBuffers = new Map();
  #decodePending = new Map();
  #activeSources = new Set();
  #activePanners = new Set();
  #heartbeatTimerMs = 0;
  #footstepTimerMs = 0;
  #scareTimerSec = 0;
  #nextScareSec = randomRange(14, 26);
  #whisperTimerSec = 0;
  #nextWhisperSec = 15;
  #whisperActive = false;
  #lastStepAudioTime = -10;
  #lastBoneCrackTime = -10;
  #lastLurkFleshTime = -10;
  #lastGlassTime = -10;
  #lastWaterTime = -10;
  #lastSparksTime = -10;
  #wasInStepRange = false;
  #masterVolume = 0.75;
  #paused = false;
  #ended = false;
  #destroyed = false;

  async preloadAssets() {
    if (this.#destroyed) return;

    const entries = Object.entries(AUDIO_FILES);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const bytes = await fetchCachedAudioBytes(url);
          if (this.#destroyed || !this.#ctx || this.#decodedBuffers.has(key)) {
            return;
          }
          if (this.#decodePending.has(key)) {
            await this.#decodePending.get(key);
            return;
          }

          const decodeJob = this.#ctx
            .decodeAudioData(bytes.slice(0))
            .then((decoded) => {
              if (!this.#destroyed && decoded) {
                this.#decodedBuffers.set(key, decoded);
                if (
                  key === 'industrial_drone' &&
                  !this.#paused &&
                  !this.#ended &&
                  this.#ctx?.state === 'running'
                ) {
                  this.#startDroneLoop();
                } else if (
                  key === 'warning_siren_loopable' &&
                  this.#evacuationSirenActive &&
                  !this.#paused &&
                  !this.#ended &&
                  this.#ctx?.state === 'running'
                ) {
                  this.#startSirenLoopNode();
                }
              }
            })
            .catch((err) => {
              console.warn(`[HorrorAudio] Failed decoding ${key}:`, err);
            })
            .finally(() => {
              this.#decodePending.delete(key);
            });

          this.#decodePending.set(key, decodeJob);
          await decodeJob;
        } catch (err) {
          console.warn(`[HorrorAudio] Failed loading ${key}:`, err);
        }
      }),
    );
  }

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
      this.#stopDroneLoop();
      this.#stopSirenLoopNode();
      this.#stopAllActiveOneShots();
      if (this.#heartbeatGain) {
        this.#heartbeatGain.gain.cancelScheduledValues(now);
        this.#heartbeatGain.gain.setValueAtTime(0, now);
      }
      if (this.#masterGain) {
        this.#masterGain.gain.setTargetAtTime(0, now, 0.02);
      }
      if (this.#ctx.state === 'running') {
        this.#ctx.suspend().catch(() => {});
      }
    } else {
      if (this.#ctx.state === 'suspended') {
        this.#ctx
          .resume()
          .then(() => {
            if (!this.#destroyed && !this.#paused && !this.#ended) {
              this.#startDroneLoop();
              if (this.#evacuationSirenActive) {
                this.#startSirenLoopNode();
              }
            }
          })
          .catch(() => {});
      } else if (!this.#ended) {
        this.#startDroneLoop();
        if (this.#evacuationSirenActive) {
          this.#startSirenLoopNode();
        }
      }
      if (this.#heartbeatGain && !this.#ended) {
        this.#heartbeatGain.gain.cancelScheduledValues(now);
        this.#heartbeatGain.gain.setValueAtTime(1, now);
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

      this.#compressor = this.#ctx.createDynamicsCompressor();
      this.#compressor.threshold.value = -12;
      this.#compressor.knee.value = 12;
      this.#compressor.ratio.value = 4;
      this.#compressor.attack.value = 0.005;
      this.#compressor.release.value = 0.15;
      this.#compressor.connect(this.#masterGain);

      this.#visorFilter = this.#ctx.createBiquadFilter();
      this.#visorFilter.type = 'lowpass';
      this.#visorFilter.frequency.value = 8500;
      this.#visorFilter.Q.value = 0.9;
      this.#visorFilter.connect(this.#compressor);

      if (typeof this.#ctx.createPanner === 'function') {
        const panner = this.#ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 2.2;
        panner.maxDistance = 22.0;
        panner.rolloffFactor = 1.35;
        panner.coneInnerAngle = 360;
        panner.coneOuterAngle = 360;
        panner.coneOuterGain = 1;
        this.#setPannerPosition(panner, 0, 1.35, -18);
        panner.connect(this.#visorFilter);
        this.#stalkerPanner = panner;
      }

      this.#heartbeatGain = this.#ctx.createGain();
      this.#heartbeatGain.gain.value = this.#paused || this.#ended ? 0 : 1;
      this.#heartbeatGain.connect(this.#compressor);

      this.#startCorridorDrone();
      this.#noiseBuffer = this.#createNoiseBuffer(1.0);
    }

    if (!this.#paused && this.#ctx.state === 'suspended') {
      this.#ctx
        .resume()
        .then(() => {
          if (!this.#destroyed && !this.#paused && !this.#ended) {
            this.#startDroneLoop();
          }
        })
        .catch(() => {});
    }

    void this.preloadAssets();
  }

  setEnded(ended) {
    this.#ended = Boolean(ended);
    this.#heartbeatTimerMs = 0;
    this.#footstepTimerMs = 0;
    this.#lastStepAudioTime = -10;
    this.#lastBoneCrackTime = -10;
    this.#lastLurkFleshTime = -10;
    this.#lastGlassTime = -10;
    this.#lastWaterTime = -10;
    this.#lastSparksTime = -10;
    this.#wasInStepRange = false;
    if (this.#ended) {
      this.#evacuationSirenActive = false;
      this.#stopDroneLoop();
      this.#stopSirenLoopNode();
      this.#stopAllActiveOneShots();
    }
    if (this.#destroyed || !this.#ctx) return;

    const now = this.#ctx.currentTime;
    if (this.#heartbeatGain) {
      this.#heartbeatGain.gain.cancelScheduledValues(now);
      this.#heartbeatGain.gain.setValueAtTime(this.#ended ? 0 : 1, now);
    }
    if (this.#droneGain) {
      this.#droneGain.gain.cancelScheduledValues(now);
      const restSynth = this.#decodedBuffers.has('industrial_drone')
        ? 0.025
        : 0.055;
      this.#droneGain.gain.setTargetAtTime(
        this.#ended ? 0 : restSynth,
        now,
        0.04,
      );
    }
    if (this.#visorFilter) {
      this.#visorFilter.frequency.setTargetAtTime(8500, now, 0.06);
    }
  }

  /** Reset transient filter/cadence state on retry without closing the unlocked AudioContext. */
  reset() {
    this.#heartbeatTimerMs = 0;
    this.#footstepTimerMs = 0;
    this.#scareTimerSec = 0;
    this.#nextScareSec = randomRange(14, 26);
    this.#whisperTimerSec = 0;
    this.#nextWhisperSec = 15;
    this.#lastStepAudioTime = -10;
    this.#lastBoneCrackTime = -10;
    this.#lastLurkFleshTime = -10;
    this.#lastGlassTime = -10;
    this.#lastWaterTime = -10;
    this.#lastSparksTime = -10;
    this.#wasInStepRange = false;
    this.#evacuationSirenActive = false;
    this.#paused = false;
    this.#ended = false;
    this.#stopSirenLoopNode();
    this.#stopAllActiveOneShots();
    if (this.#destroyed || !this.#ctx || !this.#visorFilter) return;

    const now = this.#ctx.currentTime;
    this.#visorFilter.frequency.setTargetAtTime(8500, now, 0.05);
    if (this.#heartbeatGain) {
      this.#heartbeatGain.gain.cancelScheduledValues(now);
      this.#heartbeatGain.gain.setValueAtTime(1, now);
    }
    if (this.#droneGain) {
      const hasRealDrone = this.#decodedBuffers.has('industrial_drone');
      this.#droneGain.gain.setTargetAtTime(
        hasRealDrone ? 0.025 : 0.055,
        now,
        0.06,
      );
    }
    if (this.#masterGain) {
      this.#masterGain.gain.setTargetAtTime(
        this.#masterVolume * 0.85,
        now,
        0.03,
      );
    }
    if (this.#ctx.state === 'suspended') {
      this.#ctx
        .resume()
        .then(() => {
          if (!this.#destroyed && !this.#paused && !this.#ended) {
            this.#startDroneLoop();
          }
        })
        .catch(() => {});
    } else {
      this.#startDroneLoop();
    }
  }

  update(
    deltaMs,
    {
      mode,
      isHoldingBreath,
      pulseBpm,
      oxygen,
      stalkerDistance,
      stalkerMoving,
      stalkerState,
    },
  ) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const holdCutoff = isHoldingBreath ? 500 : 8500;
    const o2 =
      typeof oxygen === 'number' ? Math.max(0, Math.min(100, oxygen)) : 100;
    let hypoxiaCutoff = 8500;
    if (o2 < 40) {
      const ratio = o2 / 40;
      hypoxiaCutoff = 440 + (8500 - 440) * (ratio * ratio);
    }
    const targetCutoff = Math.min(holdCutoff, hypoxiaCutoff);
    this.#visorFilter.frequency.setTargetAtTime(targetCutoff, now, 0.08);

    // Heartbeat cadence tracks live pulseBpm (falling back to dynamic proximity tension in mock mode).
    const proxHeart = Math.max(0, Math.min(1, 1 - stalkerDistance / 18));
    const tensionBpm =
      70 +
      proxHeart * 72 +
      (stalkerState === 'CHASE' ? 18 : stalkerState === 'INVESTIGATE' ? 8 : 0);
    const liveBpmValid = mode === 'live' && pulseBpm > 0;
    const cadenceBpm = liveBpmValid ? pulseBpm : tensionBpm;
    const bpmStress =
      liveBpmValid && pulseBpm > 90 ? Math.min(1, (pulseBpm - 90) / 45) : 0;
    const holdStress = isHoldingBreath ? 0.32 : 0;
    const o2Stress = o2 < 65 ? ((65 - o2) / 65) * 0.72 : 0;
    const heartStress = Math.max(proxHeart, bpmStress, holdStress, o2Stress);

    const hasRealDrone = Boolean(this.#droneBufferSource);
    const stressClamp = Math.min(1, heartStress);
    if (this.#droneGain) {
      const baseSynth = hasRealDrone ? 0.025 : 0.055;
      const duckedDrone =
        baseSynth - stressClamp * (hasRealDrone ? 0.01 : 0.023);
      this.#droneGain.gain.setTargetAtTime(duckedDrone, now, 0.12);
    }
    if (this.#droneBufferGain) {
      const duckedLoop = 0.16 - stressClamp * 0.05;
      this.#droneBufferGain.gain.setTargetAtTime(duckedLoop, now, 0.15);
    }

    if (heartStress <= 0.02) {
      this.#heartbeatTimerMs = 0;
    } else {
      const beatIntervalMs = 60000 / Math.max(45, Math.min(175, cadenceBpm));
      this.#heartbeatTimerMs += deltaMs;
      if (this.#heartbeatTimerMs >= beatIntervalMs) {
        this.#heartbeatTimerMs %= beatIntervalMs;
        const beatGain = 0.28 + Math.min(1, heartStress) * 0.34;
        this.#playHeartbeat(beatGain);
      }
    }

    // Stalker heavy footsteps scale smoothly from slow patrol thuds to urgent CHASE stomps.
    if (stalkerMoving && stalkerDistance < 22) {
      const isChase = stalkerState === 'CHASE';
      const stepIntervalMs = isChase
        ? 330
        : stalkerState === 'INVESTIGATE'
          ? 490
          : stalkerState === 'SEARCH'
            ? 640
            : 720;
      const stepProximity = 1 - stalkerDistance / 22;

      if (!this.#wasInStepRange) {
        this.#wasInStepRange = true;
        this.#footstepTimerMs = 0;
        if (now - this.#lastStepAudioTime >= 0.3) {
          this.#lastStepAudioTime = now;
          this.playFootstep(stepProximity, isChase);
        }
      } else {
        this.#footstepTimerMs += deltaMs;
        if (this.#footstepTimerMs >= stepIntervalMs) {
          this.#footstepTimerMs %= stepIntervalMs;
          if (now - this.#lastStepAudioTime >= 0.3) {
            this.#lastStepAudioTime = now;
            this.playFootstep(stepProximity, isChase);
          }
        }
      }
    } else {
      this.#wasInStepRange = false;
      this.#footstepTimerMs = 0;
    }

    const dtSec = deltaMs / 1000;
    this.#scareTimerSec += dtSec;
    if (this.#scareTimerSec >= this.#nextScareSec) {
      this.#scareTimerSec = 0;
      this.#nextScareSec = randomRange(14, 28);
      this.#playRandomIndustrialScare();
    }

    if (!this.#whisperActive) {
      this.#whisperTimerSec += dtSec;
      if (this.#whisperTimerSec >= this.#nextWhisperSec) {
        this.#whisperTimerSec = 0;
        this.#nextWhisperSec = randomRange(38, 60);
        this.#playPassingWhisper();
      }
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
    gain.connect(this.#compressor);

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
    gain.connect(this.#compressor);

    osc.start(now);
    oscSub.start(now);
    osc.stop(now + 0.27);
    oscSub.stop(now + 0.27);
  }

  /**
   * Syncs the Web Audio AudioListener with Phaser World3D's right-handed camera
   * (-Z forward, +X right, +Y up at yaw = 0, pitch = 0). Zero allocations.
   */
  updateListener(px, py, pz, yaw, pitch) {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;
    const listener = this.#ctx.listener;
    if (!listener) return;

    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);

    const fwdX = -sinYaw * cosPitch;
    const fwdY = sinPitch;
    const fwdZ = -cosYaw * cosPitch;
    // up = right x fwd, where right = (cosYaw, 0, -sinYaw)
    const upX = sinYaw * sinPitch;
    const upY = cosPitch;
    const upZ = cosYaw * sinPitch;

    if (listener.positionX) {
      const now = this.#ctx.currentTime;
      listener.positionX.setValueAtTime(px, now);
      listener.positionY.setValueAtTime(py, now);
      listener.positionZ.setValueAtTime(pz, now);
      listener.forwardX.setValueAtTime(fwdX, now);
      listener.forwardY.setValueAtTime(fwdY, now);
      listener.forwardZ.setValueAtTime(fwdZ, now);
      listener.upX.setValueAtTime(upX, now);
      listener.upY.setValueAtTime(upY, now);
      listener.upZ.setValueAtTime(upZ, now);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(px, py, pz);
      if (typeof listener.setOrientation === 'function') {
        listener.setOrientation(fwdX, fwdY, fwdZ, upX, upY, upZ);
      }
    }
  }

  /** Updates the shared HRTF PannerNode position for Stalker cues. Zero allocations. */
  updateStalkerPosition(sx, sy, sz) {
    if (this.#destroyed || !this.#ctx || !this.#stalkerPanner) return;
    this.#setPannerPosition(this.#stalkerPanner, sx, sy, sz);
  }

  playFootstep(proximity, isChase = false) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }
    const hasSpatial = Boolean(this.#stalkerPanner);
    const destNode = this.#stalkerPanner || this.#visorFilter;
    if (!destNode) return;

    // Safeguard 1: let #stalkerPanner handle inverse distance rolloff (no double attenuation).
    const clamped = Math.max(0.05, Math.min(1, proximity));
    const curved = Math.pow(clamped, 0.8);
    const chaseBoost = isChase ? 1.25 : 1.0;
    const thudLevel = hasSpatial
      ? isChase
        ? 0.56
        : 0.42
      : Math.min(0.46, curved * 0.34 * chaseBoost);
    const gritLevel = hasSpatial
      ? isChase
        ? 0.42
        : 0.3
      : Math.min(0.36, curved * 0.24 * chaseBoost);

    const now = this.#ctx.currentTime;

    // Layer 1: Heavy low thud (85 Hz -> 38 Hz hybrid)
    const oscTri = this.#ctx.createOscillator();
    const oscSub = this.#ctx.createOscillator();
    const thudGain = this.#ctx.createGain();

    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(85, now);
    oscTri.frequency.exponentialRampToValueAtTime(38, now + 0.15);

    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(72, now);
    oscSub.frequency.exponentialRampToValueAtTime(34, now + 0.16);

    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(thudLevel, now + 0.01);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    oscTri.connect(thudGain);
    oscSub.connect(thudGain);
    thudGain.connect(destNode);

    const triEntry = {
      source: oscTri,
      nodes: [oscTri, thudGain],
      kind: 'step',
    };
    const subEntry = {
      source: oscSub,
      nodes: [oscSub],
      kind: 'step',
    };
    this.#activeSources.add(triEntry);
    this.#activeSources.add(subEntry);
    oscTri.onended = () => {
      this.#releaseActiveEntry(triEntry);
    };
    oscSub.onended = () => {
      this.#releaseActiveEntry(subEntry);
    };

    oscTri.start(now);
    oscSub.start(now);
    oscTri.stop(now + 0.19);
    oscSub.stop(now + 0.19);

    // Layer 2: Filtered grit/impact transient (280-750 Hz) so steps cut through drone
    if (this.#noiseBuffer) {
      const grit = this.#ctx.createBufferSource();
      grit.buffer = this.#noiseBuffer;

      const bp = this.#ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(750, now);
      bp.frequency.exponentialRampToValueAtTime(280, now + 0.07);
      bp.Q.value = 1.4;

      const gritGain = this.#ctx.createGain();
      gritGain.gain.setValueAtTime(0.001, now);
      gritGain.gain.linearRampToValueAtTime(gritLevel, now + 0.006);
      gritGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

      grit.connect(bp);
      bp.connect(gritGain);
      gritGain.connect(destNode);

      const gritEntry = {
        source: grit,
        nodes: [grit, bp, gritGain],
        kind: 'step',
      };
      this.#activeSources.add(gritEntry);
      grit.onended = () => {
        this.#releaseActiveEntry(gritEntry);
      };

      grit.start(now);
      grit.stop(now + 0.095);
    }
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
      gain.connect(this.#compressor);

      const entry = { source: osc, nodes: [osc, gain], kind: 'jumpscare' };
      this.#activeSources.add(entry);
      osc.onended = () => {
        for (let n = 0; n < entry.nodes.length; n += 1) {
          try {
            entry.nodes[n].disconnect();
          } catch {
            // Ignore disconnect errors on cleanup.
          }
        }
        this.#activeSources.delete(entry);
      };

      osc.start(now);
      osc.stop(now + 0.72);
    }
  }

  /** Full-impact jumpscare sting + Web Audio scheduled flesh tail (bypasses #visorFilter). */
  playJumpscare() {
    if (
      this.#destroyed ||
      this.#paused ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    this.#stopDroneLoop();
    this.#stopAllActiveOneShots();

    const now = this.#ctx.currentTime;
    if (this.#droneGain) {
      this.#droneGain.gain.cancelScheduledValues(now);
      this.#droneGain.gain.setTargetAtTime(0, now, 0.02);
    }
    const jumpBuf = this.#decodedBuffers.get('jumpscare');
    if (jumpBuf) {
      this.#playSlicedBuffer({
        buffer: jumpBuf,
        startTime: now,
        offsetSec: 0,
        sliceDurationSec: Math.min(1.6, jumpBuf.duration),
        playbackRate: 1.0,
        peakGain: 0.78,
        fadeInSec: 0.015,
        fadeOutSec: 0.14,
        destNode: this.#compressor,
        kind: 'jumpscare',
      });
    } else {
      this.playCaughtSting();
    }

    const fleshBuf = this.#decodedBuffers.get('zombie_eating_flesh');
    if (fleshBuf && fleshBuf.duration > 0.4) {
      const sliceLen = Math.min(1.0, fleshBuf.duration);
      const maxOffset = Math.max(0, fleshBuf.duration - sliceLen);
      this.#playSlicedBuffer({
        buffer: fleshBuf,
        startTime: now + 0.75,
        offsetSec: Math.min(0.4, maxOffset),
        sliceDurationSec: sliceLen,
        playbackRate: 0.96,
        peakGain: 0.16,
        fadeInSec: 0.12,
        fadeOutSec: 0.2,
        destNode: this.#compressor,
        kind: 'jumpscare',
      });
    }
  }

  /** Cooldown-gated 1.2-2.0s bone crack slice for STALK/CHASE/twitch transitions. */
  playBoneCrack(proximity = 0.6) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    if (now - this.#lastBoneCrackTime < 3.0) return;

    const buffer = this.#decodedBuffers.get('bone_cracking');
    if (!buffer) return;

    this.#lastBoneCrackTime = now;
    const hasSpatial = Boolean(this.#stalkerPanner);
    const clampedProx = Math.max(0.15, Math.min(1, proximity));
    const sliceLen = Math.min(randomRange(1.2, 2.0), buffer.duration);
    const maxOffset = Math.max(0, buffer.duration - sliceLen);
    this.#playSlicedBuffer({
      buffer,
      startTime: now,
      offsetSec: Math.random() * maxOffset,
      sliceDurationSec: sliceLen,
      playbackRate: randomRange(0.88, 1.1),
      peakGain: hasSpatial ? 0.34 : 0.14 + clampedProx * 0.18,
      fadeInSec: 0.04,
      fadeOutSec: 0.18,
      destNode: this.#stalkerPanner || this.#visorFilter,
      kind: 'scare',
    });
  }

  /** Rare low-volume flesh slur/lurk slice when the Stalker pauses nearby in the dark. */
  playLurkFlesh(proximity = 0.4) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    if (now - this.#lastLurkFleshTime < 10.0) return;

    const buffer = this.#decodedBuffers.get('zombie_eating_flesh');
    if (!buffer) return;

    this.#lastLurkFleshTime = now;
    const hasSpatial = Boolean(this.#stalkerPanner);
    const clampedProx = Math.max(0.1, Math.min(1, proximity));
    const sliceLen = Math.min(randomRange(1.5, 2.2), buffer.duration);
    const maxOffset = Math.max(0, buffer.duration - sliceLen);
    this.#playSlicedBuffer({
      buffer,
      startTime: now,
      offsetSec: Math.random() * maxOffset,
      sliceDurationSec: sliceLen,
      playbackRate: randomRange(0.92, 1.04),
      peakGain: hasSpatial ? 0.22 : 0.06 + clampedProx * 0.08,
      fadeInSec: 0.14,
      fadeOutSec: 0.25,
      destNode: this.#stalkerPanner || this.#visorFilter,
      kind: 'scare',
    });
  }

  /** Loud mechanical breaker throw + electrical surge crackle. */
  playBreakerClank() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;

    const latch = this.#ctx.createOscillator();
    const latchGain = this.#ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(540, now);
    latch.frequency.exponentialRampToValueAtTime(140, now + 0.045);
    latchGain.gain.setValueAtTime(0.001, now);
    latchGain.gain.linearRampToValueAtTime(0.32, now + 0.004);
    latchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    latch.connect(latchGain);
    latchGain.connect(this.#compressor);
    latch.start(now);
    latch.stop(now + 0.07);

    const clank = this.#ctx.createOscillator();
    const clankGain = this.#ctx.createGain();
    clank.type = 'square';
    clank.frequency.setValueAtTime(195, now + 0.015);
    clank.frequency.exponentialRampToValueAtTime(52, now + 0.18);
    clankGain.gain.setValueAtTime(0.001, now + 0.015);
    clankGain.gain.linearRampToValueAtTime(0.28, now + 0.025);
    clankGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    clank.connect(clankGain);
    clankGain.connect(this.#compressor);
    clank.start(now + 0.015);
    clank.stop(now + 0.24);

    if (this.#noiseBuffer) {
      const spark = this.#ctx.createBufferSource();
      spark.buffer = this.#noiseBuffer;
      const bp = this.#ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800, now + 0.02);
      bp.frequency.exponentialRampToValueAtTime(1400, now + 0.24);
      bp.Q.value = 2.4;
      const spGain = this.#ctx.createGain();
      spGain.gain.setValueAtTime(0.001, now + 0.02);
      spGain.gain.linearRampToValueAtTime(0.26, now + 0.035);
      spGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      spark.connect(bp);
      bp.connect(spGain);
      spGain.connect(this.#compressor);
      spark.start(now + 0.02);
      spark.stop(now + 0.27);
    }
  }

  /** Facility generator surge hum triggered once the final breaker unlocks the airlock. */
  playPowerSurgeHum() {
    if (this.#destroyed || !this.#ctx || this.#ctx.state !== 'running') return;

    const now = this.#ctx.currentTime;
    const filter = this.#ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(760, now + 0.85);
    filter.frequency.exponentialRampToValueAtTime(340, now + 1.35);

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);

    const oscA = this.#ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(55, now);
    oscA.frequency.exponentialRampToValueAtTime(110, now + 0.9);

    const oscB = this.#ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(82.4, now);
    oscB.frequency.exponentialRampToValueAtTime(164.8, now + 0.9);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.#compressor);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + 1.45);
    oscB.stop(now + 1.45);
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
      gain.connect(this.#compressor);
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
      gain.connect(this.#compressor);
      osc.start(start);
      osc.stop(start + 0.2);
    }
  }

  /** Distant 3D spatial metal bang (1.4-2.6s slice, low-pass tamed for earbuds). */
  playSpatialMetalBang(x, y, z, intensity = 1.0) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const buffer = this.#decodedBuffers.get('metal_bang');
    const clamped = Math.max(0.2, Math.min(1.2, intensity));
    if (buffer && buffer.duration > 0.3) {
      this.#playSpatialBuffer({
        buffer,
        x,
        y,
        z,
        sliceMin: 1.4,
        sliceMax: 2.6,
        playbackRateMin: 0.9,
        playbackRateMax: 1.06,
        peakGain: 0.34 * clamped,
        fadeInSec: 0.03,
        fadeOutSec: 0.45,
        filterType: 'lowpass',
        filterFreq: 2600,
        filterQ: 0.8,
        refDistance: 3.0,
        maxDistance: 24.0,
        rolloffFactor: 1.15,
        kind: 'spatial',
      });
      return;
    }

    this.#playSpatialMetalFallback(x, y, z, clamped);
  }

  /** Subtle 3D spatial ceiling water drip (1.2-2.2s slice). */
  playSpatialWaterDrip(x, y, z) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const buffer = this.#decodedBuffers.get('water_drip_echo');
    if (buffer && buffer.duration > 0.3) {
      this.#playSpatialBuffer({
        buffer,
        x,
        y,
        z,
        sliceMin: 1.2,
        sliceMax: 2.2,
        playbackRateMin: 0.94,
        playbackRateMax: 1.1,
        peakGain: 0.19,
        fadeInSec: 0.06,
        fadeOutSec: 0.35,
        filterType: 'lowpass',
        filterFreq: 3800,
        filterQ: 0.7,
        refDistance: 2.2,
        maxDistance: 16.0,
        rolloffFactor: 1.3,
        kind: 'spatial',
      });
      return;
    }

    this.#playSpatialDripFallback(x, y, z);
  }

  /** Distorted 3D PS1 radio static burst (1.5-3.0s slice, bandpass + high-cut). */
  playSpatialRadioStatic(x, y, z, duration = 2.0) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const buffer = this.#decodedBuffers.get('radio_static');
    const clampedDur = Math.max(1.5, Math.min(3.0, duration));
    if (buffer && buffer.duration > 0.3) {
      this.#playSpatialBuffer({
        buffer,
        x,
        y,
        z,
        sliceMin: clampedDur,
        sliceMax: clampedDur,
        playbackRateMin: 0.92,
        playbackRateMax: 1.08,
        peakGain: 0.2,
        fadeInSec: 0.12,
        fadeOutSec: 0.35,
        filterType: 'bandpass',
        filterFreq: 1400,
        filterQ: 1.1,
        refDistance: 2.4,
        maxDistance: 18.0,
        rolloffFactor: 1.25,
        kind: 'spatial',
      });
      return;
    }

    this.#playSpatialStaticFallback(x, y, z, clampedDur);
  }

  /** Procedural 3D fluorescent 60Hz/120Hz ballast buzz-flicker followed by filament pop. */
  playSpatialLightPop(x, y, z) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running' ||
      !this.#visorFilter
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const panner = this.#createSpatialPanner(x, y, z, 2.6, 18.0, 1.25);
    const destNode = panner || this.#visorFilter;
    const pannerGroup = panner ? { panner, remaining: 0 } : null;
    if (panner) {
      this.#activePanners.add(panner);
    }

    const trackNode = (source, nodes) => {
      if (pannerGroup) pannerGroup.remaining += 1;
      const entry = {
        source,
        nodes,
        kind: 'spatial',
        pannerGroup,
      };
      this.#activeSources.add(entry);
      source.onended = () => {
        this.#releaseActiveEntry(entry);
      };
    };

    // 60Hz / 120Hz sputtering fluorescent ballast buzz (~0.62s).
    const buzzA = this.#ctx.createOscillator();
    const buzzB = this.#ctx.createOscillator();
    const buzzFilter = this.#ctx.createBiquadFilter();
    const buzzGain = this.#ctx.createGain();
    buzzA.type = 'sawtooth';
    buzzA.frequency.setValueAtTime(60, now);
    buzzB.type = 'square';
    buzzB.frequency.setValueAtTime(120, now);
    buzzFilter.type = 'bandpass';
    buzzFilter.frequency.setValueAtTime(1150, now);
    buzzFilter.Q.value = 1.4;

    buzzGain.gain.setValueAtTime(0.001, now);
    buzzGain.gain.linearRampToValueAtTime(0.09, now + 0.05);
    buzzGain.gain.setValueAtTime(0.015, now + 0.16);
    buzzGain.gain.linearRampToValueAtTime(0.11, now + 0.24);
    buzzGain.gain.setValueAtTime(0.02, now + 0.36);
    buzzGain.gain.linearRampToValueAtTime(0.12, now + 0.5);
    buzzGain.gain.exponentialRampToValueAtTime(0.001, now + 0.63);

    buzzA.connect(buzzFilter);
    buzzB.connect(buzzFilter);
    buzzFilter.connect(buzzGain);
    buzzGain.connect(destNode);

    trackNode(buzzA, [buzzA, buzzFilter, buzzGain]);
    trackNode(buzzB, [buzzB]);

    buzzA.start(now);
    buzzB.start(now);
    buzzA.stop(now + 0.64);
    buzzB.stop(now + 0.64);

    // Crisp filament pop transient at end of flicker (~0.62s).
    if (this.#noiseBuffer) {
      const pop = this.#ctx.createBufferSource();
      pop.buffer = this.#noiseBuffer;
      const popFilter = this.#ctx.createBiquadFilter();
      popFilter.type = 'bandpass';
      popFilter.frequency.setValueAtTime(2200, now + 0.62);
      popFilter.frequency.exponentialRampToValueAtTime(520, now + 0.72);
      popFilter.Q.value = 1.6;
      const popGain = this.#ctx.createGain();
      popGain.gain.setValueAtTime(0.001, now + 0.61);
      popGain.gain.linearRampToValueAtTime(0.32, now + 0.625);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

      pop.connect(popFilter);
      popFilter.connect(popGain);
      popGain.connect(destNode);
      trackNode(pop, [pop, popFilter, popGain]);
      pop.start(now + 0.61);
      pop.stop(now + 0.8);
    }
  }

  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#stopDroneLoop();
    this.#stopSirenLoopNode();
    this.#stopAllActiveOneShots();
    this.#evacuationSirenActive = false;
    this.#decodedBuffers.clear();
    this.#decodePending.clear();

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
      this.#stalkerPanner?.disconnect();
      this.#visorFilter?.disconnect();
      this.#heartbeatGain?.disconnect();
      this.#compressor?.disconnect();
      this.#masterGain?.disconnect();
    } catch {
      // Ignore disconnect errors on teardown.
    }

    if (this.#ctx) {
      this.#ctx.close().catch(() => {});
    }

    this.#ctx = null;
    this.#masterGain = null;
    this.#compressor = null;
    this.#stalkerPanner = null;
    this.#visorFilter = null;
    this.#heartbeatGain = null;
    this.#droneOscA = null;
    this.#droneOscB = null;
    this.#droneFilter = null;
    this.#droneGain = null;
    this.#noiseBuffer = null;
  }

  /** Randomized 0.6-1.0s broken glass crunch routed through #visorFilter. */
  playGlassCrunch() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    if (now - this.#lastGlassTime < 0.42) return;
    this.#lastGlassTime = now;

    const buffer = this.#decodedBuffers.get('broken_glass_walk');
    if (buffer && buffer.duration > 0.2) {
      const sliceLen = Math.min(randomRange(0.6, 1.0), buffer.duration);
      const maxOffset = Math.max(0, buffer.duration - sliceLen);
      this.#playSlicedBuffer({
        buffer,
        startTime: now,
        offsetSec: Math.random() * maxOffset,
        sliceDurationSec: sliceLen,
        playbackRate: randomRange(0.92, 1.08),
        peakGain: 0.34,
        fadeInSec: 0.015,
        fadeOutSec: 0.08,
        destNode: this.#visorFilter,
        kind: 'hazard',
      });
      return;
    }

    // Procedural crystalline crunch fallback if MP3 failed to decode.
    if (this.#noiseBuffer && this.#visorFilter) {
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#noiseBuffer;
      const hp = this.#ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2400, now);
      const gain = this.#ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(this.#visorFilter);
      src.start(now);
      src.stop(now + 0.26);
    }
  }

  /** Randomized 0.5-0.8s standing-water puddle step routed through #visorFilter. */
  playWaterStep() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    if (now - this.#lastWaterTime < 0.46) return;
    this.#lastWaterTime = now;

    const buffer = this.#decodedBuffers.get('water_step_puddle');
    if (buffer && buffer.duration > 0.2) {
      const sliceLen = Math.min(randomRange(0.5, 0.8), buffer.duration);
      const maxOffset = Math.max(0, buffer.duration - sliceLen);
      this.#playSlicedBuffer({
        buffer,
        startTime: now,
        offsetSec: Math.random() * maxOffset,
        sliceDurationSec: sliceLen,
        playbackRate: randomRange(0.92, 1.08),
        peakGain: 0.28,
        fadeInSec: 0.02,
        fadeOutSec: 0.09,
        destNode: this.#visorFilter,
        kind: 'hazard',
      });
      return;
    }

    if (this.#noiseBuffer && this.#visorFilter) {
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#noiseBuffer;
      const bp = this.#ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(880, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.22);
      bp.Q.value = 1.6;
      const gain = this.#ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.#visorFilter);
      src.start(now);
      src.stop(now + 0.27);
    }
  }

  /** Plays the opening slice (0.0s - ~2.0s) of metal_locker.mp3 routed through #visorFilter. */
  playLockerOpen() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const buffer = this.#decodedBuffers.get('metal_locker');
    if (buffer && buffer.duration > 0.25) {
      const sliceLen = Math.min(2.0, buffer.duration);
      this.#playSlicedBuffer({
        buffer,
        startTime: now,
        offsetSec: 0,
        sliceDurationSec: sliceLen,
        playbackRate: randomRange(0.96, 1.04),
        peakGain: 0.36,
        fadeInSec: 0.015,
        fadeOutSec: 0.16,
        destNode: this.#visorFilter,
        kind: 'locker',
      });
      return;
    }

    this.#playMetallicCreakFallback(now, 210, 145);
  }

  /** Plays the closing clank slice (2.5s+) of metal_locker.mp3 routed through #visorFilter. */
  playLockerClose() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const buffer = this.#decodedBuffers.get('metal_locker');
    if (buffer && buffer.duration > 2.75) {
      const offsetSec = 2.5;
      const sliceLen = Math.min(
        2.6,
        Math.max(0.2, buffer.duration - offsetSec),
      );
      this.#playSlicedBuffer({
        buffer,
        startTime: now,
        offsetSec,
        sliceDurationSec: sliceLen,
        playbackRate: randomRange(0.96, 1.04),
        peakGain: 0.36,
        fadeInSec: 0.03,
        fadeOutSec: 0.18,
        destNode: this.#visorFilter,
        kind: 'locker',
      });
      return;
    }

    this.#playMetallicCreakFallback(now, 165, 82);
  }

  /** Cooldown-gated (>= 1.1s) randomized 0.8-1.5s electrical arc slice through #visorFilter. */
  playElectricSparks(intensity = 1.0) {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    if (now - this.#lastSparksTime < 1.1) return;
    this.#lastSparksTime = now;

    const clamped = Math.max(0.25, Math.min(1.25, intensity));
    const buffer = this.#decodedBuffers.get('electric_sparks');
    if (buffer && buffer.duration > 0.3) {
      const sliceLen = Math.min(randomRange(0.8, 1.5), buffer.duration);
      const maxOffset = Math.max(0, buffer.duration - sliceLen);
      this.#playSlicedBuffer({
        buffer,
        startTime: now,
        offsetSec: Math.random() * maxOffset,
        sliceDurationSec: sliceLen,
        playbackRate: randomRange(0.94, 1.08),
        peakGain: 0.24 * clamped,
        fadeInSec: 0.02,
        fadeOutSec: 0.14,
        destNode: this.#visorFilter,
        kind: 'sparks',
      });
      return;
    }

    if (this.#noiseBuffer && this.#visorFilter) {
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#noiseBuffer;
      const bp = this.#ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3400, now);
      bp.Q.value = 3.2;
      const gain = this.#ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18 * clamped, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.#visorFilter);
      src.start(now);
      src.stop(now + 0.24);
    }
  }

  /** Plays heavy airlock_door.mp3 impact when Phase 3 evacuation unlocks the exit. */
  playAirlockUnlock() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.#ctx.currentTime;
    const buffer = this.#decodedBuffers.get('airlock_door');
    if (buffer && buffer.duration > 0.15) {
      this.#playSlicedBuffer({
        buffer,
        startTime: now,
        offsetSec: 0,
        sliceDurationSec: Math.min(1.2, buffer.duration),
        playbackRate: 0.98,
        peakGain: 0.44,
        fadeInSec: 0.01,
        fadeOutSec: 0.12,
        destNode: this.#visorFilter,
        kind: 'airlock',
      });
      return;
    }

    this.#playMetallicCreakFallback(now, 140, 58);
  }

  #playMetallicCreakFallback(now, startFreq, endFreq) {
    if (!this.#ctx || !this.#visorFilter) return;
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.26);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.#visorFilter);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Loops warning_siren_loopable.mp3 through #visorFilter when all 3 breakers unlock the airlock. */
  startEvacuationSiren() {
    if (this.#destroyed || this.#ended) return;
    this.#evacuationSirenActive = true;
    if (!this.#paused && this.#ctx?.state === 'running') {
      this.#startSirenLoopNode();
    }
  }

  stopEvacuationSiren() {
    this.#evacuationSirenActive = false;
    this.#stopSirenLoopNode();
  }

  #startSirenLoopNode() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#evacuationSirenActive ||
      !this.#ctx ||
      !this.#visorFilter
    ) {
      return;
    }
    const buffer = this.#decodedBuffers.get('warning_siren_loopable');
    if (!buffer) return;

    this.#stopSirenLoopNode();

    const now = this.#ctx.currentTime;
    const src = this.#ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.#ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.Q.value = 0.7;

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.35);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.#visorFilter);
    src.start(now);

    this.#sirenSource = src;
    this.#sirenFilter = filter;
    this.#sirenGain = gain;
  }

  #stopSirenLoopNode() {
    if (this.#sirenSource) {
      try {
        this.#sirenSource.stop();
      } catch {
        // Ignore already stopped siren source
      }
      try {
        this.#sirenSource.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.#sirenSource = null;
    }
    if (this.#sirenFilter) {
      try {
        this.#sirenFilter.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.#sirenFilter = null;
    }
    if (this.#sirenGain) {
      try {
        this.#sirenGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.#sirenGain = null;
    }
  }

  #startDroneLoop() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      !this.#visorFilter
    ) {
      return;
    }
    const buffer = this.#decodedBuffers.get('industrial_drone');
    if (!buffer) return;

    this.#stopDroneLoop();

    const now = this.#ctx.currentTime;
    const src = this.#ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.65);

    src.connect(gain);
    gain.connect(this.#visorFilter);
    src.start(now);

    this.#droneBufferSource = src;
    this.#droneBufferGain = gain;
  }

  #stopDroneLoop() {
    if (this.#droneBufferSource) {
      try {
        this.#droneBufferSource.stop();
      } catch {
        // Ignore already stopped source
      }
      try {
        this.#droneBufferSource.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.#droneBufferSource = null;
    }
    if (this.#droneBufferGain) {
      try {
        this.#droneBufferGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.#droneBufferGain = null;
    }
  }

  #setPannerPosition(panner, x, y, z) {
    if (!panner || !this.#ctx) return;
    if (panner.positionX) {
      const now = this.#ctx.currentTime;
      panner.positionX.setValueAtTime(x, now);
      panner.positionY.setValueAtTime(y, now);
      panner.positionZ.setValueAtTime(z, now);
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(x, y, z);
    }
  }

  #createSpatialPanner(x, y, z, refDist, maxDist, rolloff) {
    if (
      !this.#ctx ||
      !this.#visorFilter ||
      typeof this.#ctx.createPanner !== 'function'
    ) {
      return null;
    }
    const panner = this.#ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = rolloff;
    panner.coneInnerAngle = 360;
    panner.coneOuterAngle = 360;
    panner.coneOuterGain = 1;
    this.#setPannerPosition(panner, x, y, z);
    panner.connect(this.#visorFilter);
    return panner;
  }

  #releaseActiveEntry(entry) {
    for (let i = 0; i < entry.nodes.length; i += 1) {
      try {
        entry.nodes[i].disconnect();
      } catch {
        // Ignore disconnect errors on cleanup.
      }
    }
    if (entry.pannerGroup) {
      entry.pannerGroup.remaining -= 1;
      if (entry.pannerGroup.remaining <= 0) {
        try {
          entry.pannerGroup.panner.disconnect();
        } catch {
          // Ignore disconnect errors on cleanup.
        }
        this.#activePanners.delete(entry.pannerGroup.panner);
      }
    }
    this.#activeSources.delete(entry);
  }

  #playSpatialBuffer({
    buffer,
    x,
    y,
    z,
    sliceMin,
    sliceMax,
    playbackRateMin,
    playbackRateMax,
    peakGain,
    fadeInSec,
    fadeOutSec,
    filterType,
    filterFreq,
    filterQ,
    refDistance,
    maxDistance,
    rolloffFactor,
    kind,
  }) {
    if (!this.#ctx || !this.#visorFilter || !buffer) return;

    const now = this.#ctx.currentTime;
    const sliceLen = Math.min(randomRange(sliceMin, sliceMax), buffer.duration);
    const maxOffset = Math.max(0, buffer.duration - sliceLen);
    const offsetSec = Math.random() * maxOffset;
    const playbackRate = randomRange(playbackRateMin, playbackRateMax);
    const effectiveDur = Math.max(0.15, sliceLen / playbackRate);
    const fadeIn = Math.min(fadeInSec, effectiveDur * 0.3);
    const fadeOut = Math.min(fadeOutSec, effectiveDur * 0.45);
    const fadeOutStart = Math.max(
      now + fadeIn + 0.01,
      now + effectiveDur - fadeOut,
    );

    const src = this.#ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(playbackRate, now);

    const filter = this.#ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = filterQ;

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + fadeIn);
    gain.gain.setValueAtTime(peakGain, fadeOutStart);
    gain.gain.exponentialRampToValueAtTime(0.001, now + effectiveDur);

    const panner = this.#createSpatialPanner(
      x,
      y,
      z,
      refDistance,
      maxDistance,
      rolloffFactor,
    );
    const nodes = panner ? [src, filter, gain, panner] : [src, filter, gain];
    if (panner) {
      this.#activePanners.add(panner);
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner || this.#visorFilter);

    const entry = {
      source: src,
      nodes,
      kind,
      pannerGroup: panner ? { panner, remaining: 1 } : null,
    };
    this.#activeSources.add(entry);
    src.onended = () => {
      this.#releaseActiveEntry(entry);
    };

    src.start(now, offsetSec, sliceLen);
  }

  #playSpatialMetalFallback(x, y, z, intensity) {
    if (!this.#ctx || !this.#visorFilter) return;
    const now = this.#ctx.currentTime;
    const panner = this.#createSpatialPanner(x, y, z, 3.0, 24.0, 1.15);
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(78, now + 0.45);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2 * intensity, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(gain);
    gain.connect(panner || this.#visorFilter);
    if (panner) this.#activePanners.add(panner);
    const entry = {
      source: osc,
      nodes: panner ? [osc, gain, panner] : [osc, gain],
      kind: 'spatial',
      pannerGroup: panner ? { panner, remaining: 1 } : null,
    };
    this.#activeSources.add(entry);
    osc.onended = () => this.#releaseActiveEntry(entry);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  #playSpatialDripFallback(x, y, z) {
    if (!this.#ctx || !this.#visorFilter) return;
    const now = this.#ctx.currentTime;
    const panner = this.#createSpatialPanner(x, y, z, 2.2, 16.0, 1.3);
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(panner || this.#visorFilter);
    if (panner) this.#activePanners.add(panner);
    const entry = {
      source: osc,
      nodes: panner ? [osc, gain, panner] : [osc, gain],
      kind: 'spatial',
      pannerGroup: panner ? { panner, remaining: 1 } : null,
    };
    this.#activeSources.add(entry);
    osc.onended = () => this.#releaseActiveEntry(entry);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  #playSpatialStaticFallback(x, y, z, duration) {
    if (!this.#ctx || !this.#visorFilter || !this.#noiseBuffer) return;
    const now = this.#ctx.currentTime;
    const panner = this.#createSpatialPanner(x, y, z, 2.4, 18.0, 1.25);
    const src = this.#ctx.createBufferSource();
    src.buffer = this.#noiseBuffer;
    src.loop = true;
    const filter = this.#ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.Q.value = 1.1;
    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner || this.#visorFilter);
    if (panner) this.#activePanners.add(panner);
    const entry = {
      source: src,
      nodes: panner ? [src, filter, gain, panner] : [src, filter, gain],
      kind: 'spatial',
      pannerGroup: panner ? { panner, remaining: 1 } : null,
    };
    this.#activeSources.add(entry);
    src.onended = () => this.#releaseActiveEntry(entry);
    src.start(now);
    src.stop(now + duration + 0.04);
  }

  #stopAllActiveOneShots() {
    this.#whisperActive = false;
    for (const entry of this.#activeSources) {
      try {
        entry.source.onended = null;
        entry.source.stop();
      } catch {
        // Ignore stop errors
      }
      for (let i = 0; i < entry.nodes.length; i += 1) {
        try {
          entry.nodes[i].disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
    }
    this.#activeSources.clear();
    for (const panner of this.#activePanners) {
      try {
        panner.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.#activePanners.clear();
  }

  #playRandomIndustrialScare() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const candidates = ['pipe_clang', 'metal_groan'].filter((k) =>
      this.#decodedBuffers.has(k),
    );
    if (candidates.length === 0) return;

    const key = candidates[Math.floor(Math.random() * candidates.length)];
    const buffer = this.#decodedBuffers.get(key);
    if (!buffer) return;

    const now = this.#ctx.currentTime;
    const rate = randomRange(0.9, 1.08);
    const dur = Math.max(0.4, buffer.duration / rate);
    const peakGain = key === 'pipe_clang' ? 0.2 : 0.24;

    const src = this.#ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(rate, now);

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(
      peakGain,
      now + Math.min(0.18, dur * 0.2),
    );
    gain.gain.setValueAtTime(peakGain, now + Math.max(0.2, dur * 0.65));
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(gain);
    gain.connect(this.#visorFilter);

    const entry = { source: src, nodes: [src, gain], kind: 'scare' };
    this.#activeSources.add(entry);
    src.onended = () => {
      for (let i = 0; i < entry.nodes.length; i += 1) {
        try {
          entry.nodes[i].disconnect();
        } catch {
          // Ignore disconnect error
        }
      }
      this.#activeSources.delete(entry);
    };

    src.start(now);
    src.stop(now + dur + 0.05);
  }

  #playPassingWhisper() {
    if (
      this.#destroyed ||
      this.#paused ||
      this.#ended ||
      this.#whisperActive ||
      !this.#ctx ||
      this.#ctx.state !== 'running'
    ) {
      return;
    }

    const buffer = this.#decodedBuffers.get('whisper');
    if (!buffer) return;

    const now = this.#ctx.currentTime;
    const dur = Math.max(0.5, buffer.duration);
    const fadeIn = Math.min(1.4, dur * 0.2);
    const fadeOutStart = Math.max(
      fadeIn + 0.1,
      dur - Math.min(1.6, dur * 0.25),
    );
    const dir = Math.random() < 0.5 ? 1 : -1;

    const src = this.#ctx.createBufferSource();
    src.buffer = buffer;

    const hp = this.#ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(250, now);

    const panner = this.#ctx.createStereoPanner();
    panner.pan.setValueAtTime(-0.92 * dir, now);
    panner.pan.linearRampToValueAtTime(0.92 * dir, now + dur);

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + fadeIn);
    gain.gain.setValueAtTime(0.22, now + fadeOutStart);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(hp);
    hp.connect(panner);
    panner.connect(gain);
    gain.connect(this.#compressor);

    this.#whisperActive = true;
    const entry = {
      source: src,
      nodes: [src, hp, panner, gain],
      kind: 'whisper',
    };
    this.#activeSources.add(entry);
    src.onended = () => {
      this.#whisperActive = false;
      for (let i = 0; i < entry.nodes.length; i += 1) {
        try {
          entry.nodes[i].disconnect();
        } catch {
          // Ignore disconnect error
        }
      }
      this.#activeSources.delete(entry);
    };

    src.start(now);
    src.stop(now + dur + 0.05);
  }

  #playSlicedBuffer({
    buffer,
    startTime,
    offsetSec,
    sliceDurationSec,
    playbackRate,
    peakGain,
    fadeInSec,
    fadeOutSec,
    destNode,
    kind,
  }) {
    if (!this.#ctx || !destNode || !buffer) return;

    const src = this.#ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(playbackRate, startTime);

    const effectiveDur = Math.max(0.12, sliceDurationSec / playbackRate);
    const fadeIn = Math.min(fadeInSec, effectiveDur * 0.35);
    const fadeOut = Math.min(fadeOutSec, effectiveDur * 0.45);
    const fadeOutStart = Math.max(
      startTime + fadeIn + 0.01,
      startTime + effectiveDur - fadeOut,
    );

    const gain = this.#ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + fadeIn);
    gain.gain.setValueAtTime(peakGain, fadeOutStart);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + effectiveDur);

    src.connect(gain);
    gain.connect(destNode);

    const entry = { source: src, nodes: [src, gain], kind };
    this.#activeSources.add(entry);
    src.onended = () => {
      for (let i = 0; i < entry.nodes.length; i += 1) {
        try {
          entry.nodes[i].disconnect();
        } catch {
          // Ignore disconnect errors on cleanup.
        }
      }
      this.#activeSources.delete(entry);
    };

    src.start(startTime, offsetSec, sliceDurationSec);
  }

  #startCorridorDrone() {
    this.#droneFilter = this.#ctx.createBiquadFilter();
    this.#droneFilter.type = 'lowpass';
    this.#droneFilter.frequency.value = 180;

    this.#droneGain = this.#ctx.createGain();
    this.#droneGain.gain.value = 0.055;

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
    this.#scheduleThump(now, 130, 52, peakGain);
    this.#scheduleThump(now + 0.16, 105, 45, peakGain * 0.78);
  }

  #scheduleThump(startTime, startFreq, endFreq, peakGain) {
    if (!this.#heartbeatGain) return;

    const oscTri = this.#ctx.createOscillator();
    const oscSine = this.#ctx.createOscillator();
    const transient = this.#ctx.createOscillator();
    const thumpGain = this.#ctx.createGain();
    const bodyGain = this.#ctx.createGain();

    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(startFreq, startTime);
    oscTri.frequency.exponentialRampToValueAtTime(endFreq, startTime + 0.12);

    oscSine.type = 'sine';
    oscSine.frequency.setValueAtTime(startFreq * 0.85, startTime);
    oscSine.frequency.exponentialRampToValueAtTime(
      Math.max(36, endFreq * 0.88),
      startTime + 0.12,
    );

    thumpGain.gain.setValueAtTime(0.001, startTime);
    thumpGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.014);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.135);

    transient.type = 'triangle';
    transient.frequency.setValueAtTime(startFreq * 1.4, startTime);
    transient.frequency.exponentialRampToValueAtTime(75, startTime + 0.028);

    bodyGain.gain.setValueAtTime(0.001, startTime);
    bodyGain.gain.linearRampToValueAtTime(peakGain * 0.28, startTime + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.032);

    oscTri.connect(thumpGain);
    oscSine.connect(thumpGain);
    thumpGain.connect(this.#heartbeatGain);

    transient.connect(bodyGain);
    bodyGain.connect(this.#heartbeatGain);

    oscTri.start(startTime);
    oscSine.start(startTime);
    transient.start(startTime);

    oscTri.stop(startTime + 0.145);
    oscSine.stop(startTime + 0.145);
    transient.stop(startTime + 0.038);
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
