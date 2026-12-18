import { useCallback, useEffect, useRef, useState } from 'react';
import { bioProviderManager } from '../bio/BioProviderManager.js';
import { resetBioBaseline, resetTransientBioState } from '../bio/bioState.js';
import { titleAudio } from '../game/audio/TitleAudio.js';
import { gameState, resetGameState } from '../game/gameState.js';
import { CalibrationScreen } from './CalibrationScreen.jsx';
import { HudOverlay } from './HudOverlay.jsx';
import { PauseOverlay } from './PauseOverlay.jsx';
import { PhaserGame } from './PhaserGame.jsx';
import { TitleScreen } from './TitleScreen.jsx';

export function App() {
  const [screen, setScreen] = useState('TITLE');
  const [bioMode, setBioMode] = useState('mock');
  const [masterVolume, setMasterVolume] = useState(0.75);
  const [isRunEnded, setIsRunEnded] = useState(false);

  const phaserControlsRef = useRef(null);
  const masterVolumeRef = useRef(masterVolume);

  useEffect(() => {
    masterVolumeRef.current = masterVolume;
    titleAudio.setMasterVolume(masterVolume);
  }, [masterVolume]);

  const isTitleScreen = screen === 'TITLE';

  useEffect(() => {
    if (isTitleScreen) {
      titleAudio.start(masterVolumeRef.current);
    } else {
      titleAudio.stop();
    }
  }, [isTitleScreen]);

  const shouldRunProvider =
    screen === 'CALIBRATING' || (screen === 'PLAYING' && !isRunEnded);

  useEffect(() => {
    let active = true;
    const syncProvider = async () => {
      try {
        await bioProviderManager.setMode(bioMode);
        if (!active) return;
        if (shouldRunProvider) {
          await bioProviderManager.start();
        } else {
          await bioProviderManager.stop();
        }
      } catch (err) {
        if (!active) return;
        console.warn('[App] Biometric provider transition failed:', err);
        setBioMode('mock');
      }
    };
    syncProvider();
    return () => {
      active = false;
    };
  }, [bioMode, shouldRunProvider]);

  useEffect(() => {
    const unsubscribe = bioProviderManager.subscribeModeChange((nextMode) => {
      setBioMode(nextMode);
    });
    const handleBeforeUnload = () => {
      void bioProviderManager.destroy();
      titleAudio.stop({ immediate: true });
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsubscribe();
      void bioProviderManager.destroy();
      titleAudio.stop({ immediate: true });
    };
  }, []);

  useEffect(() => {
    if (screen !== 'PLAYING' && screen !== 'PAUSED') return undefined;

    const handleKeyDown = (event) => {
      if (event.repeat || isRunEnded || gameState.jumpscare) return;

      if (event.code === 'KeyP') {
        event.preventDefault();
        if (screen === 'PLAYING') {
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
          setScreen('PAUSED');
        } else {
          setScreen('PLAYING');
        }
        return;
      }

      if (event.code === 'Escape') {
        if (screen === 'PLAYING' && !document.pointerLockElement) {
          event.preventDefault();
          setScreen('PAUSED');
        } else if (screen === 'PAUSED') {
          event.preventDefault();
          setScreen('PLAYING');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [screen, isRunEnded]);

  const handleRunEnded = useCallback(() => {
    setIsRunEnded(true);
  }, []);

  const handleRunRestarted = useCallback(() => {
    setIsRunEnded(false);
  }, []);

  const handleEnterFromTitle = useCallback(() => {
    setIsRunEnded(false);
    resetGameState();
    resetBioBaseline();
    resetTransientBioState();
    setScreen(bioMode === 'live' ? 'CALIBRATING' : 'PLAYING');
  }, [bioMode]);

  const handlePreviewCalibration = useCallback(() => {
    resetBioBaseline();
    setScreen('CALIBRATING');
  }, []);

  const handleEnterFromCalibration = useCallback(() => {
    setIsRunEnded(false);
    resetGameState();
    resetTransientBioState();
    setScreen('PLAYING');
  }, []);

  const handleSwitchToMock = useCallback(() => {
    setBioMode('mock');
  }, []);

  const handleRetryCamera = useCallback(() => {
    resetBioBaseline();
    setBioMode('live');
  }, []);

  const handleBackToTitle = useCallback(() => {
    setScreen('TITLE');
  }, []);

  const handleResume = useCallback(() => {
    setScreen('PLAYING');
  }, []);

  const handleRetryCameraFromPause = useCallback(() => {
    setBioMode('live');
    setScreen('PLAYING');
  }, []);

  const handleRestartRun = useCallback(() => {
    setIsRunEnded(false);
    phaserControlsRef.current?.resetRun();
    setScreen('PLAYING');
  }, []);

  const handleQuitToTitle = useCallback(() => {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    setIsRunEnded(false);
    resetGameState();
    resetBioBaseline();
    resetTransientBioState();
    setScreen('TITLE');
  }, []);

  const showGame = screen === 'PLAYING' || screen === 'PAUSED';

  return (
    <main className="game-viewport">
      {screen === 'TITLE' ? (
        <TitleScreen
          bioMode={bioMode}
          onChangeBioMode={setBioMode}
          masterVolume={masterVolume}
          onChangeMasterVolume={setMasterVolume}
          onEnterFacility={handleEnterFromTitle}
          onPreviewCalibration={handlePreviewCalibration}
        />
      ) : null}

      {screen === 'CALIBRATING' ? (
        <CalibrationScreen
          bioMode={bioMode}
          onEnterFacility={handleEnterFromCalibration}
          onSwitchToMock={handleSwitchToMock}
          onRetryCamera={handleRetryCamera}
          onBackToTitle={handleBackToTitle}
        />
      ) : null}

      {showGame ? (
        <>
          <PhaserGame
            masterVolume={masterVolume}
            paused={screen === 'PAUSED'}
            onRunEnded={handleRunEnded}
            onRunRestarted={handleRunRestarted}
            controlsRef={phaserControlsRef}
          />
          <HudOverlay
            paused={screen === 'PAUSED'}
            onRestartRun={handleRestartRun}
            onQuitToTitle={handleQuitToTitle}
          />
        </>
      ) : null}

      {screen === 'PAUSED' ? (
        <PauseOverlay
          bioMode={bioMode}
          masterVolume={masterVolume}
          onChangeMasterVolume={setMasterVolume}
          onResume={handleResume}
          onRetryCamera={handleRetryCameraFromPause}
          onRestartRun={handleRestartRun}
          onQuitToTitle={handleQuitToTitle}
        />
      ) : null}
    </main>
  );
}
