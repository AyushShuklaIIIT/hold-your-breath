import { useEffect, useRef } from 'react';
import * as Phaser from 'phaser';
import { PlayScene } from '../game/scenes/PlayScene.js';

/**
 * Mounts the Phaser 4 instance into a DOM ref and destroys it cleanly on unmount
 * (safe under React StrictMode double-invocation).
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
      backgroundColor: '#05070b',
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      physics: {
        default: 'arcade',
        arcade: {
          gravity: { x: 0, y: 0 },
          debug: false,
        },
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
