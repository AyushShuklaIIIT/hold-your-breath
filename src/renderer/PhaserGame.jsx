import { useEffect, useRef } from 'react';
import * as Phaser from 'phaser';
import { PlayScene } from '../game/scenes/PlayScene.js';

/**
 * Mounts the Phaser 4.3 World3D instance into a DOM ref and destroys it cleanly
 * on unmount (safe under React StrictMode double-invocation).
 */
export function PhaserGame() {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      width: 1280,
      height: 720,
      parent: container,
      backgroundColor: '#030508',
      pixelArt: true,
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      render: {
        maxLights: 10,
      },
      scene: [PlayScene],
    });

    return () => {
      game.destroy(true);
    };
  }, []);

  return <div ref={containerRef} className="phaser-container" />;
}
