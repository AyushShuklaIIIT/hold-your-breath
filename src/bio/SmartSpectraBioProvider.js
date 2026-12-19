import {
  MetricType,
  SmartSpectraErrorCode,
  SmartSpectraLogLevel,
  SmartSpectraSDK,
  ValidationCode,
} from '@smartspectra/node-sdk/renderer';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { bioState, resetTransientBioState } from './bioState.js';

const BREATH_WINDOW_SIZE = 16;
const BREATH_SMOOTH_SIZE = 3;
const MIN_BREATH_SAMPLES = 10;
const DEFAULT_RESTING_BREATH_STD = 0.36;
const MIN_RESTING_BREATH_STD = 0.25;
const MAX_RESTING_BREATH_STD = 0.5;
const BASELINE_UPDATE_MIN_STD = 0.16;
const BASELINE_UPDATE_MAX_STD = 0.55;
const HOLD_ENTER_MAX_STD = 0.12;
const HOLD_ENTER_MAX_RANGE = 0.36;
const HOLD_DWELL_MS = 200;
const HOLD_DEBOUNCED_EXIT_STD = 0.18;
const HOLD_DEBOUNCED_EXIT_RANGE = 0.5;
const HOLD_RELEASE_DWELL_MS = 220;
const HOLD_INSTANT_EXIT_STD = 0.28;
const HOLD_INSTANT_EXIT_RANGE = 0.75;
const GASP_SPIKE_STD = 1.25;
const GASP_HOLD_MS = 600;
const BLINK_PULSE_MS = 180;
const FLINCH_PULSE_MS = 400;
const CALIBRATION_FACE_SETTLE_MS = 2000;
const RESTING_BPM_BUFFER_SIZE = 8;
const RESTING_BPM_MIN_SAMPLES = 6;
const PULSE_MIN_VALID_BPM = 40;
const PULSE_MAX_VALID_BPM = 185;
const PULSE_MIN_CONFIDENCE = 40;
const EXPRESSION_FEAR_TYPE = 4;
const EXPRESSION_SURPRISE_TYPE = 8;
const EXPRESSION_LABELS = [
  'UNSPECIFIED',
  'ANGRY',
  'CONTEMPT',
  'DISGUST',
  'FEAR',
  'HAPPY',
  'NEUTRAL',
  'SAD',
  'SURPRISE',
];

function sanitizeCopy(text) {
  if (typeof text !== 'string') return '';
  return text.replaceAll('—', ':').replaceAll('–', '-').trim();
}

/**
 * Live webcam BioInputProvider powered by @smartspectra/node-sdk/renderer.
 * Computes rolling breathing variance in a fixed 30-sample Float32Array and
 * guarantees immediate session teardown and fallback on credit exhaustion or error.
 */
export class SmartSpectraBioProvider {
  #sdk = null;
  #onFallback = null;
  #running = false;
  #starting = false;
  #stoppedManually = false;

  #smoothRing = new Float32Array(BREATH_SMOOTH_SIZE);
  #smoothIndex = 0;
  #smoothCount = 0;
  #breathRing = new Float32Array(BREATH_WINDOW_SIZE);
  #breathIndex = 0;
  #breathCount = 0;
  #restingBreathStd = DEFAULT_RESTING_BREATH_STD;
  #holdCandidateSinceMs = 0;
  #releaseStartMs = 0;
  #prevMean = 0;
  #gaspHoldUntilMs = 0;

  #prevPacketBlink = false;
  #blinkTimer = null;
  #flinchTimer = null;

  #noFaceActive = true;
  #firstValidFaceAt = 0;
  #ownedStream = null;
  #selectedDeviceId = null;

  #restingSamples = new Float32Array(RESTING_BPM_BUFFER_SIZE);
  #restingScratch = new Float32Array(RESTING_BPM_BUFFER_SIZE);
  #restingSampleCount = 0;
  #restingSampleIndex = 0;

  constructor({ onFallback } = {}) {
    this.#onFallback = typeof onFallback === 'function' ? onFallback : null;
  }

  setCameraDeviceId(deviceId) {
    this.#selectedDeviceId = deviceId || null;
  }

  async start() {
    if (this.#running || this.#starting) return this.#running;

    let keyConfigured = false;
    try {
      keyConfigured = Boolean(await window.bioKeyApi?.hasApiKey?.());
    } catch {
      keyConfigured = false;
    }
    if (!keyConfigured) {
      this.#stoppedManually = false;
      this.#running = false;
      this.#resetSignalState();
      bioState.mode = 'live';
      bioState.ready = false;
      bioState.pulseBpm = 0;
      bioState.cameraStream = null;
      bioState.warningHint =
        'SmartSpectra API key required. Save a key below or switch to Keyboard mode.';
      return false;
    }

    this.#stoppedManually = false;
    this.#starting = true;
    this.#resetSignalState();
    bioState.mode = 'live';
    bioState.ready = false;
    bioState.pulseBpm = 0;
    bioState.cameraStream = null;
    bioState.warningHint = 'Initializing camera sensor...';

    try {
      const stream = await this.#acquireCameraStream();
      if (this.#stoppedManually) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore already stopped tracks
          }
        }
        return false;
      }

      this.#ownedStream = stream;
      bioState.cameraStream = stream;
      bioState.warningHint = 'Center your face and upper chest in the frame.';

      if (!this.#sdk) {
        this.#sdk = new SmartSpectraSDK({
          apiKey: 'BYOK_MAIN_MANAGED',
          enableTelemetry: false,
          logLevel: SmartSpectraLogLevel?.kError ?? 3,
          requestedMetrics: [
            MetricType.CHEST_BREATHING,
            MetricType.BLINKING,
            MetricType.TALKING,
            MetricType.EXPRESSIONS,
            MetricType.PULSE_RATE,
          ],
        });
        this.#bindSdkEvents(this.#sdk);
      }

      this.#sdk.useMediaStream(stream);
      await this.#sdk.start();
      if (this.#stoppedManually) {
        await this.stop();
        return false;
      }
      this.#running = true;
      return true;
    } catch (err) {
      if (!this.#stoppedManually) {
        const msg = this.#formatLifecycleError(err);
        await this.stop();
        this.#triggerFallback(msg);
      }
      return false;
    } finally {
      this.#starting = false;
    }
  }

  cancelPendingStart() {
    this.#stoppedManually = true;
  }

  async stop() {
    this.#stoppedManually = true;
    this.#running = false;
    this.#clearTimers();
    this.#resetSignalState();

    if (this.#sdk) {
      try {
        await this.#sdk.stop();
      } catch (err) {
        console.warn('[SmartSpectraBioProvider] sdk.stop() failed:', err);
      }
    }

    this.#releaseOwnedStream();
    resetTransientBioState();
    bioState.ready = false;
  }

  destroy() {
    this.#stoppedManually = true;
    this.#running = false;
    this.#starting = false;
    this.#clearTimers();
    this.#resetSignalState();

    if (this.#sdk) {
      try {
        this.#sdk.destroy();
      } catch (err) {
        console.warn('[SmartSpectraBioProvider] sdk.destroy() failed:', err);
      }
      this.#sdk = null;
    }

    this.#releaseOwnedStream();
    resetTransientBioState();
    bioState.ready = false;
  }

  async #acquireCameraStream() {
    if (!navigator?.mediaDevices?.getUserMedia) {
      const err = new Error('Camera API unavailable');
      err.name = 'NotFoundError';
      throw err;
    }

    const deviceId = this.#selectedDeviceId;
    const primaryVideo = deviceId
      ? {
          deviceId: { exact: deviceId },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        }
      : {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, min: 20 },
        };

    const fallbackVideo = deviceId
      ? {
          deviceId: { exact: deviceId },
          width: { ideal: 640 },
          height: { ideal: 480 },
        }
      : {
          width: { ideal: 640 },
          height: { ideal: 480 },
        };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: primaryVideo,
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: fallbackVideo,
        });
      } catch (fallbackErr) {
        if (!deviceId) throw fallbackErr;
        this.#selectedDeviceId = null;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
        });
      }
    }

    const settings = stream.getVideoTracks()[0]?.getSettings?.();
    if (settings) {
      console.info('[SmartSpectraBioProvider] Negotiated camera settings:', {
        width: settings.width,
        height: settings.height,
        frameRate: settings.frameRate,
      });
    }

    return stream;
  }

  #releaseOwnedStream() {
    if (this.#ownedStream) {
      for (const track of this.#ownedStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore already stopped tracks
        }
      }
      this.#ownedStream = null;
    }
    bioState.cameraStream = null;
  }

  #bindSdkEvents(sdk) {
    sdk.on('streamAvailable', (stream) => {
      if (this.#stoppedManually) return;
      bioState.cameraStream = stream || null;
      if (bioState.warningHint === 'Initializing camera sensor...') {
        bioState.warningHint = 'Center your face and upper chest in the frame.';
      }
    });

    sdk.on('validationStatus', (code, _ts, hint) => {
      if (this.#stoppedManually) return;
      const now = performance.now();
      const cleanedHint = sanitizeCopy(hint);

      if (code === ValidationCode.kOk) {
        bioState.warningHint = '';
        this.#noFaceActive = false;
        if (this.#firstValidFaceAt === 0 && bioState.cameraStream) {
          this.#firstValidFaceAt = now;
        }
      } else if (code === ValidationCode.kNoFaceFound) {
        bioState.warningHint =
          cleanedHint || 'No face detected. Center yourself inside the frame.';
        this.#noFaceActive = true;
        this.#firstValidFaceAt = 0;
        bioState.ready = false;
      } else if (code === ValidationCode.kFrameRateTooLow) {
        bioState.warningHint =
          'Low camera FPS. Brighten room or face screen light.';
        this.#noFaceActive = false;
        if (this.#firstValidFaceAt === 0 && bioState.cameraStream) {
          this.#firstValidFaceAt = now;
        }
      } else {
        bioState.warningHint = cleanedHint || bioState.warningHint;
        this.#noFaceActive = false;
        if (this.#firstValidFaceAt === 0 && bioState.cameraStream) {
          this.#firstValidFaceAt = now;
        }
      }

      if (code === ValidationCode.kExcessiveMotion) {
        this.#pulseExcessiveMotion();
      }

      this.#updateReadiness(now);
    });

    sdk.on('metrics', (buf) => {
      if (this.#stoppedManually || (!this.#running && !this.#starting)) return;
      const now = performance.now();
      this.#updateReadiness(now);

      const m = decodeMetrics(buf);
      this.#processBreathing(m, now);
      this.#processFace(m);
      this.#processPulse(m);
    });

    sdk.on('error', (code, message) => {
      if (this.#stoppedManually) return;
      this.#stoppedManually = true;
      this.#running = false;
      this.#clearTimers();
      const reason = this.#formatErrorCode(code, message);
      this.#triggerFallback(reason);
    });
  }

  #updateReadiness(now) {
    if (
      !bioState.ready &&
      !this.#noFaceActive &&
      this.#firstValidFaceAt > 0 &&
      bioState.cameraStream &&
      now - this.#firstValidFaceAt >= CALIBRATION_FACE_SETTLE_MS
    ) {
      bioState.ready = true;
    }
  }

  #processBreathing(m, now) {
    const upperTrace = m.breathing?.upperTrace;
    if (!upperTrace || upperTrace.length === 0) return;

    const latest = upperTrace.at(-1)?.value;
    if (typeof latest !== 'number' || !Number.isFinite(latest)) return;

    // Smooth single-frame webcam noise with a 3-sample moving average first
    this.#smoothRing[this.#smoothIndex] = latest;
    this.#smoothIndex = (this.#smoothIndex + 1) % BREATH_SMOOTH_SIZE;
    if (this.#smoothCount < BREATH_SMOOTH_SIZE) {
      this.#smoothCount += 1;
    }

    let smoothSum = 0;
    for (let i = 0; i < this.#smoothCount; i += 1) {
      smoothSum += this.#smoothRing[i];
    }
    const smoothed = smoothSum / this.#smoothCount;

    this.#breathRing[this.#breathIndex] = smoothed;
    this.#breathIndex = (this.#breathIndex + 1) % BREATH_WINDOW_SIZE;
    if (this.#breathCount < BREATH_WINDOW_SIZE) {
      this.#breathCount += 1;
    }

    if (this.#breathCount < MIN_BREATH_SAMPLES) {
      bioState.breathMotion = 0.4;
      bioState.isHoldingBreath = false;
      bioState.rawBreathStd = 0;
      bioState.restingBreathStd = this.#restingBreathStd;
      this.#prevMean = smoothed;
      this.#holdCandidateSinceMs = 0;
      return;
    }

    let sum = 0;
    let minSample = this.#breathRing[0];
    let maxSample = this.#breathRing[0];
    for (let i = 0; i < this.#breathCount; i += 1) {
      const sample = this.#breathRing[i];
      sum += sample;
      if (sample < minSample) minSample = sample;
      if (sample > maxSample) maxSample = sample;
    }
    const mean = sum / this.#breathCount;
    const windowRange = maxSample - minSample;

    let sqDiff = 0;
    for (let i = 0; i < this.#breathCount; i += 1) {
      const diff = this.#breathRing[i] - mean;
      sqDiff += diff * diff;
    }
    const stdDev = Math.sqrt(sqDiff / this.#breathCount);
    bioState.rawBreathStd = stdDev;
    bioState.restingBreathStd = this.#restingBreathStd;

    const deltaFromPrev = Math.abs(smoothed - this.#prevMean);
    this.#prevMean = mean;

    // Detect genuine sharp gasp spikes without letting minor jitter bypass unlatch debounce
    const canBreakHoldOnGasp =
      !bioState.isHoldingBreath ||
      stdDev >= HOLD_INSTANT_EXIT_STD ||
      deltaFromPrev >= 0.65;
    if (
      canBreakHoldOnGasp &&
      (stdDev >= Math.max(GASP_SPIKE_STD, this.#restingBreathStd * 2.4) ||
        deltaFromPrev >= Math.max(1.2, this.#restingBreathStd * 3.8))
    ) {
      this.#gaspHoldUntilMs = now + GASP_HOLD_MS;
      this.#holdCandidateSinceMs = 0;
    }

    if (now < this.#gaspHoldUntilMs) {
      bioState.breathMotion = 1.0;
      bioState.isHoldingBreath = false;
      this.#releaseStartMs = 0;
      return;
    }

    const normalized = Math.max(
      0,
      Math.min(0.78, (stdDev / this.#restingBreathStd) * 0.4),
    );
    bioState.breathMotion = normalized;

    // Keep resting baseline anchored to calm breathing only
    if (
      !bioState.isHoldingBreath &&
      stdDev >= BASELINE_UPDATE_MIN_STD &&
      stdDev <= BASELINE_UPDATE_MAX_STD
    ) {
      this.#restingBreathStd = Math.max(
        MIN_RESTING_BREATH_STD,
        Math.min(
          MAX_RESTING_BREATH_STD,
          this.#restingBreathStd * 0.96 + stdDev * 0.04,
        ),
      );
      bioState.restingBreathStd = this.#restingBreathStd;
    }

    if (bioState.isHoldingBreath) {
      if (
        stdDev >= HOLD_INSTANT_EXIT_STD ||
        windowRange >= HOLD_INSTANT_EXIT_RANGE
      ) {
        bioState.isHoldingBreath = false;
        this.#holdCandidateSinceMs = 0;
        this.#releaseStartMs = 0;
      } else if (
        stdDev >= HOLD_DEBOUNCED_EXIT_STD ||
        windowRange >= HOLD_DEBOUNCED_EXIT_RANGE
      ) {
        if (this.#releaseStartMs === 0) {
          this.#releaseStartMs = now;
        }
        if (now - this.#releaseStartMs >= HOLD_RELEASE_DWELL_MS) {
          bioState.isHoldingBreath = false;
          this.#holdCandidateSinceMs = 0;
          this.#releaseStartMs = 0;
        }
      } else {
        this.#releaseStartMs = 0;
      }
    } else if (
      stdDev <= HOLD_ENTER_MAX_STD &&
      windowRange <= HOLD_ENTER_MAX_RANGE
    ) {
      this.#releaseStartMs = 0;
      if (this.#holdCandidateSinceMs === 0) {
        this.#holdCandidateSinceMs = now;
      }
      if (now - this.#holdCandidateSinceMs >= HOLD_DWELL_MS) {
        bioState.isHoldingBreath = true;
        this.#holdCandidateSinceMs = 0;
        this.#releaseStartMs = 0;
      }
    } else {
      this.#holdCandidateSinceMs = 0;
      this.#releaseStartMs = 0;
    }
  }

  #processFace(m) {
    const blinkingList = m.face?.blinking;
    const blinkDetected = Boolean(
      blinkingList?.some((item) => item?.detected === true),
    );
    if (blinkDetected && !this.#prevPacketBlink) {
      bioState.blinkCount += 1;
      this.#pulseBlink();
    }
    this.#prevPacketBlink = blinkDetected;

    const talkingList = m.face?.talking;
    if (talkingList && talkingList.length > 0) {
      bioState.isTalking = Boolean(
        talkingList.some((item) => item?.detected === true),
      );
    }

    const expr = m.face?.expression?.at(-1);
    if (expr) {
      bioState.expressionStable = Boolean(expr.stable);
      let fear = 0;
      let surprise = 0;
      let topType = 0;
      let topConf = -1;
      const scores = expr.scores;
      if (scores && scores.length > 0) {
        for (let i = 0; i < scores.length; i += 1) {
          const item = scores[i];
          const t = item?.type ?? 0;
          const conf =
            typeof item?.confidence === 'number' &&
            Number.isFinite(item.confidence)
              ? item.confidence
              : 0;
          if (t === EXPRESSION_FEAR_TYPE) {
            fear = conf;
          } else if (t === EXPRESSION_SURPRISE_TYPE) {
            surprise = conf;
          }
          if (t > 0 && conf > topConf) {
            topConf = conf;
            topType = t;
          }
        }
      }
      bioState.fearScore = fear;
      bioState.surpriseScore = surprise;
      bioState.dominantExpression = EXPRESSION_LABELS[topType] || 'NEUTRAL';
    }
  }

  #processPulse(m) {
    const sample = m.cardio?.pulseRate?.at(-1);
    if (!sample) return;

    const value = sample.value;
    const stable = Boolean(sample.stable);
    const confidence =
      typeof sample.confidence === 'number' &&
      Number.isFinite(sample.confidence)
        ? sample.confidence
        : 0;

    bioState.pulseStable = stable;
    bioState.pulseConfidence = Math.round(confidence);

    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      return;
    }

    bioState.pulseBpm = Math.round(value);

    const validForPanic =
      value >= PULSE_MIN_VALID_BPM &&
      value <= PULSE_MAX_VALID_BPM &&
      (stable || confidence >= PULSE_MIN_CONFIDENCE);

    if (
      validForPanic &&
      bioState.restingBpm === null &&
      !bioState.isHoldingBreath &&
      bioState.fearScore < 30 &&
      bioState.surpriseScore < 35
    ) {
      this.#restingSamples[this.#restingSampleIndex] = value;
      this.#restingSampleIndex =
        (this.#restingSampleIndex + 1) % RESTING_BPM_BUFFER_SIZE;
      if (this.#restingSampleCount < RESTING_BPM_BUFFER_SIZE) {
        this.#restingSampleCount += 1;
      }

      if (this.#restingSampleCount >= RESTING_BPM_MIN_SAMPLES) {
        const count = this.#restingSampleCount;
        for (let i = 0; i < count; i += 1) {
          this.#restingScratch[i] = this.#restingSamples[i];
        }
        const sorted = this.#restingScratch.subarray(0, count);
        sorted.sort();
        const mid = count >> 1;
        const median =
          count % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
        bioState.restingBpm = Math.round(median);
      }
    }
  }

  #pulseBlink() {
    bioState.isBlinking = true;
    if (this.#blinkTimer !== null) {
      window.clearTimeout(this.#blinkTimer);
    }
    this.#blinkTimer = window.setTimeout(() => {
      this.#blinkTimer = null;
      bioState.isBlinking = false;
    }, BLINK_PULSE_MS);
  }

  #pulseExcessiveMotion() {
    bioState.excessiveMotion = true;
    if (this.#flinchTimer !== null) {
      window.clearTimeout(this.#flinchTimer);
    }
    this.#flinchTimer = window.setTimeout(() => {
      this.#flinchTimer = null;
      bioState.excessiveMotion = false;
    }, FLINCH_PULSE_MS);
  }

  #clearTimers() {
    if (this.#blinkTimer !== null) {
      window.clearTimeout(this.#blinkTimer);
      this.#blinkTimer = null;
    }
    if (this.#flinchTimer !== null) {
      window.clearTimeout(this.#flinchTimer);
      this.#flinchTimer = null;
    }
  }

  #resetSignalState() {
    this.#smoothRing.fill(0);
    this.#smoothIndex = 0;
    this.#smoothCount = 0;
    this.#breathRing.fill(0);
    this.#breathIndex = 0;
    this.#breathCount = 0;
    this.#restingBreathStd = DEFAULT_RESTING_BREATH_STD;
    bioState.rawBreathStd = 0;
    bioState.restingBreathStd = 0;
    this.#holdCandidateSinceMs = 0;
    this.#releaseStartMs = 0;
    this.#prevMean = 0;
    this.#gaspHoldUntilMs = 0;
    this.#prevPacketBlink = false;
    this.#noFaceActive = true;
    this.#firstValidFaceAt = 0;
    if (bioState.restingBpm === null) {
      this.#restingSamples.fill(0);
      this.#restingScratch.fill(0);
      this.#restingSampleCount = 0;
      this.#restingSampleIndex = 0;
    }
  }

  resetBaselineAccumulator() {
    this.#restingSamples.fill(0);
    this.#restingScratch.fill(0);
    this.#restingSampleCount = 0;
    this.#restingSampleIndex = 0;
  }

  #triggerFallback(reason) {
    this.#onFallback?.(reason);
  }

  #formatLifecycleError(err) {
    if (err?.code === 'SMARTSPECTRA_IPC_TIMEOUT') {
      return 'Camera processor timed out. Switched to Keyboard input.';
    }
    if (typeof err?.code === 'number') {
      return this.#formatErrorCode(err.code, err.message);
    }
    if (
      err?.name === 'NotAllowedError' ||
      err?.name === 'NotFoundError' ||
      err?.name === 'NotReadableError' ||
      err?.name === 'OverconstrainedError'
    ) {
      return 'Camera access unavailable. Switched to Keyboard input.';
    }
    return (
      sanitizeCopy(err?.message) ||
      'Camera failed to start. Switched to Keyboard input.'
    );
  }

  #formatErrorCode(code, rawMessage) {
    switch (code) {
      case SmartSpectraErrorCode.kCreditExhausted:
        return 'Biometric credits exhausted. Switched to Keyboard input.';
      case SmartSpectraErrorCode.kAuthenticationFailed:
        return 'Biometric API key rejected. Switched to Keyboard input.';
      case SmartSpectraErrorCode.kNetworkError:
        return 'Network unreachable for sensor check. Switched to Keyboard input.';
      case SmartSpectraErrorCode.kSustainedLowFrameRate:
        return 'Camera FPS too low. Increase room or screen brightness and retry.';
      case SmartSpectraErrorCode.kInputUnavailable:
        return 'Camera input unavailable. Switched to Keyboard input.';
      case SmartSpectraErrorCode.kConfigurationFailed:
        return 'Sensor configuration error. Switched to Keyboard input.';
      default: {
        const cleaned = sanitizeCopy(rawMessage);
        return cleaned
          ? `${cleaned}. Switched to Keyboard input.`
          : 'Biometric sensor error. Switched to Keyboard input.';
      }
    }
  }
}
