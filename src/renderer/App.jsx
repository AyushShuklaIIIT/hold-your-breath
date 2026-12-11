import { useEffect } from 'react';
import { MockBioProvider } from '../bio/MockBioProvider.js';
import { PhaserGame } from './PhaserGame.jsx';
import { HudOverlay } from './HudOverlay.jsx';

/** Root game viewport hosting the Phaser 4 canvas, MockBioProvider, and 10 Hz HUD. */
export function App() {
  useEffect(() => {
    const bioProvider = new MockBioProvider();
    bioProvider.start();

    return () => {
      bioProvider.stop();
    };
  }, []);

  return (
    <main className="game-viewport">
      <PhaserGame />
      <HudOverlay />
    </main>
  );
}
