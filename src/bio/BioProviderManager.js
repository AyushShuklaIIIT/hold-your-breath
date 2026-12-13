import { bioState, resetTransientBioState } from './bioState.js';
import { LiveBioStub } from './LiveBioStub.js';
import { MockBioProvider } from './MockBioProvider.js';

/**
 * Serializes BioInputProvider start/stop/mode transitions so rapid toggles
 * or React StrictMode remounts never leave live biometric tracking active.
 */
export class BioProviderManager {
  #mode = 'mock';
  #running = false;
  #mockProvider = new MockBioProvider();
  #liveProvider = new LiveBioStub();
  #opQueue = Promise.resolve();

  getActiveMode() {
    return this.#mode;
  }

  isRunning() {
    return this.#running;
  }

  async setMode(nextMode) {
    const normalized = nextMode === 'live' ? 'live' : 'mock';
    return this.#enqueue(async () => {
      if (this.#mode === normalized) return;
      if (this.#running) {
        try {
          await this.#getProvider(this.#mode).stop();
        } finally {
          this.#running = false;
        }
      }
      this.#mode = normalized;
      resetTransientBioState();
      bioState.mode = normalized;
      bioState.ready = normalized === 'mock';
      bioState.warningHint =
        normalized === 'live'
          ? 'Camera sensor unavailable. Switch to Keyboard input.'
          : '';
    });
  }

  async start() {
    return this.#enqueue(async () => {
      if (this.#running) return;
      await this.#getProvider(this.#mode).start();
      this.#running = true;
    });
  }

  async stop() {
    return this.#enqueue(async () => {
      if (!this.#running) {
        resetTransientBioState();
        return;
      }
      try {
        await this.#getProvider(this.#mode).stop();
      } finally {
        this.#running = false;
        resetTransientBioState();
      }
    });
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
