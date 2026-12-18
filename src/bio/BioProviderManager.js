import {
  bioState,
  resetBioBaseline,
  resetTransientBioState,
} from './bioState.js';
import { MockBioProvider } from './MockBioProvider.js';
import { SmartSpectraBioProvider } from './SmartSpectraBioProvider.js';

/**
 * Serializes BioInputProvider start/stop/mode transitions so rapid toggles,
 * React StrictMode remounts, or fatal SDK fallbacks never leave tracking active.
 */
export class BioProviderManager {
  #mode = 'mock';
  #running = false;
  #desiredRunning = false;
  #mockProvider = new MockBioProvider();
  #liveProvider = null;
  #opQueue = Promise.resolve();
  #modeListeners = new Set();
  #toastClearTimer = null;

  constructor() {
    this.#liveProvider = new SmartSpectraBioProvider({
      onFallback: (reason) => {
        void this.fallbackToMock(reason);
      },
    });
  }

  getActiveMode() {
    return this.#mode;
  }

  isRunning() {
    return this.#running;
  }

  async setCameraDeviceId(deviceId) {
    this.#liveProvider.setCameraDeviceId(deviceId);
    return this.#enqueue(async () => {
      if (this.#mode !== 'live' || !this.#running) return;
      try {
        await this.#liveProvider.stop();
      } finally {
        this.#running = false;
      }
      if (!this.#desiredRunning) return;
      const started = await this.#liveProvider.start();
      if (started !== false) {
        this.#running = true;
      }
    });
  }

  subscribeModeChange(listener) {
    this.#modeListeners.add(listener);
    return () => {
      this.#modeListeners.delete(listener);
    };
  }

  async setMode(nextMode) {
    const normalized = nextMode === 'live' ? 'live' : 'mock';
    if (normalized !== 'live') {
      this.#liveProvider.cancelPendingStart();
    }
    return this.#enqueue(async () => {
      if (this.#mode === normalized) return;
      this.#clearToastTimer();
      if (this.#running) {
        try {
          await this.#getProvider(this.#mode).stop();
        } finally {
          this.#running = false;
        }
      }
      if (this.#mode === 'live' && normalized === 'mock') {
        this.#liveProvider.destroy();
      }
      this.#mode = normalized;
      this.#liveProvider.resetBaselineAccumulator();
      resetBioBaseline();
      resetTransientBioState();
      bioState.cameraStream = null;
      bioState.mode = normalized;
      bioState.ready = normalized === 'mock';
      bioState.warningHint = '';
    });
  }

  async start() {
    this.#desiredRunning = true;
    return this.#enqueue(async () => {
      if (!this.#desiredRunning || this.#running) return;
      const started = await this.#getProvider(this.#mode).start();
      if (started !== false) {
        this.#running = true;
      }
    });
  }

  async stop() {
    this.#desiredRunning = false;
    this.#liveProvider.cancelPendingStart();
    return this.#enqueue(async () => {
      this.#clearToastTimer();
      if (!this.#running) {
        resetTransientBioState();
        bioState.cameraStream = null;
        return;
      }
      try {
        await this.#getProvider(this.#mode).stop();
      } finally {
        this.#running = false;
        bioState.cameraStream = null;
        resetTransientBioState();
      }
    });
  }

  async fallbackToMock(reason = 'Switched to Keyboard input.') {
    return this.#enqueue(async () => {
      this.#clearToastTimer();
      if (this.#mode === 'live') {
        try {
          await this.#liveProvider.stop();
        } finally {
          this.#running = false;
          this.#liveProvider.destroy();
        }
      }

      this.#mode = 'mock';
      this.#liveProvider.resetBaselineAccumulator();
      bioState.cameraStream = null;
      bioState.mode = 'mock';
      bioState.ready = true;
      resetBioBaseline();
      resetTransientBioState();

      if (this.#desiredRunning) {
        await this.#mockProvider.start();
        this.#running = true;
      }

      bioState.warningHint = reason;
      this.#toastClearTimer = window.setTimeout(() => {
        this.#toastClearTimer = null;
        if (bioState.warningHint === reason && this.#mode === 'mock') {
          bioState.warningHint = '';
        }
      }, 6500);

      this.#notifyModeListeners('mock');
    });
  }

  destroy() {
    this.#desiredRunning = false;
    this.#liveProvider.cancelPendingStart();
    return this.#enqueue(async () => {
      this.#clearToastTimer();
      if (this.#running) {
        try {
          await this.#getProvider(this.#mode).stop();
        } finally {
          this.#running = false;
        }
      }
      this.#liveProvider.destroy();
      this.#liveProvider.resetBaselineAccumulator();
      bioState.cameraStream = null;
      resetBioBaseline();
      resetTransientBioState();
    });
  }

  #clearToastTimer() {
    if (this.#toastClearTimer !== null) {
      window.clearTimeout(this.#toastClearTimer);
      this.#toastClearTimer = null;
    }
  }

  #notifyModeListeners(mode) {
    for (const listener of this.#modeListeners) {
      try {
        listener(mode);
      } catch {
        // Ignore subscriber failures
      }
    }
  }

  #getProvider(mode) {
    return mode === 'live' ? this.#liveProvider : this.#mockProvider;
  }

  #enqueue(task) {
    const next = this.#opQueue.then(task, task);
    this.#opQueue = next.catch(() => {});
    return next;
  }
}

export const bioProviderManager = new BioProviderManager();
