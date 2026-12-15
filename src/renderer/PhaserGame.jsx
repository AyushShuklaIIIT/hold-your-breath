import { useEffect, useRef } from 'react';
import * as Phaser from 'phaser';
import { PlayScene } from '../game/scenes/PlayScene.js';

/**
 * Mounts the Phaser 4.3 World3D instance into a DOM ref and destroys it cleanly
 * on unmount (safe under React StrictMode double-invocation).
 */
export function PhaserGame({
  masterVolume = 0.75,
  paused = false,
  onRunEnded,
  onRunRestarted,
  controlsRef,
}) {
  const containerRef = useRef(null);
  const gameRef = useRef(null);
  const masterVolumeRef = useRef(masterVolume);
  const onRunEndedRef = useRef(onRunEnded);
  const onRunRestartedRef = useRef(onRunRestarted);

  useEffect(() => {
    masterVolumeRef.current = masterVolume;
  }, [masterVolume]);

  useEffect(() => {
    onRunEndedRef.current = onRunEnded;
  }, [onRunEnded]);

  useEffect(() => {
    onRunRestartedRef.current = onRunRestarted;
  }, [onRunRestarted]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      width: 640,
      height: 360,
      parent: container,
      backgroundColor: '#030508',
      pixelArt: true,
      antialias: false,
      scale: {
        mode: Phaser.Scale.ENVELOP,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        zoom: 1,
      },
      render: {
        antialias: false,
        pixelArt: true,
        maxLights: 10,
        powerPreference: 'high-performance',
      },
      callbacks: {
        preBoot: (bootingGame) => {
          bootingGame.registry.set('masterVolume', masterVolumeRef.current);
        },
      },
      scene: [PlayScene],
    });

    gameRef.current = game;

    const handleRunEnded = () => {
      onRunEndedRef.current?.();
    };
    const handleRunRestarted = () => {
      onRunRestartedRef.current?.();
    };

    game.events.on('run-ended', handleRunEnded);
    game.events.on('run-restarted', handleRunRestarted);

    if (controlsRef) {
      controlsRef.current = {
        resetRun: () => {
          const scene = game.scene.getScene('PlayScene');
          if (!scene) return;
          if (game.scene.isPaused('PlayScene')) {
            game.scene.resume('PlayScene');
          }
          scene.setPaused?.(false);
          scene.resetRun?.();
        },
      };
    }

    return () => {
      game.events.off('run-ended', handleRunEnded);
      game.events.off('run-restarted', handleRunRestarted);
      if (controlsRef) {
        controlsRef.current = null;
      }
      gameRef.current = null;
      game.destroy(true);
    };
  }, [controlsRef]);

  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;
    game.registry.set('masterVolume', masterVolume);
    const scene = game.scene.getScene('PlayScene');
    scene?.setMasterVolume?.(masterVolume);
  }, [masterVolume]);

  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;
    const scene = game.scene.getScene('PlayScene');
    if (!scene) return;

    scene.setPaused?.(paused);
    if (paused) {
      if (game.scene.isActive('PlayScene')) {
        game.scene.pause('PlayScene');
      }
    } else if (game.scene.isPaused('PlayScene')) {
      game.scene.resume('PlayScene');
    }
  }, [paused]);

  return <div ref={containerRef} className="phaser-container" />;
}
