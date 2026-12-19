import * as Phaser from 'phaser';
import { bioState, resetTransientBioState } from '../../bio/bioState.js';
import { HorrorAudio } from '../audio/HorrorAudio.js';
import {
  buildHidingLocker,
  buildMetalCrateCluster,
  buildOverrideTerminal,
  buildRustBarrel,
  buildWallValveManifold,
  ensurePropGeometries,
} from '../entities/FacilityProps.js';
import { StalkerRig, ensureStalkerTextures } from '../entities/StalkerRig.js';
import { gameState, resetGameState } from '../gameState.js';
import {
  CELL_SIZE,
  GRID_COLS,
  GRID_ROWS,
  WALL_HEIGHT,
  WORLD_DEPTH,
  WORLD_WIDTH,
  cellToWorldX,
  cellToWorldZ,
  createAlcoveLightCoords,
  createBreakerConfigs,
  createCorridorLightCoords,
  createHazardPlacements,
  createLockerPlacements,
  createOverrideTerminalConfig,
  createPathBuffer,
  createPropPlacements,
  createRoamNodes,
  findExitDoorConfig,
  findPath,
  findSpawnPoint,
  generateShuffledSector,
  getCellChar,
  hasLineOfSight,
  isAlcoveWorldPosition,
  isSolidCell,
  pickRoamTargetIndex,
  resolveCircleGridCollision,
  worldToCol,
  worldToRow,
} from '../map/FacilityMap.js';

const EYE_HEIGHT = 1.65;
const PLAYER_RADIUS = 0.42;
const PLAYER_SPEED = 3.6;
const KEY_TURN_SPEED = 2.1;
const MOUSE_SENSITIVITY = 0.0026;
const MAX_PITCH = 1.15;

const OXYGEN_DRAIN_PER_SEC = 6.6; // 100 -> 0 in ~15.15s
const OXYGEN_RECOVER_PER_SEC = 24.0; // 0 -> 100 in ~4.17s
const FORCED_GASP_DURATION = 0.9;
const BLINK_BLACKOUT_DURATION = 0.18;
const STARTUP_GRACE_SECONDS = 3.0;
const BREAKER_HOLD_SECONDS = 5.0;
const BREAKER_INTERACT_RANGE = 2.4;
const OVERRIDE_HOLD_SECONDS = 6.0;
const OVERRIDE_INTERACT_RANGE = 2.5;
const LOCKER_INTERACT_RANGE = 2.15;
const LOCKER_TRANSITION_SECONDS = 0.35;
const LOCKER_DOOR_OPEN_ANGLE = 1.38;
const LOCKER_YAW_CLAMP = 0.42;
const LOCKER_PITCH_CLAMP = 0.21;
const LOCKER_INSPECT_WARN_SECONDS = 2.5;
const LOCKER_BREATH_ALERT = 'IT HEARS YOUR BREATH OUTSIDE - HOLD BREATH';
const LOCKER_EVENT_COOLDOWN = 8.0;
const EXIT_REACH_RANGE = 2.0;
const CAMERA_PUNCH_DURATION = 0.12;
const EXHALE_GASP_HOLD_THRESHOLD = 2.0;
const POWER_NOTICE_DURATION = 3.0;
const VISOR_ALERT_DURATION = 2.5;
const JUMPSCARE_DURATION = 1.5;
const BPM_SAMPLE_CAP = 600;
const BIO_EVENT_CAP = 48;
const BASE_FOG_FAR = 16.5;
const PANIC_FOG_SHRINK = 2.2;

const TEXTURE_BASE = `${import.meta.env.BASE_URL}assets/textures/`;
const FACILITY_TEXTURES = [
  ['concrete_dirty', `${TEXTURE_BASE}concrete_dirty.png`],
  ['corridor_floor', `${TEXTURE_BASE}corridor_floor.png`],
  ['dirty_floor', `${TEXTURE_BASE}dirty_floor.png`],
  ['grunge_tile', `${TEXTURE_BASE}grunge_tile.png`],
  ['rust_metal', `${TEXTURE_BASE}rust_metal.png`],
];

const BREATH_SPAM_WINDOW_MS = 1500;
const BREATH_SPAM_THRESHOLD = 2; // > 2 toggles inside 1.5s triggers ragged breath

const STALKER_PATROL_SPEED = 1.7;
const STALKER_STALK_SPEED = 0.8;
const STALKER_SEARCH_SPEED = 1.55;
const STALKER_INVESTIGATE_SPEED = 2.45;
const STALKER_URGENT_SPEED = 2.75;
const STALKER_CHASE_SPEED = 2.8;
const STALKER_CAUGHT_DISTANCE = 1.05;
const SEARCH_OFFSETS = [
  [2.0, 0],
  [-2.0, 0],
  [0, 2.0],
  [0, -2.0],
];

/**
 * First-person PS1 stealth-horror scene built with Phaser 4.3 World3D,
 * animated Stalker, BFS multi-wing roaming, interactive breakers, and exit objective.
 */
export class PlayScene extends Phaser.Scene {
  constructor() {
    super('PlayScene');
    this.world = null;
    this.flashlight = null;
    this.playerFillLight = null;
    this.stalkerRig = null;
    this.keys = null;
    this.horrorAudio = null;
    this.vignetteFilter = null;
    this.blurFilter = null;
    this.blinkOverlay = null;
    this.caughtFlashOverlay = null;

    this.hasWebGL = false;
    this.yaw = 0;
    this.pitch = 0;
    this.walkPhase = 0;
    this.flickerPhase = 0;

    this.elapsedSeconds = 0;
    this.graceTimer = STARTUP_GRACE_SECONDS;
    this.oxygen = 100;
    this.forcedGaspTimer = 0;
    this.forcedGaspCooldown = 0;
    this.raggedBreathTimer = 0;
    this.raggedBreathCooldown = 0;
    this.blinkDarkTimer = 0;
    this.heardAlertTimer = 0;
    this.wasBlinking = false;
    this.lastBlinkCount = 0;
    this.wasHoldingBreath = false;
    this.prevRawHoldState = false;
    this.prevBioMode = 'mock';

    // Fixed ring buffer for anti-Space-spam detection (zero allocations in update).
    this.breathToggleTimes = new Float64Array(4);
    this.breathToggleHead = 0;
    this.breathToggleCount = 0;

    this.stalkerPos = { x: 0, z: 0 };
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerSearchTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.stalkerSawAlcoveEntry = false;
    this.wasHiding = false;
    this.stalkerAnimPhase = 0;
    this.stalkerTargetYaw = 0;
    this.stalkerStalkTimer = 0;
    this.stalkerStalkCooldown = 4.0;
    this.stalkerJunctionPauseTimer = 0;
    this.stalkerJunctionPauseCooldown = 3.0;
    this.stalkerStareElapsed = 0;
    this.stalkerBlinkEvent = false;
    this.jumpscareTimer = 0;
    this.jumpscareStartYaw = 0;
    this.jumpscareStartPitch = 0;
    this.jumpscareStalkerYaw = 0;
    this.urgentInvestigate = false;
    this.breakerPingTimer = 0;
    this.wasRepairingBreaker = false;
    this.chaseMemoryTimer = 0;
    this.chaseHadLOS = false;
    this.stalkerStuckTimer = 0;
    this.timeSinceCloseEncounter = 0;
    this.hearingRepathTimer = 0;
    this.hasPatrolTarget = false;
    this.searchPointCount = 0;
    this.searchPointIndex = 0;

    this.roamNodes = [];
    this.patrolCells = [];
    this.sectorContainer = null;
    this.sectorLights = [];
    this.hazards = [];
    this.propColliders = [];
    this.sectorCode = 'SECTOR A-04';
    this.activeHazardType = '';
    this.wasSteppingHazard = false;
    this.glassStepTimer = 0;
    this.waterStepTimer = 0;
    this.hazardEventCooldown = 0;
    this.playerMovedThisFrame = false;
    this.roamIndex = -1;
    this.activePath = createPathBuffer();
    this.pathCursor = 0;
    this.repathTimer = 0;
    this.lastRetryTime = -1000;

    this.breakers = [];
    this.breakersDone = 0;
    this.activeBreakerIndex = -1;
    this.phase = 1;
    this.overrideTerminal = null;
    this.overrideProgress = 0;
    this.overridePingTimer = 0;
    this.wasOverriding = false;
    this.lockers = [];
    this.activeLocker = null;
    this.lockerState = 'NONE';
    this.lockerTransTimer = 0;
    this.lockerStartPos = { x: 0, z: 0 };
    this.lockerEndPos = { x: 0, z: 0 };
    this.lockerStartYaw = 0;
    this.lockerStartPitch = 0;
    this.lockerCloseSoundPlayed = false;
    this.lockerSawEntry = false;
    this.lockerInspectWarnTimer = 0;
    this.lockerEventCooldown = 0;
    this.breakerSparks = null;
    this.corridorFixtures = [];
    this.metalBangTimer = 0;
    this.lightPopTimer = 0;
    this.waterDripTimer = 0;
    this.radioStaticTimer = 0;
    this.lockerStaticCooldown = 0;
    this.exitDoor = null;
    this.powerNoticeTimer = 0;
    this.breathHoldDurationSec = 0;
    this.cameraPunchTimer = 0;
    this.exhaleGaspTimer = 0;
    this.exhaleGaspCooldown = 0;
    this.peakBpm = null;
    this.totalBlinks = 0;
    this.longestHoldSec = 0;
    this.panicLevel = 0;
    this.visorAlertTimer = 0;
    this.panicSpikeCooldown = 0;
    this.vocalAlertCooldown = 0;
    this.exprSpikeDwellSec = 0;
    this.prevMockPanicSpike = false;
    this.bpmSampleTimer = 0;
    this.bpmSampleCount = 0;
    this.bioEventCount = 0;
    this.panicSpikes = 0;
    this.vocalAlerts = 0;
    this.lastFogFar = BASE_FOG_FAR;
    this.bpmSamplePool = Array.from({ length: BPM_SAMPLE_CAP }, () => ({
      t: 0,
      bpm: null,
      panic: 0,
    }));
    this.bioEventPool = Array.from({ length: BIO_EVENT_CAP }, () => ({
      t: 0,
      type: '',
      label: '',
    }));

    // Pre-allocated scratch structs to keep update() allocation-free.
    this.playerSpawn = { x: 0, z: 0 };
    this.stalkerSpawn = { x: 0, z: 0 };
    this.tempPos = { x: 0, z: 0 };
    this.sanitizedTarget = { x: 0, z: 0 };
    this.stalkerStuckAnchor = { x: 0, z: 0 };
    this.investigateTarget = { x: 0, z: 0 };
    this.lastKnownPlayerPos = { x: 0, z: 0 };
    this.patrolTarget = { x: 0, z: 0 };
    this.playerVel = { x: 0, z: 0 };
    this.searchPoints = [
      { x: 0, z: 0 },
      { x: 0, z: 0 },
    ];
    this.forwardVec = { x: 0, y: 0, z: -1 };
    this.audioInput = {
      mode: 'mock',
      isHoldingBreath: false,
      pulseBpm: 75,
      oxygen: 100,
      stalkerDistance: 20,
      stalkerMoving: false,
      stalkerState: 'PATROL',
    };
  }

  init() {
    resetGameState();
    this.yaw = 0;
    this.pitch = 0;
    this.walkPhase = 0;
    this.flickerPhase = 0;
    this.elapsedSeconds = 0;
    this.graceTimer = STARTUP_GRACE_SECONDS;
    this.oxygen = 100;
    this.forcedGaspTimer = 0;
    this.forcedGaspCooldown = 0;
    this.raggedBreathTimer = 0;
    this.raggedBreathCooldown = 0;
    this.blinkDarkTimer = 0;
    this.heardAlertTimer = 0;
    this.wasBlinking = false;
    this.lastBlinkCount = 0;
    this.wasHoldingBreath = false;
    this.prevRawHoldState = false;
    this.breathToggleTimes.fill(-9999);
    this.breathToggleHead = 0;
    this.breathToggleCount = 0;
    this.#resetStalkerAIState(0, 0);
    this.lastRetryTime = -1000;
    this.breakers = [];
    this.patrolCells = [];
    this.sectorContainer = null;
    this.sectorLights = [];
    this.hazards = [];
    this.propColliders = [];
    this.sectorCode = 'SECTOR A-04';
    this.activeHazardType = '';
    this.wasSteppingHazard = false;
    this.glassStepTimer = 0;
    this.waterStepTimer = 0;
    this.hazardEventCooldown = 0;
    this.playerMovedThisFrame = false;
    this.breakersDone = 0;
    this.activeBreakerIndex = -1;
    this.wasRepairingBreaker = false;
    this.phase = 1;
    this.overrideTerminal = null;
    this.overrideProgress = 0;
    this.overridePingTimer = 0;
    this.wasOverriding = false;
    this.lockers = [];
    this.activeLocker = null;
    this.lockerState = 'NONE';
    this.lockerTransTimer = 0;
    this.lockerCloseSoundPlayed = false;
    this.lockerSawEntry = false;
    this.lockerInspectWarnTimer = 0;
    this.lockerEventCooldown = 0;
    this.breakerSparks = null;
    this.corridorFixtures = [];
    this.metalBangTimer = 0;
    this.lightPopTimer = 0;
    this.waterDripTimer = 0;
    this.radioStaticTimer = 0;
    this.lockerStaticCooldown = 0;
    this.exitDoor = null;
    this.powerNoticeTimer = 0;
    this.breathHoldDurationSec = 0;
    this.cameraPunchTimer = 0;
    this.exhaleGaspTimer = 0;
    this.exhaleGaspCooldown = 0;
    this.peakBpm = null;
    this.totalBlinks = 0;
    this.longestHoldSec = 0;
    this.panicLevel = 0;
    this.visorAlertTimer = 0;
    this.panicSpikeCooldown = 0;
    this.vocalAlertCooldown = 0;
    this.exprSpikeDwellSec = 0;
    this.prevMockPanicSpike = false;
    this.bpmSampleTimer = 0;
    this.bpmSampleCount = 0;
    this.bioEventCount = 0;
    this.panicSpikes = 0;
    this.vocalAlerts = 0;
    this.lastFogFar = BASE_FOG_FAR;
    this.#resetMicroScareTimers();
  }

  preload() {
    this.load.on(
      Phaser.Loader.Events.FILE_LOAD_ERROR,
      this.#onAssetLoadError,
      this,
    );
    for (let i = 0; i < FACILITY_TEXTURES.length; i += 1) {
      const [key, url] = FACILITY_TEXTURES[i];
      if (!this.textures.exists(key)) {
        this.load.image(key, url);
      }
    }
  }

  create() {
    const { width, height } = this.scale;
    this.hasWebGL = this.renderer.type === Phaser.WEBGL;

    this.#ensureProceduralTextures();
    ensureStalkerTextures(this);
    for (let i = 0; i < FACILITY_TEXTURES.length; i += 1) {
      const tex = this.textures.get(FACILITY_TEXTURES[i][0]);
      tex?.setFilter?.(Phaser.Textures.FilterMode.NEAREST);
      tex?.setWrap?.(Phaser.Textures.WrapMode.REPEAT);
    }

    this.horrorAudio = new HorrorAudio();
    const initialVolume = this.registry.get('masterVolume');
    this.horrorAudio.setMasterVolume(
      typeof initialVolume === 'number' ? initialVolume : 0.75,
    );
    void this.horrorAudio.preloadAssets();
    this.prevBioMode = bioState.mode;

    if (this.hasWebGL) {
      this.#createWorld3D(width, height);
      this.#createVisorFilters();
    } else {
      this.add
        .text(
          width / 2,
          height / 2,
          'WebGL is required for World3D rendering.',
          {
            color: '#f87171',
            fontSize: '20px',
          },
        )
        .setOrigin(0.5);
    }

    // 2D overlays work in both WebGL and Canvas without extra filter passes.
    this.blinkOverlay = this.add
      .rectangle(width / 2, height / 2, width, height, 0x000000, 1)
      .setDepth(50)
      .setVisible(false);

    this.caughtFlashOverlay = this.add
      .rectangle(width / 2, height / 2, width, height, 0x991b1b, 1)
      .setDepth(45)
      .setAlpha(0)
      .setVisible(false);

    // Dedicate E to Interact; ArrowLeft/ArrowRight handle keyboard turning fallback.
    this.keys = this.input.keyboard.addKeys('W,A,S,D,E,UP,DOWN,LEFT,RIGHT,R');

    this.input.on(Phaser.Input.Events.POINTER_UP, this.#onPointerUp, this);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.#onPointerMove, this);
    this.input.keyboard.once(
      Phaser.Input.Keyboard.Events.ANY_KEY_DOWN,
      this.#unlockAudio,
      this,
    );
    this.input.manager.events.on(
      Phaser.Input.Events.POINTERLOCK_CHANGE,
      this.#onPointerLockChange,
      this,
    );

    const canvas = this.game?.canvas;
    this.boundCanvas = canvas || null;
    if (canvas) {
      canvas.addEventListener('click', this.#onCanvasClick);
    }
    document.addEventListener(
      'pointerlockchange',
      this.#onDocumentPointerLockChange,
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.#onShutdown, this);
  }

  update(time, delta) {
    if (!this.hasWebGL || !this.world || !this.keys || gameState.paused) return;

    const dt = Math.min(delta / 1000, 0.05);

    if (gameState.caught || gameState.escaped) {
      if (
        Phaser.Input.Keyboard.JustDown(this.keys.R) &&
        time - this.lastRetryTime >= 300
      ) {
        this.lastRetryTime = time;
        this.resetRun();
      }
      return;
    }

    if (gameState.jumpscare) {
      this.jumpscareTimer = Math.max(0, this.jumpscareTimer - dt);
      this.#updateJumpscareSequence(time, dt);
      if (this.jumpscareTimer <= 0) {
        this.world.camera.rotationZ = 0;
        this.flashlight?.setColor(0xffe4b5);
        this.playerFillLight?.setColor(0x6688aa).setIntensity(0.7);
        gameState.jumpscare = false;
        this.#triggerCaught();
      }
      return;
    }

    this.elapsedSeconds += dt;
    if (this.graceTimer > 0) {
      this.graceTimer = Math.max(0, this.graceTimer - dt);
    }
    if (this.heardAlertTimer > 0) {
      this.heardAlertTimer = Math.max(0, this.heardAlertTimer - dt);
    }
    if (this.cameraPunchTimer > 0) {
      this.cameraPunchTimer = Math.max(0, this.cameraPunchTimer - dt);
    }
    if (this.exhaleGaspTimer > 0) {
      this.exhaleGaspTimer = Math.max(0, this.exhaleGaspTimer - dt);
    }
    if (this.exhaleGaspCooldown > 0) {
      this.exhaleGaspCooldown = Math.max(0, this.exhaleGaspCooldown - dt);
    }
    if (this.powerNoticeTimer > 0) {
      this.powerNoticeTimer = Math.max(0, this.powerNoticeTimer - dt);
      if (this.powerNoticeTimer <= 0) {
        gameState.powerNotice = '';
      }
    }
    if (this.visorAlertTimer > 0) {
      this.visorAlertTimer = Math.max(0, this.visorAlertTimer - dt);
      if (this.visorAlertTimer <= 0) {
        gameState.visorAlert = '';
      }
    }
    if (this.lockerEventCooldown > 0) {
      this.lockerEventCooldown = Math.max(0, this.lockerEventCooldown - dt);
    }

    const validLivePulse =
      bioState.mode === 'live' &&
      bioState.pulseBpm >= 40 &&
      bioState.pulseBpm <= 185 &&
      (bioState.pulseStable || bioState.pulseConfidence >= 40);
    if (validLivePulse) {
      const bpm = Math.round(bioState.pulseBpm);
      this.peakBpm = this.peakBpm === null ? bpm : Math.max(this.peakBpm, bpm);
    }

    if (this.prevBioMode === 'live' && bioState.mode === 'mock') {
      this.horrorAudio.playSensorOfflineCue();
    }
    this.prevBioMode = bioState.mode;

    this.#updatePlayerControl(dt);
    const preStalkerDist = this.#distanceXZ(
      this.world.camera.x,
      this.world.camera.z,
      this.stalkerPos.x,
      this.stalkerPos.z,
    );
    this.#updateFloorHazards(dt, preStalkerDist);
    this.#updatePanicDirector(dt, preStalkerDist, validLivePulse);
    this.#updateFlashlightAndFill(time, dt, preStalkerDist);
    this.#updateCorridorFixtures(time, dt);
    this.#updateAntiSpam(dt, time);
    this.#updateOxygenAndFilters(dt);
    this.#updateBlinkMechanic(dt);
    this.#updateObjectiveAndCompass(dt);

    if (gameState.escaped) return;

    const stalkerMoving = this.#updateStalkerAI(dt);
    this.#updateStalkerAnimation(dt, time, stalkerMoving);
    this.stalkerRig?.setPosition(this.stalkerPos.x, this.stalkerPos.z);

    const stalkerDist = this.#distanceXZ(
      this.world.camera.x,
      this.world.camera.z,
      this.stalkerPos.x,
      this.stalkerPos.z,
    );
    this.#updateMicroScares(dt, stalkerDist);

    const silentBreath =
      bioState.isHoldingBreath &&
      this.forcedGaspTimer <= 0 &&
      this.raggedBreathTimer <= 0;
    const hiding = isAlcoveWorldPosition(
      this.world.camera.x,
      this.world.camera.z,
    );

    const noisyOverride = bioState.isTalking || bioState.excessiveMotion;
    gameState.oxygen = this.oxygen;
    gameState.stalkerState = this.stalkerState;
    gameState.stalkerDistance = stalkerDist;
    gameState.forcedGaspActive = this.forcedGaspTimer > 0;
    gameState.inLocker = this.lockerState !== 'NONE';
    gameState.isHiding = hiding || this.lockerState === 'INSIDE';
    gameState.heardAlert =
      this.heardAlertTimer > 0 && (!silentBreath || noisyOverride);
    gameState.raggedBreathAlert = this.raggedBreathTimer > 0;
    gameState.elapsedSeconds = this.elapsedSeconds;
    gameState.panicLevel = this.panicLevel;
    gameState.restingBpm =
      bioState.mode === 'live' ? bioState.restingBpm : null;
    gameState.dominantExpression = bioState.dominantExpression;

    if (this.bpmSampleCount === 0) {
      this.#recordBpmSample(validLivePulse);
    } else {
      this.bpmSampleTimer += dt;
      if (this.bpmSampleTimer >= 1.0) {
        this.bpmSampleTimer -= 1.0;
        this.#recordBpmSample(validLivePulse);
      }
    }
    this.#syncRunStats();

    const cam = this.world.camera;
    this.horrorAudio.updateListener(cam.x, cam.y, cam.z, this.yaw, this.pitch);
    this.horrorAudio.updateStalkerPosition(
      this.stalkerPos.x,
      1.35,
      this.stalkerPos.z,
    );
    this.audioInput.mode = bioState.mode;
    this.audioInput.isHoldingBreath = silentBreath;
    this.audioInput.pulseBpm = bioState.pulseBpm;
    this.audioInput.oxygen = this.oxygen;
    this.audioInput.stalkerDistance = stalkerDist;
    this.audioInput.stalkerMoving = stalkerMoving;
    this.audioInput.stalkerState = this.stalkerState;
    this.horrorAudio.update(delta, this.audioInput);

    // Alcove safety: only catch inside an alcove if Stalker saw entry or player made noise.
    const canCatchInCurrentSpot =
      !hiding || this.stalkerSawAlcoveEntry || !silentBreath || noisyOverride;
    if (
      this.lockerState === 'NONE' &&
      this.graceTimer <= 0 &&
      this.stalkerState === 'CHASE' &&
      stalkerDist <= STALKER_CAUGHT_DISTANCE &&
      canCatchInCurrentSpot
    ) {
      this.#triggerJumpscare();
    }
  }

  /** Reset player, Stalker, breakers, exit door, overlays, filters, and audio in-place. */
  setMasterVolume(volume) {
    this.horrorAudio?.setMasterVolume(volume);
  }

  setPaused(paused) {
    const nextPaused = Boolean(paused);
    gameState.paused = nextPaused;
    this.horrorAudio?.setPaused(nextPaused);
    if (nextPaused) {
      this.input.keyboard?.resetKeys();
      this.#releasePointerLock();
    }
  }

  resetRun() {
    if (!this.world) return;

    const canvas = this.game?.canvas;
    const wasLocked = Boolean(
      (this.input.mouse && this.input.mouse.locked) ||
      (canvas && document.pointerLockElement === canvas),
    );
    resetGameState();
    gameState.pointerLocked = wasLocked;
    gameState.breakersTotal = this.breakers.length;
    gameState.runStats.breakersTotal = this.breakers.length;
    resetTransientBioState();
    this.input.keyboard?.resetKeys();

    this.yaw = 0;
    this.pitch = 0;
    this.walkPhase = 0;
    this.flickerPhase = 0;
    this.elapsedSeconds = 0;
    this.graceTimer = STARTUP_GRACE_SECONDS;
    this.oxygen = 100;
    this.forcedGaspTimer = 0;
    this.forcedGaspCooldown = 0;
    this.raggedBreathTimer = 0;
    this.raggedBreathCooldown = 0;
    this.blinkDarkTimer = 0;
    this.heardAlertTimer = 0;
    this.powerNoticeTimer = 0;
    this.breathHoldDurationSec = 0;
    this.cameraPunchTimer = 0;
    this.exhaleGaspTimer = 0;
    this.exhaleGaspCooldown = 0;
    this.peakBpm = null;
    this.totalBlinks = 0;
    this.longestHoldSec = 0;
    this.panicLevel = 0;
    this.visorAlertTimer = 0;
    this.panicSpikeCooldown = 0;
    this.vocalAlertCooldown = 0;
    this.exprSpikeDwellSec = 0;
    this.prevMockPanicSpike = false;
    this.bpmSampleTimer = 0;
    this.bpmSampleCount = 0;
    this.bioEventCount = 0;
    this.panicSpikes = 0;
    this.vocalAlerts = 0;
    this.lastFogFar = BASE_FOG_FAR;
    this.world.setFog(0x05070c, 3.2, BASE_FOG_FAR);
    this.wasBlinking = false;
    this.lastBlinkCount = 0;
    this.wasHoldingBreath = false;
    this.prevRawHoldState = false;
    this.prevBioMode = bioState.mode;

    this.breathToggleTimes.fill(-9999);
    this.breathToggleHead = 0;
    this.breathToggleCount = 0;

    this.activeBreakerIndex = -1;
    this.wasRepairingBreaker = false;
    this.breakersDone = 0;
    this.phase = 1;
    this.overrideProgress = 0;
    this.overridePingTimer = 0;
    this.wasOverriding = false;
    this.activeLocker = null;
    this.lockerState = 'NONE';
    this.lockerTransTimer = 0;
    this.lockerCloseSoundPlayed = false;
    this.lockerSawEntry = false;
    this.lockerInspectWarnTimer = 0;
    this.lockerEventCooldown = 0;
    this.activeHazardType = '';
    this.wasSteppingHazard = false;
    this.glassStepTimer = 0;
    this.waterStepTimer = 0;
    this.hazardEventCooldown = 0;
    this.playerMovedThisFrame = false;
    this.#resetMicroScareTimers();

    this.breakerSparks?.killAll?.();
    this.#clearSectorGeometry();
    this.sectorCode = generateShuffledSector();
    gameState.sectorCode = this.sectorCode;
    gameState.runStats.sectorCode = this.sectorCode;
    this.#buildSectorGeometry();

    this.#resetStalkerAIState(this.stalkerSpawn.x, this.stalkerSpawn.z);

    this.world.camera.rotationZ = 0;
    this.world.camera.setPosition(
      this.playerSpawn.x,
      EYE_HEIGHT,
      this.playerSpawn.z,
    );
    this.flashlight?.setColor(0xffe4b5);
    this.playerFillLight?.setColor(0x6688aa).setIntensity(0.7);
    this.#updateCameraOrientation();
    this.#updateFlashlightAndFill(0, 0, 20);
    this.stalkerRig?.setPosition(this.stalkerSpawn.x, this.stalkerSpawn.z);
    this.stalkerRig?.setYawImmediate(0);
    this.stalkerRig?.updatePose('PATROL', 0, 0.016, 0, 0, false);
    this.#updateCompassTelemetry();

    if (this.blinkOverlay) {
      this.blinkOverlay.setAlpha(1).setVisible(false);
    }
    if (this.caughtFlashOverlay) {
      this.tweens.killTweensOf(this.caughtFlashOverlay);
      this.caughtFlashOverlay.setAlpha(0).setVisible(false);
    }
    if (this.vignetteFilter) {
      this.vignetteFilter.strength = 0.38;
      this.vignetteFilter.radius = 0.58;
    }
    if (this.blurFilter) {
      this.blurFilter.strength = 0;
      this.blurFilter.setActive(false);
    }

    this.horrorAudio?.reset();
    this.game?.events?.emit('run-restarted');
  }

  #createWorld3D(width, height) {
    const world = this.add.world3D(width / 2, height / 2, width, height);
    world.setBackgroundColor(0x05070c);
    world.setAmbientColor(0x1b2230);
    world.setFog(0x05070c, 3.2, 16.5);
    world.setGlow(2.0, 1.2, 0.25);
    world.setTiledLights(12);

    // Generous near plane avoids depth-buffer z-fighting on corridor walls and decals.
    world.camera.setPerspective(62, 0.18, 45);

    // Floor & ceiling planes persist cleanly across sector rebuilds.
    world
      .addPlane(0, 0, 0, WORLD_WIDTH, WORLD_DEPTH, 'corridor_floor')
      .setTextureRepeat(GRID_COLS, GRID_ROWS)
      .setTint(0xc8d0da);
    world
      .addPlane(0, WALL_HEIGHT, 0, WORLD_WIDTH, WORLD_DEPTH, 'grunge_tile')
      .setTextureRepeat(GRID_COLS, GRID_ROWS)
      .setRotation(Math.PI, 0, 0)
      .setTint(0x6e7884);

    if (typeof world.addParticles === 'function') {
      this.breakerSparks = world.addParticles(0, 0, 0, 'ps1-spark', {
        emitting: false,
        maxParticles: 24,
        lifespan: { min: 220, max: 480 },
        speed: { min: 0.8, max: 2.6 },
        spread: 115,
        gravityY: -5.5,
        size: { start: 0.08, end: 0.02 },
        alpha: { start: 1, end: 0 },
        tint: { start: 0xfff3b0, end: 0xf97316 },
        blendMode: 'ADD',
        glow: 0.9,
      });
    }

    ensurePropGeometries(world);
    this.world = world;

    this.sectorCode = generateShuffledSector();
    gameState.sectorCode = this.sectorCode;
    gameState.runStats.sectorCode = this.sectorCode;
    this.#buildSectorGeometry();

    world.camera.setPosition(
      this.playerSpawn.x,
      EYE_HEIGHT,
      this.playerSpawn.z,
    );
    this.#updateCameraOrientation();

    // Handheld flashlight spot light + soft player fill light synced to camera every frame.
    this.flashlight = world
      .addLight(
        this.playerSpawn.x,
        EYE_HEIGHT - 0.1,
        this.playerSpawn.z - 0.15,
        22,
        0xffe4b5,
        4.5,
      )
      .setCone(0.9, 0.55);

    this.playerFillLight = world.addLight(
      this.playerSpawn.x,
      EYE_HEIGHT,
      this.playerSpawn.z,
      4.5,
      0x6688aa,
      0.7,
    );

    this.stalkerRig = new StalkerRig(
      world,
      this.stalkerSpawn.x,
      this.stalkerSpawn.z,
    );
    this.stalkerRig.setYawImmediate(0);
    this.stalkerRig.updatePose('PATROL', 0, 0.016, 0, 0, false);

    this.#updateFlashlightAndFill(0, 0, 20);
    this.#updateCompassTelemetry();
  }

  #clearSectorGeometry() {
    if (this.sectorContainer) {
      this.sectorContainer.destroy();
      this.sectorContainer = null;
    }
    if (this.world) {
      for (let i = 0; i < this.sectorLights.length; i += 1) {
        this.world.removeLight(this.sectorLights[i]);
      }
    }
    this.sectorLights.length = 0;
    this.breakers = [];
    this.corridorFixtures = [];
    this.exitDoor = null;
    this.overrideTerminal = null;
    this.lockers = [];
    this.activeLocker = null;
    this.hazards = [];
    this.propColliders = [];
  }

  #buildSectorGeometry() {
    const world = this.world;
    if (!world) return;

    const sectorRoot = world.addContainer(0, 0, 0);
    this.sectorContainer = sectorRoot;
    this.sectorLights = [];

    // 1. Interior & perimeter walls, pillars, and dark-metal hiding alcoves.
    for (let row = 0; row < GRID_ROWS; row += 1) {
      for (let col = 0; col < GRID_COLS; col += 1) {
        const ch = getCellChar(col, row);
        if (ch !== '#' && ch !== 'M') continue;

        const wx = cellToWorldX(col);
        const wz = cellToWorldZ(row);
        const isAlcoveWall = ch === 'M';
        sectorRoot.add(
          world
            .addBox(
              wx,
              WALL_HEIGHT * 0.5,
              wz,
              CELL_SIZE,
              WALL_HEIGHT,
              CELL_SIZE,
              isAlcoveWall ? 'grunge_tile' : 'concrete_dirty',
            )
            .setTextureRepeat(1, 1.6)
            .setTint(isAlcoveWall ? 0x627080 : 0x8e99a6),
        );
      }
    }

    // 2. Floor noise hazards: broken glass & standing water patches.
    this.hazards = createHazardPlacements();
    for (let i = 0; i < this.hazards.length; i += 1) {
      const h = this.hazards[i];
      const texKey = h.type === 'GLASS' ? 'ps1-decal-glass' : 'ps1-decal-water';
      const decal = world
        .addDecal(h.x, 0, h.z, 0, 1, 0, 2.0, texKey, null, h.rot)
        .setTint(h.type === 'GLASS' ? 0xdbeafe : 0x90b8ce);
      sectorRoot.add(decal);
    }

    // 3. Damp dirty_floor patches on non-hazard corridor tiles.
    const hazardKeys = new Set(
      this.hazards.map((h) => h.row * GRID_COLS + h.col),
    );
    let dampPlaced = 0;
    for (let row = 3; row < GRID_ROWS - 3 && dampPlaced < 5; row += 3) {
      for (let col = 2; col < GRID_COLS - 2 && dampPlaced < 5; col += 4) {
        if (getCellChar(col, row) !== '.') continue;
        if (hazardKeys.has(row * GRID_COLS + col)) continue;
        const dx = cellToWorldX(col);
        const dz = cellToWorldZ(row);
        const rot = dampPlaced * 0.8 + 0.4;
        sectorRoot.add(
          world
            .addDecal(dx, 0, dz, 0, 1, 0, 1.95, 'dirty_floor', null, rot)
            .setTint(0x6c756c),
        );
        sectorRoot.add(
          world.addDecal(
            dx + 0.16,
            0,
            dz - 0.14,
            0,
            1,
            0,
            1.4,
            'ps1-decal-grime',
            null,
            rot + 0.7,
          ),
        );
        dampPlaced += 1;
      }
    }

    // 4. Hiding alcove warning decals, damp floors, and dim cyan sanctuary lights.
    const alcoves = createAlcoveLightCoords();
    for (let i = 0; i < alcoves.length; i += 1) {
      const al = alcoves[i];
      sectorRoot.add(
        world
          .addDecal(al.x, 0, al.z, 0, 1, 0, 1.9, 'dirty_floor', null, i * 0.8)
          .setTint(0x657065),
      );
      sectorRoot.add(
        world.addDecal(
          al.doorX,
          0,
          al.doorZ,
          0,
          1,
          0,
          1.5,
          'ps1-decal-warning',
          null,
          al.doorHorizontal ? Math.PI * 0.5 : 0,
        ),
      );
      this.sectorLights.push(
        world.addLight(al.x, WALL_HEIGHT - 0.55, al.z, 4.0, 0x3b667a, 0.9),
      );
    }

    // 5. Emergency corridor point lights + rust_metal fluorescent tube housings.
    const corridorLights = createCorridorLightCoords();
    this.corridorFixtures = [];
    for (let i = 0; i < corridorLights.length; i += 1) {
      const cl = corridorLights[i];
      const light = world.addLight(
        cl.x,
        WALL_HEIGHT - 0.35,
        cl.z,
        6.5,
        cl.color,
        1.3,
      );
      this.sectorLights.push(light);
      const alongX = i % 2 === 1;
      sectorRoot.add(
        world
          .addBox(
            cl.x,
            WALL_HEIGHT - 0.03,
            cl.z,
            alongX ? 1.15 : 0.22,
            0.06,
            alongX ? 0.22 : 1.15,
            'rust_metal',
          )
          .setTint(0x64748b),
      );
      const tubeMesh = world
        .addBox(
          cl.x,
          WALL_HEIGHT - 0.075,
          cl.z,
          alongX ? 0.96 : 0.09,
          0.045,
          alongX ? 0.09 : 0.96,
        )
        .setTint(cl.color)
        .setLighting(false)
        .setGlow(0.85);
      sectorRoot.add(tubeMesh);
      this.corridorFixtures.push({
        light,
        tubeMesh,
        baseColor: cl.color,
        baseIntensity: 1.3,
        flicker: i === 0 || i === 4,
        seed: i * 1.9 + 0.7,
        x: cl.x,
        z: cl.z,
        popState: 'ON',
        popTimer: 0,
      });
    }

    // 6. 3 randomized Circuit Breakers mounted onto adjacent walls.
    const breakerConfigs = createBreakerConfigs();
    this.breakers = [];
    for (let i = 0; i < breakerConfigs.length; i += 1) {
      const cfg = breakerConfigs[i];
      const offset = CELL_SIZE * 0.5 - 0.14;
      const bx = cfg.x + cfg.wallDx * offset;
      const bz = cfg.z + cfg.wallDz * offset;
      const mountedXAxis = cfg.wallDx !== 0;

      sectorRoot.add(
        world
          .addBox(
            bx,
            1.35,
            bz,
            mountedXAxis ? 0.28 : 0.56,
            0.78,
            mountedXAxis ? 0.56 : 0.28,
            'rust_metal',
          )
          .setTint(0xb0b8c2),
      );

      sectorRoot.add(
        world
          .addCylinder(
            bx - cfg.wallDx * 0.04,
            2.47,
            bz - cfg.wallDz * 0.04,
            0.045,
            1.46,
            'rust_metal',
            null,
            8,
          )
          .setTint(0x88929e),
      );

      const indX = bx - cfg.wallDx * 0.16;
      const indZ = bz - cfg.wallDz * 0.16;
      const indicator = world
        .addBox(
          indX,
          1.48,
          indZ,
          mountedXAxis ? 0.06 : 0.34,
          0.22,
          mountedXAxis ? 0.34 : 0.06,
        )
        .setTint(0xef4444)
        .setLighting(false)
        .setGlow(0.95);
      sectorRoot.add(indicator);

      const light = world.addLight(
        cfg.x - cfg.wallDx * 0.2,
        1.5,
        cfg.z - cfg.wallDz * 0.2,
        5.5,
        0xef4444,
        1.4,
      );
      this.sectorLights.push(light);

      this.breakers.push({
        id: cfg.id,
        label: `BREAKER ${cfg.id}`,
        x: cfg.x,
        z: cfg.z,
        mountX: indX,
        mountZ: indZ,
        col: cfg.col,
        row: cfg.row,
        activated: false,
        progress: 0,
        flashTimer: 0,
        indicator,
        light,
      });
    }
    gameState.breakersTotal = this.breakers.length;
    gameState.runStats.breakersTotal = this.breakers.length;

    // 7. Exit Airlock Door on North bulkhead.
    const exitCfg = findExitDoorConfig();
    const exitOffset = CELL_SIZE * 0.5 - 0.16;
    const ex = exitCfg.x + exitCfg.wallDx * exitOffset;
    const ez = exitCfg.z + exitCfg.wallDz * exitOffset;
    const exitOnX = exitCfg.wallDx !== 0;

    sectorRoot.add(
      world
        .addBox(
          ex,
          WALL_HEIGHT * 0.5,
          ez,
          exitOnX ? 0.3 : 1.85,
          WALL_HEIGHT - 0.05,
          exitOnX ? 1.85 : 0.3,
          'rust_metal',
        )
        .setTint(0xb8c0cc),
    );

    this.#createFacilityClutter(
      world,
      sectorRoot,
      alcoves,
      exitCfg,
      corridorLights,
    );

    // 8. Hiding lockers, central Security Override Terminal & industrial props.
    const lockerConfigs = createLockerPlacements(this.hazards);
    this.lockers = [];
    this.propColliders = [];
    for (let i = 0; i < lockerConfigs.length; i += 1) {
      const cfg = lockerConfigs[i];
      const { root, doorPivot } = buildHidingLocker(world, sectorRoot, cfg);
      const lockerObj = {
        ...cfg,
        root,
        doorPivot,
        doorAngle: 0,
      };
      this.lockers.push(lockerObj);
      this.propColliders.push({
        x: cfg.x,
        z: cfg.z,
        cellX: cfg.cellX,
        cellZ: cfg.cellZ,
        radius: cfg.radius,
        lockerRef: lockerObj,
      });
    }

    const overrideCfg = createOverrideTerminalConfig();
    const terminalParts = buildOverrideTerminal(world, sectorRoot, overrideCfg);
    this.sectorLights.push(terminalParts.light);
    this.overrideTerminal = {
      ...overrideCfg,
      ...terminalParts,
      mountX: overrideCfg.x + overrideCfg.wallDx * 0.36,
      mountZ: overrideCfg.z + overrideCfg.wallDz * 0.36,
      activated: false,
    };
    this.propColliders.push({
      x: overrideCfg.x + overrideCfg.wallDx * 0.46,
      z: overrideCfg.z + overrideCfg.wallDz * 0.46,
      cellX: overrideCfg.x,
      cellZ: overrideCfg.z,
      radius: 0.34,
    });

    const { cornerProps, wallValves } = createPropPlacements(
      this.hazards,
      lockerConfigs,
    );
    for (let i = 0; i < cornerProps.length; i += 1) {
      const cp = cornerProps[i];
      if (cp.kind === 'CRATE') {
        buildMetalCrateCluster(world, sectorRoot, cp.x, cp.z, cp.rotY);
      } else {
        buildRustBarrel(world, sectorRoot, cp.x, cp.z, i);
      }
      this.propColliders.push({
        x: cp.x,
        z: cp.z,
        cellX: cp.cellX,
        cellZ: cp.cellZ,
        radius: cp.radius,
      });
    }
    for (let i = 0; i < wallValves.length; i += 1) {
      const wv = wallValves[i];
      buildWallValveManifold(
        world,
        sectorRoot,
        wv.x,
        wv.z,
        wv.wallDx,
        wv.wallDz,
      );
    }

    const statusBar = world
      .addBox(
        ex - exitCfg.wallDx * 0.17,
        2.3,
        ez - exitCfg.wallDz * 0.17,
        exitOnX ? 0.08 : 1.4,
        0.24,
        exitOnX ? 1.4 : 0.08,
      )
      .setTint(0xef4444)
      .setLighting(false)
      .setGlow(1.0);
    sectorRoot.add(statusBar);

    const exitLight = world.addLight(
      exitCfg.x - exitCfg.wallDx * 0.2,
      2.2,
      exitCfg.z - exitCfg.wallDz * 0.2,
      6.5,
      0xef4444,
      1.6,
    );
    this.sectorLights.push(exitLight);

    this.exitDoor = {
      x: exitCfg.x,
      z: exitCfg.z,
      unlocked: false,
      statusBar,
      light: exitLight,
    };

    const playerSpawn = findSpawnPoint('P');
    this.playerSpawn.x = playerSpawn.x;
    this.playerSpawn.z = playerSpawn.z;

    const stalkerSpawn = findSpawnPoint('S');
    this.stalkerSpawn.x = stalkerSpawn.x;
    this.stalkerSpawn.z = stalkerSpawn.z;
    this.stalkerPos.x = stalkerSpawn.x;
    this.stalkerPos.z = stalkerSpawn.z;

    this.roamNodes = createRoamNodes();
    this.roamIndex = -1;

    this.patrolCells = [];
    for (let row = 0; row < GRID_ROWS; row += 1) {
      for (let col = 0; col < GRID_COLS; col += 1) {
        if (!isSolidCell(col, row) && getCellChar(col, row) !== 'A') {
          this.patrolCells.push({
            x: cellToWorldX(col),
            z: cellToWorldZ(row),
          });
        }
      }
    }
  }

  #createFacilityClutter(world, sectorRoot, alcoves, exitCfg, corridorLights) {
    // 1. Overhead rust_metal conduit pipes running beneath the 3.2m ceiling (zero floor collision).
    const pipeY = WALL_HEIGHT - 0.13;
    const spanLen = (GRID_COLS - 2) * CELL_SIZE;
    const xPipeRows = [5, 11];
    for (let i = 0; i < xPipeRows.length; i += 1) {
      const pz = cellToWorldZ(xPipeRows[i]) - 0.35;
      sectorRoot.add(
        world
          .addCylinder(0, pipeY, pz, 0.075, spanLen, 'rust_metal', null, 8)
          .setRotation(0, 0, Math.PI * 0.5)
          .setTextureRepeat(1, 10)
          .setTint(0x9ca3af),
      );
      sectorRoot.add(
        world
          .addCylinder(
            0,
            pipeY + 0.02,
            pz + 0.18,
            0.045,
            spanLen,
            'rust_metal',
            null,
            8,
          )
          .setRotation(0, 0, Math.PI * 0.5)
          .setTextureRepeat(1, 12)
          .setTint(0x7c8490),
      );
    }

    const zPipeCols = [4, 13];
    for (let i = 0; i < zPipeCols.length; i += 1) {
      const px = cellToWorldX(zPipeCols[i]) + 0.35;
      sectorRoot.add(
        world
          .addCylinder(
            px,
            pipeY - 0.05,
            0,
            0.065,
            spanLen,
            'rust_metal',
            null,
            8,
          )
          .setRotation(Math.PI * 0.5, 0, 0)
          .setTextureRepeat(1, 10)
          .setTint(0x9ca3af),
      );
    }

    // 2. Interior pillar baseboard collars & wall trim built dynamically from active grid.
    for (let row = 2; row <= GRID_ROWS - 3; row += 1) {
      let col = 2;
      while (col <= GRID_COLS - 3) {
        if (getCellChar(col, row) !== '#') {
          col += 1;
          continue;
        }
        const startCol = col;
        while (col + 1 <= GRID_COLS - 3 && getCellChar(col + 1, row) === '#') {
          col += 1;
        }
        const endCol = col;
        const runCols = endCol - startCol + 1;
        const centerX = (cellToWorldX(startCol) + cellToWorldX(endCol)) * 0.5;
        const wz = cellToWorldZ(row);
        const spanW = runCols * CELL_SIZE + 0.05;

        sectorRoot.add(
          world
            .addBox(centerX, 0.08, wz, spanW, 0.16, 2.05, 'rust_metal')
            .setTextureRepeat(2 * runCols, 0.25)
            .setTint(0x7d8590),
        );
        sectorRoot.add(
          world
            .addBox(
              centerX,
              WALL_HEIGHT - 0.06,
              wz,
              spanW,
              0.12,
              2.05,
              'rust_metal',
            )
            .setTextureRepeat(2 * runCols, 0.25)
            .setTint(0x707884),
        );
        col += 1;
      }
    }

    // 3. Overhead metal header beams framing each hiding alcove doorway & Exit Airlock.
    for (let i = 0; i < alcoves.length; i += 1) {
      const al = alcoves[i];
      const beamX = (al.x + al.doorX) * 0.5;
      const beamZ = (al.z + al.doorZ) * 0.5;
      sectorRoot.add(
        world
          .addBox(
            beamX,
            2.84,
            beamZ,
            al.doorHorizontal ? 0.24 : 1.96,
            0.68,
            al.doorHorizontal ? 1.96 : 0.24,
            'rust_metal',
          )
          .setTextureRepeat(1.5, 0.5)
          .setTint(0x7c8694),
      );
    }

    const exitOnX = exitCfg.wallDx !== 0;
    sectorRoot.add(
      world
        .addBox(
          exitCfg.x + exitCfg.wallDx * 0.72,
          2.84,
          exitCfg.z + exitCfg.wallDz * 0.72,
          exitOnX ? 0.28 : 1.96,
          0.68,
          exitOnX ? 1.96 : 0.28,
          'rust_metal',
        )
        .setTextureRepeat(1.5, 0.5)
        .setTint(0x9aa4b2),
    );

    // 4. Two dead broken fluorescent tube housings in outer patrol corridors (zero extra lights).
    const lightSet = new Set(
      corridorLights.map((l) => l.row * GRID_COLS + l.col),
    );
    let deadCount = 0;
    for (let row = 2; row <= GRID_ROWS - 3 && deadCount < 2; row += 12) {
      for (let col = 2; col <= GRID_COLS - 3 && deadCount < 2; col += 12) {
        if (getCellChar(col, row) !== '.') continue;
        if (lightSet.has(row * GRID_COLS + col)) continue;
        const tx = cellToWorldX(col);
        const tz = cellToWorldZ(row);
        const alongX = deadCount % 2 === 0;
        sectorRoot.add(
          world
            .addBox(
              tx,
              WALL_HEIGHT - 0.03,
              tz,
              alongX ? 1.15 : 0.22,
              0.06,
              alongX ? 0.22 : 1.15,
              'rust_metal',
            )
            .setTint(0x525a66),
        );
        sectorRoot.add(
          world
            .addBox(
              tx,
              WALL_HEIGHT - 0.075,
              tz,
              alongX ? 0.96 : 0.09,
              0.045,
              alongX ? 0.09 : 0.96,
            )
            .setTint(0x1f2630),
        );
        deadCount += 1;
      }
    }
  }

  #resetMicroScareTimers() {
    this.metalBangTimer = 18 + Math.random() * 14;
    this.lightPopTimer = 24 + Math.random() * 16;
    this.waterDripTimer = 9 + Math.random() * 7;
    this.radioStaticTimer = 22 + Math.random() * 16;
    this.lockerStaticCooldown = 0;
  }

  #pickPatrolCellInRing(px, pz, minDist, maxDist, requireNoLOS, biasBehind) {
    const count = this.patrolCells.length;
    if (count === 0) return null;

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const startIdx = Math.floor(Math.random() * count);
    let fallback = null;

    for (let i = 0; i < count; i += 1) {
      const cell = this.patrolCells[(startIdx + i) % count];
      const d = this.#distanceXZ(px, pz, cell.x, cell.z);
      if (d < minDist || d > maxDist) continue;
      if (requireNoLOS && hasLineOfSight(px, pz, cell.x, cell.z)) continue;

      if (!biasBehind) return cell;
      const dot = ((cell.x - px) * fwdX + (cell.z - pz) * fwdZ) / (d || 1);
      if (dot <= 0.35) return cell;
      if (!fallback) fallback = cell;
    }

    return fallback;
  }

  #updateMicroScares(dt, stalkerDist) {
    if (
      this.graceTimer > 0 ||
      this.stalkerState === 'CHASE' ||
      gameState.jumpscare ||
      gameState.paused ||
      gameState.caught ||
      gameState.escaped ||
      !this.world
    ) {
      return;
    }

    const cam = this.world.camera;
    const px = cam.x;
    const pz = cam.z;
    this.lockerStaticCooldown = Math.max(0, this.lockerStaticCooldown - dt);

    // 1. Distant Metal Bang (18-32s, slightly tighter with panicLevel / Phase 2+).
    const tensionRate =
      1 + this.panicLevel * 0.25 + (this.phase >= 2 ? 0.15 : 0);
    this.metalBangTimer -= dt * tensionRate;
    if (this.metalBangTimer <= 0) {
      const cell = this.#pickPatrolCellInRing(px, pz, 9.0, 17.0, true, true);
      if (cell) {
        this.horrorAudio.playSpatialMetalBang(
          cell.x,
          1.4,
          cell.z,
          0.9 + this.panicLevel * 0.2,
        );
      }
      this.metalBangTimer = 18 + Math.random() * 14;
    }

    // 2. Ceiling Fluorescent Buzz & Blackout Pop (24-40s, reuses existing fixtures).
    this.lightPopTimer -= dt;
    if (this.lightPopTimer <= 0) {
      let chosenFixture = null;
      const fCount = this.corridorFixtures.length;
      if (fCount > 0) {
        const start = Math.floor(Math.random() * fCount);
        for (let i = 0; i < fCount; i += 1) {
          const fx = this.corridorFixtures[(start + i) % fCount];
          if (fx.popState !== 'ON') continue;
          const d = this.#distanceXZ(px, pz, fx.x, fx.z);
          if (d >= 4.5 && d <= 11.5) {
            chosenFixture = fx;
            break;
          }
        }
      }
      if (chosenFixture) {
        chosenFixture.popState = 'FLICKER';
        chosenFixture.popTimer = 0.65;
        this.horrorAudio.playSpatialLightPop(
          chosenFixture.x,
          WALL_HEIGHT - 0.5,
          chosenFixture.z,
        );
        this.lightPopTimer = 24 + Math.random() * 16;
      } else {
        this.lightPopTimer = 4.0;
      }
    }

    // 3. Directional Ceiling Water Drips (9-16s, anchored near WATER patches or ceiling).
    this.waterDripTimer -= dt;
    if (this.waterDripTimer <= 0) {
      let dripX = 0;
      let dripZ = 0;
      let foundDrip = false;
      for (let i = 0; i < this.hazards.length; i += 1) {
        const h = this.hazards[i];
        if (h.type !== 'WATER') continue;
        if (this.#distanceXZ(px, pz, h.x, h.z) <= 11.0) {
          dripX = h.x;
          dripZ = h.z;
          foundDrip = true;
          break;
        }
      }
      if (!foundDrip) {
        const cell = this.#pickPatrolCellInRing(
          px,
          pz,
          4.0,
          11.0,
          false,
          false,
        );
        if (cell) {
          dripX = cell.x;
          dripZ = cell.z;
          foundDrip = true;
        }
      }
      if (foundDrip) {
        this.horrorAudio.playSpatialWaterDrip(dripX, 2.6, dripZ);
      }
      this.waterDripTimer = 9 + Math.random() * 7;
    }

    // 4. Distorted Radio Static Bursts (proximity trigger + 22-38s atmospheric interval).
    if (
      this.lockerStaticCooldown <= 0 &&
      stalkerDist <= 14.0 &&
      (this.panicLevel >= 0.55 ||
        (this.lockerState === 'INSIDE' && stalkerDist <= 7.0))
    ) {
      this.horrorAudio.playSpatialRadioStatic(
        this.stalkerPos.x,
        1.5,
        this.stalkerPos.z,
        1.65,
      );
      this.lockerStaticCooldown = 18 + Math.random() * 10;
    }

    this.radioStaticTimer -= dt;
    if (this.radioStaticTimer <= 0) {
      if (
        this.overrideTerminal &&
        this.#distanceXZ(
          px,
          pz,
          this.overrideTerminal.x,
          this.overrideTerminal.z,
        ) <= 13.0
      ) {
        this.horrorAudio.playSpatialRadioStatic(
          this.overrideTerminal.mountX,
          1.45,
          this.overrideTerminal.mountZ,
          1.9,
        );
      } else {
        const cell = this.#pickPatrolCellInRing(px, pz, 6.0, 14.0, true, false);
        if (cell) {
          this.horrorAudio.playSpatialRadioStatic(
            cell.x,
            1.5,
            cell.z,
            1.5 + Math.random() * 1.4,
          );
        }
      }
      this.radioStaticTimer = 22 + Math.random() * 16;
    }
  }

  #updateCorridorFixtures(time, dt) {
    const redAlert = this.phase === 3;
    const pulse = redAlert
      ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 0.008))
      : 1.0;

    for (let i = 0; i < this.corridorFixtures.length; i += 1) {
      const fx = this.corridorFixtures[i];
      if (fx.popState === 'FLICKER') {
        fx.popTimer -= dt;
        const burst = Math.sin(time * 0.14 + fx.seed) > 0.1 ? 1.45 : 0.08;
        fx.light.setIntensity(fx.baseIntensity * burst);
        fx.tubeMesh.setGlow(burst);
        if (fx.popTimer <= 0) {
          fx.popState = 'OUT';
          fx.popTimer = 8.0 + Math.random() * 4.0;
          fx.light.setIntensity(0);
          fx.tubeMesh.setTint(0x1f2630).setGlow(0);
        }
        continue;
      }
      if (fx.popState === 'OUT') {
        fx.popTimer -= dt;
        fx.light.setIntensity(0);
        fx.tubeMesh.setTint(0x1f2630).setGlow(0);
        if (fx.popTimer <= 0) {
          fx.popState = 'ON';
          if (redAlert) {
            fx.tubeMesh.setTint(0xef4444).setGlow(1.0 * pulse);
          } else {
            fx.light.setColor(fx.baseColor).setIntensity(fx.baseIntensity);
            fx.tubeMesh.setTint(fx.baseColor).setGlow(0.85);
          }
        }
        continue;
      }
      if (redAlert) {
        fx.light
          .setColor(0xdc2626)
          .setIntensity(fx.baseIntensity * 1.15 * pulse);
        fx.tubeMesh.setTint(0xef4444).setGlow(1.0 * pulse);
        continue;
      }
      if (!fx.flicker) continue;
      const w =
        Math.sin(time * 0.023 + fx.seed) * Math.cos(time * 0.061 + fx.seed);
      const factor = w < -0.68 ? 0.22 : w < -0.45 ? 0.55 : 1.0;
      fx.light.setIntensity(fx.baseIntensity * factor);
      fx.tubeMesh.setGlow(0.85 * factor);
    }
  }

  #createVisorFilters() {
    this.vignetteFilter = this.cameras.main.filters.external.addVignette(
      0.5,
      0.5,
      0.58,
      0.38,
      0x020408,
    );
    this.blurFilter = this.cameras.main.filters.external.addBlur(
      0,
      1.5,
      1.5,
      0,
    );
    this.blurFilter.setActive(false);
  }

  #updateCameraOrientation() {
    const cam = this.world.camera;
    let punchPitch = 0;
    let punchYaw = 0;
    if (this.cameraPunchTimer > 0) {
      const progress = this.cameraPunchTimer / CAMERA_PUNCH_DURATION;
      punchPitch = -Math.sin(progress * Math.PI) * 0.055;
      punchYaw = Math.sin(progress * Math.PI * 2) * 0.026;
    }

    const effPitch = Phaser.Math.Clamp(
      this.pitch + punchPitch,
      -MAX_PITCH,
      MAX_PITCH,
    );
    const effYaw = this.yaw + punchYaw;
    const cosPitch = Math.cos(effPitch);
    const fwdX = -Math.sin(effYaw) * cosPitch;
    const fwdY = Math.sin(effPitch);
    const fwdZ = -Math.cos(effYaw) * cosPitch;

    this.forwardVec.x = fwdX;
    this.forwardVec.y = fwdY;
    this.forwardVec.z = fwdZ;

    cam.lookAt(cam.x + fwdX * 10, cam.y + fwdY * 10, cam.z + fwdZ * 10);
  }

  #enterLocker(locker) {
    if (!locker || this.lockerState !== 'NONE') return;
    const cam = this.world.camera;
    const sDist = this.#distanceXZ(
      cam.x,
      cam.z,
      this.stalkerPos.x,
      this.stalkerPos.z,
    );
    // Safeguard 2: catch any sighted entry within 14m across CHASE, STALK, INVESTIGATE, or close PATROL.
    this.lockerSawEntry =
      sDist <= 14.0 &&
      hasLineOfSight(this.stalkerPos.x, this.stalkerPos.z, cam.x, cam.z);

    this.activeLocker = locker;
    this.lockerState = 'ENTERING';
    this.lockerTransTimer = 0;
    this.lockerCloseSoundPlayed = false;
    this.lockerInspectWarnTimer = 0;
    this.lockerStartPos.x = cam.x;
    this.lockerStartPos.z = cam.z;
    this.lockerEndPos.x = locker.insideX;
    this.lockerEndPos.z = locker.insideZ;
    this.lockerStartYaw = this.yaw;
    this.lockerStartPitch = this.pitch;
    this.wasRepairingBreaker = false;
    this.wasOverriding = false;
    this.playerVel.x = 0;
    this.playerVel.z = 0;
    this.playerMovedThisFrame = false;

    if (!this.lockerSawEntry) {
      const invClean = this.#sanitizeTargetForLocker(
        this.investigateTarget.x,
        this.investigateTarget.z,
      );
      this.investigateTarget.x = invClean.x;
      this.investigateTarget.z = invClean.z;
      const lastClean = this.#sanitizeTargetForLocker(
        this.lastKnownPlayerPos.x,
        this.lastKnownPlayerPos.z,
      );
      this.lastKnownPlayerPos.x = lastClean.x;
      this.lastKnownPlayerPos.z = lastClean.z;
    }

    this.horrorAudio.playLockerOpen();
    if (this.lockerEventCooldown <= 0) {
      this.lockerEventCooldown = LOCKER_EVENT_COOLDOWN;
      this.#recordBioEvent('LOCKER', 'LOCKER');
    }
  }

  #exitLocker() {
    if (!this.activeLocker || this.lockerState !== 'INSIDE') return;
    const cam = this.world.camera;
    this.lockerState = 'EXITING';
    this.lockerTransTimer = 0;
    this.lockerCloseSoundPlayed = false;
    this.lockerInspectWarnTimer = 0;
    this.lockerSawEntry = false;
    this.lockerStartPos.x = cam.x;
    this.lockerStartPos.z = cam.z;
    resolveCircleGridCollision(
      this.activeLocker.frontX,
      this.activeLocker.frontZ,
      PLAYER_RADIUS,
      this.tempPos,
    );
    this.lockerEndPos.x = this.tempPos.x;
    this.lockerEndPos.z = this.tempPos.z;
    this.lockerStartYaw = this.yaw;
    this.lockerStartPitch = this.pitch;
    this.horrorAudio.playLockerOpen();
  }

  #updateLockerTransition(dt) {
    const locker = this.activeLocker;
    if (!locker) {
      this.lockerState = 'NONE';
      return;
    }

    const cam = this.world.camera;
    this.lockerTransTimer = Math.min(
      LOCKER_TRANSITION_SECONDS,
      this.lockerTransTimer + dt,
    );
    const u = this.lockerTransTimer / LOCKER_TRANSITION_SECONDS;
    const smooth = u * u * (3 - 2 * u);

    cam.x = Phaser.Math.Linear(
      this.lockerStartPos.x,
      this.lockerEndPos.x,
      smooth,
    );
    cam.z = Phaser.Math.Linear(
      this.lockerStartPos.z,
      this.lockerEndPos.z,
      smooth,
    );
    cam.y = EYE_HEIGHT;
    this.playerVel.x = 0;
    this.playerVel.z = 0;
    this.playerMovedThisFrame = false;

    if (this.lockerState === 'ENTERING') {
      const dYaw = Phaser.Math.Angle.Wrap(
        locker.facingYaw - this.lockerStartYaw,
      );
      this.yaw = Phaser.Math.Angle.Wrap(this.lockerStartYaw + dYaw * smooth);
      this.pitch = Phaser.Math.Linear(this.lockerStartPitch, 0, smooth);
    }

    // Swing door open in the first half, then swing shut cleanly in the second half.
    const doorT = u < 0.45 ? u / 0.45 : Math.max(0, 1 - (u - 0.55) / 0.45);
    const doorAngle = LOCKER_DOOR_OPEN_ANGLE * Math.min(1, doorT);
    locker.doorAngle = doorAngle;
    locker.doorPivot?.setRotation(0, doorAngle, 0);

    if (u >= 0.65 && !this.lockerCloseSoundPlayed) {
      this.lockerCloseSoundPlayed = true;
      this.horrorAudio.playLockerClose();
    }

    if (u >= 1) {
      locker.doorAngle = 0;
      locker.doorPivot?.setRotation(0, 0, 0);
      if (this.lockerState === 'ENTERING') {
        this.lockerState = 'INSIDE';
        this.yaw = locker.facingYaw;
        this.pitch = 0;
      } else {
        this.lockerState = 'NONE';
        this.activeLocker = null;
      }
    }

    this.#updateCameraOrientation();
  }

  #updatePlayerControl(dt) {
    if (
      this.lockerState === 'ENTERING' ||
      this.lockerState === 'EXITING' ||
      this.lockerState === 'RIPPED'
    ) {
      this.#updateLockerTransition(dt);
      return;
    }

    const turnInput =
      (this.keys.LEFT.isDown ? 1 : 0) - (this.keys.RIGHT.isDown ? 1 : 0);
    if (turnInput !== 0) {
      this.yaw += turnInput * KEY_TURN_SPEED * dt;
    }

    if (this.lockerState === 'INSIDE' && this.activeLocker) {
      const relYaw = Phaser.Math.Angle.Wrap(
        this.yaw - this.activeLocker.facingYaw,
      );
      this.yaw = Phaser.Math.Angle.Wrap(
        this.activeLocker.facingYaw +
          Phaser.Math.Clamp(relYaw, -LOCKER_YAW_CLAMP, LOCKER_YAW_CLAMP),
      );
      this.pitch = Phaser.Math.Clamp(
        this.pitch,
        -LOCKER_PITCH_CLAMP,
        LOCKER_PITCH_CLAMP,
      );
      this.#updateCameraOrientation();
      this.playerVel.x = 0;
      this.playerVel.z = 0;
      this.playerMovedThisFrame = false;
      this.world.camera.y = Phaser.Math.Linear(
        this.world.camera.y,
        EYE_HEIGHT,
        0.2,
      );
      return;
    }

    this.#updateCameraOrientation();

    const forwardInput =
      (this.keys.W.isDown || this.keys.UP.isDown ? 1 : 0) -
      (this.keys.S.isDown || this.keys.DOWN.isDown ? 1 : 0);
    const rightInput =
      (this.keys.D.isDown ? 1 : 0) - (this.keys.A.isDown ? 1 : 0);

    if (forwardInput === 0 && rightInput === 0) {
      this.playerVel.x = 0;
      this.playerVel.z = 0;
      this.playerMovedThisFrame = false;
      this.world.camera.y = Phaser.Math.Linear(
        this.world.camera.y,
        EYE_HEIGHT,
        0.2,
      );
      return;
    }

    const prevX = this.world.camera.x;
    const prevZ = this.world.camera.z;
    const norm = forwardInput !== 0 && rightInput !== 0 ? Math.SQRT1_2 : 1;
    const hazardSlow = this.activeHazardType === 'WATER' ? 0.85 : 1.0;
    const step = PLAYER_SPEED * hazardSlow * dt * norm;

    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);

    const dx = (fx * forwardInput + rx * rightInput) * step;
    const dz = (fz * forwardInput + rz * rightInput) * step;

    resolveCircleGridCollision(
      this.world.camera.x + dx,
      this.world.camera.z,
      PLAYER_RADIUS,
      this.tempPos,
    );
    const slideX = this.tempPos.x;

    resolveCircleGridCollision(
      slideX,
      this.world.camera.z + dz,
      PLAYER_RADIUS,
      this.tempPos,
    );
    this.#resolvePropColliders(
      this.tempPos.x,
      this.tempPos.z,
      this.lockerState !== 'NONE' ? this.activeLocker : null,
    );
    this.world.camera.x = this.tempPos.x;
    this.world.camera.z = this.tempPos.z;

    const movedDist = this.#distanceXZ(
      prevX,
      prevZ,
      this.world.camera.x,
      this.world.camera.z,
    );
    this.playerMovedThisFrame = movedDist > 0.1 * dt;

    if (dt > 0.0001) {
      this.playerVel.x = (this.world.camera.x - prevX) / dt;
      this.playerVel.z = (this.world.camera.z - prevZ) / dt;
    } else {
      this.playerVel.x = 0;
      this.playerVel.z = 0;
    }

    this.walkPhase += dt * 10.5;
    const silentHold =
      bioState.isHoldingBreath &&
      this.forcedGaspTimer <= 0 &&
      this.raggedBreathTimer <= 0;
    const bobAmp = silentHold ? 0.014 : 0.045;
    this.world.camera.y = EYE_HEIGHT + Math.sin(this.walkPhase) * bobAmp;
  }

  #resolvePropColliders(rxStart, rzStart, ignoreLocker = null) {
    this.tempPos.x = rxStart;
    this.tempPos.z = rzStart;
    if (this.propColliders.length === 0) return;

    let rx = rxStart;
    let rz = rzStart;
    let pushedByProp = false;

    for (let i = 0; i < this.propColliders.length; i += 1) {
      const p = this.propColliders[i];
      if (p.lockerRef && p.lockerRef === ignoreLocker) continue;
      const dx = rx - p.x;
      const dz = rz - p.z;
      const minDist = PLAYER_RADIUS + p.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        pushedByProp = true;
        if (distSq > 1e-8) {
          const d = Math.sqrt(distSq);
          const push = minDist - d;
          rx += (dx / d) * push;
          rz += (dz / d) * push;
        } else {
          rx = p.cellX;
          rz = p.cellZ;
        }
      }
    }

    if (pushedByProp) {
      resolveCircleGridCollision(rx, rz, PLAYER_RADIUS, this.tempPos);
    }
  }

  #updateFloorHazards(dt, dist) {
    if (this.hazardEventCooldown > 0) {
      this.hazardEventCooldown = Math.max(0, this.hazardEventCooldown - dt);
    }

    const cam = this.world.camera;
    const px = cam.x;
    const pz = cam.z;
    let hit = null;

    for (let i = 0; i < this.hazards.length; i += 1) {
      const h = this.hazards[i];
      if (this.#distanceXZ(px, pz, h.x, h.z) <= h.radius) {
        hit = h;
        break;
      }
    }

    this.activeHazardType = hit ? hit.type : '';

    if (!hit || !this.playerMovedThisFrame) {
      this.wasSteppingHazard = Boolean(hit);
      this.glassStepTimer = Math.max(0, this.glassStepTimer - dt);
      this.waterStepTimer = Math.max(0, this.waterStepTimer - dt);
      return;
    }

    const freshEntry = !this.wasSteppingHazard;
    this.wasSteppingHazard = true;

    if (hit.type === 'GLASS') {
      this.glassStepTimer -= dt;
      if (freshEntry || this.glassStepTimer <= 0) {
        this.glassStepTimer = 0.45;
        this.horrorAudio.playGlassCrunch();
        this.heardAlertTimer = Math.max(this.heardAlertTimer, 1.8);
        if (this.hazardEventCooldown <= 0) {
          this.hazardEventCooldown = 4.0;
          this.#setVisorAlert('ACOUSTIC HAZARD: BROKEN GLASS');
          this.#recordBioEvent('GLASS', 'GLASS');
        }
        if (this.graceTimer <= 0) {
          if (dist <= 11.0) {
            this.#alertStalkerToPosition(px, pz, true, 7.0);
          } else if (dist <= 15.0 && this.stalkerState !== 'CHASE') {
            this.stalkerState = 'INVESTIGATE';
            this.stalkerJunctionPauseTimer = 0;
            this.investigateTarget.x = px;
            this.investigateTarget.z = pz;
            this.stalkerInvestigateTimer = 6.0;
            this.#computePathTo(px, pz);
          }
        }
      }
    } else if (hit.type === 'WATER') {
      this.waterStepTimer -= dt;
      if (freshEntry || this.waterStepTimer <= 0) {
        this.waterStepTimer = 0.5;
        this.horrorAudio.playWaterStep();
        this.heardAlertTimer = Math.max(this.heardAlertTimer, 1.4);
        if (this.hazardEventCooldown <= 0) {
          this.hazardEventCooldown = 4.0;
          this.#recordBioEvent('WATER', 'WATER');
        }
        if (
          this.graceTimer <= 0 &&
          dist <= 11.0 &&
          this.stalkerState !== 'CHASE' &&
          !this.urgentInvestigate
        ) {
          this.stalkerState = 'INVESTIGATE';
          this.stalkerJunctionPauseTimer = 0;
          this.investigateTarget.x = px;
          this.investigateTarget.z = pz;
          this.stalkerInvestigateTimer = 5.0;
          this.#computePathTo(px, pz);
        }
      }
    }
  }

  #updateFlashlightAndFill(time, dt, stalkerDist = 20) {
    const cam = this.world.camera;
    const fwdX = this.forwardVec.x;
    const fwdY = this.forwardVec.y;
    const fwdZ = this.forwardVec.z;
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    if (this.playerFillLight) {
      this.playerFillLight.setPosition(cam.x, cam.y, cam.z);
      if (this.lockerState === 'INSIDE' || this.lockerState === 'ENTERING') {
        this.playerFillLight.setColor(0x3b4d63).setIntensity(0.26);
      } else {
        this.playerFillLight.setColor(0x6688aa).setIntensity(0.7);
      }
    }

    if (!this.flashlight) return;

    const flX = cam.x + fwdX * 0.15 + rightX * 0.08;
    const flY = cam.y + fwdY * 0.15 - 0.1;
    const flZ = cam.z + fwdZ * 0.15 + rightZ * 0.08;

    this.flashlight.setPosition(flX, flY, flZ);
    this.flashlight.lookAt(
      cam.x + fwdX * 10,
      cam.y + fwdY * 10,
      cam.z + fwdZ * 10,
    );

    if (this.lockerState === 'INSIDE' || this.lockerState === 'ENTERING') {
      this.flashlight.setIntensity(0);
      return;
    }

    this.flickerPhase += dt * 14;
    const baseFlicker =
      4.3 + Math.sin(this.flickerPhase) * 0.18 + Math.sin(time * 0.031) * 0.14;
    const closeRatio = Math.max(0, Math.min(1, 1 - stalkerDist / 10));
    const erraticWave =
      Math.sin(time * 0.053) * Math.cos(time * 0.089) +
      Math.sin(time * 0.137) * 0.35;
    const proximityDip =
      closeRatio > 0 && erraticWave < -0.72
        ? -(1.4 + closeRatio * 1.45) * closeRatio
        : -Math.max(0, Math.sin(time * 0.041)) * closeRatio * 0.65;
    const panicDrop =
      this.stalkerState === 'CHASE' && Math.sin(time * 0.07) > 0.88 ? -1.1 : 0;
    const panicTremor = -this.panicLevel * 0.45;
    this.flashlight.setIntensity(
      Math.max(1.15, baseFlicker + proximityDip + panicDrop + panicTremor),
    );
  }

  #setVisorAlert(message) {
    this.visorAlertTimer = VISOR_ALERT_DURATION;
    gameState.visorAlert = message;
  }

  #recordBpmSample(validLivePulse) {
    if (this.bpmSampleCount >= BPM_SAMPLE_CAP) return;
    const slot = this.bpmSamplePool[this.bpmSampleCount];
    slot.t = Math.round(this.elapsedSeconds);
    slot.bpm = validLivePulse ? Math.round(bioState.pulseBpm) : null;
    slot.panic = Number(this.panicLevel.toFixed(2));
    this.bpmSampleCount += 1;
    gameState.runStats.bpmSamples.push(slot);
    gameState.runStats.bpmSampleCount = this.bpmSampleCount;
  }

  #recordBioEvent(type, label) {
    if (this.bioEventCount >= BIO_EVENT_CAP) return;
    const slot = this.bioEventPool[this.bioEventCount];
    slot.t = Number(this.elapsedSeconds.toFixed(1));
    slot.type = type;
    slot.label = label;
    this.bioEventCount += 1;
    gameState.runStats.bioEvents.push(slot);
    gameState.runStats.bioEventCount = this.bioEventCount;
  }

  #updatePanicDirector(dt, dist, validLivePulse) {
    if (this.panicSpikeCooldown > 0) {
      this.panicSpikeCooldown = Math.max(0, this.panicSpikeCooldown - dt);
    }
    if (this.vocalAlertCooldown > 0) {
      this.vocalAlertCooldown = Math.max(0, this.vocalAlertCooldown - dt);
    }

    const proxContrib =
      Math.max(0, (1 - dist / 12) * 0.28) +
      (this.stalkerState === 'CHASE' ? 0.22 : 0);

    let rawPanic = 0;
    if (bioState.mode === 'live') {
      let hrPanic = 0;
      if (
        validLivePulse &&
        typeof bioState.restingBpm === 'number' &&
        bioState.restingBpm > 0
      ) {
        const bpmDelta = bioState.pulseBpm - bioState.restingBpm;
        hrPanic = Phaser.Math.Clamp((bpmDelta - 8) / 12, 0, 1);
      }

      let exprPanic = 0;
      if (bioState.expressionStable) {
        exprPanic = Math.max(
          0,
          (bioState.fearScore - 20) / 50,
          (bioState.surpriseScore - 25) / 50,
        );
      }

      rawPanic = Math.min(
        1,
        hrPanic * 0.72 + Math.min(1, exprPanic) * 0.45 + proxContrib,
      );
    } else {
      rawPanic = bioState.mockPanicSpike
        ? Math.max(0.92, proxContrib)
        : Math.min(0.65, proxContrib);
    }

    this.panicLevel = Phaser.Math.Linear(
      this.panicLevel,
      rawPanic,
      Math.min(1, dt * 2.5),
    );

    const targetFogFar = BASE_FOG_FAR - this.panicLevel * PANIC_FOG_SHRINK;
    if (this.world && Math.abs(targetFogFar - this.lastFogFar) >= 0.08) {
      this.lastFogFar = targetFogFar;
      this.world.setFog(0x05070c, 3.2, targetFogFar);
    }

    const cam = this.world.camera;
    const px = cam.x;
    const pz = cam.z;

    const liveFearHit =
      bioState.mode === 'live' &&
      bioState.expressionStable &&
      bioState.fearScore >= 38;
    const liveSurpriseHit =
      bioState.mode === 'live' &&
      bioState.expressionStable &&
      bioState.surpriseScore >= 45;
    const mockSpikeEdge =
      bioState.mode !== 'live' &&
      bioState.mockPanicSpike &&
      !this.prevMockPanicSpike;
    this.prevMockPanicSpike = Boolean(bioState.mockPanicSpike);

    if (liveFearHit || liveSurpriseHit) {
      this.exprSpikeDwellSec += dt;
    } else {
      this.exprSpikeDwellSec = 0;
    }

    if (
      (this.exprSpikeDwellSec >= 0.2 || mockSpikeEdge) &&
      this.panicSpikeCooldown <= 0
    ) {
      this.panicSpikeCooldown = 8.0;
      this.exprSpikeDwellSec = 0;
      this.panicSpikes += 1;

      const eventType = liveFearHit
        ? 'FEAR'
        : liveSurpriseHit
          ? 'SURPRISE'
          : 'PANIC_SPIKE';
      const eventLabel = liveFearHit
        ? 'FEAR'
        : liveSurpriseHit
          ? 'SURPRISE'
          : 'PANIC';
      const visorNotice = liveFearHit
        ? 'BIOMETRIC ANOMALY: FEAR SPIKE'
        : liveSurpriseHit
          ? 'STARTLE DETECTED'
          : 'BIOMETRIC ANOMALY: PANIC SPIKE';

      this.#recordBioEvent(eventType, eventLabel);
      this.#setVisorAlert(visorNotice);
      this.horrorAudio.playBoneCrack(Math.max(0.28, 1 - dist / 16));

      if (this.graceTimer <= 0) {
        this.timeSinceCloseEncounter = 0;
        if (dist <= 16.0 && this.stalkerState !== 'CHASE') {
          this.heardAlertTimer = Math.max(this.heardAlertTimer, 2.0);
          this.investigateTarget.x = px;
          this.investigateTarget.z = pz;
          this.stalkerInvestigateTimer = 5.5;
          this.stalkerJunctionPauseTimer = 0;
          this.stalkerState = 'INVESTIGATE';
          this.#computePathTo(px, pz);
        }
      }
    }

    if (bioState.isTalking && this.vocalAlertCooldown <= 0) {
      this.vocalAlertCooldown = 5.0;
      this.vocalAlerts += 1;
      this.#recordBioEvent('VOCAL', 'VOCAL');
      this.#setVisorAlert('VOCAL SIGNATURE DETECTED');
      this.stalkerSawAlcoveEntry = true;
      this.#alertStalkerToPosition(px, pz, true, 7.0);
    }
  }

  #updateAntiSpam(dt, time) {
    if (bioState.mode !== 'mock') {
      this.raggedBreathTimer = 0;
      this.raggedBreathCooldown = 0;
      this.prevRawHoldState = Boolean(bioState.isHoldingBreath);
      return;
    }

    if (this.raggedBreathTimer > 0) {
      this.raggedBreathTimer = Math.max(0, this.raggedBreathTimer - dt);
    }
    if (this.raggedBreathCooldown > 0) {
      this.raggedBreathCooldown = Math.max(0, this.raggedBreathCooldown - dt);
    }

    const currHold = Boolean(bioState.isHoldingBreath);
    if (currHold === this.prevRawHoldState) return;
    this.prevRawHoldState = currHold;

    this.breathToggleTimes[this.breathToggleHead] = time;
    this.breathToggleHead =
      (this.breathToggleHead + 1) % this.breathToggleTimes.length;
    if (this.breathToggleCount < this.breathToggleTimes.length) {
      this.breathToggleCount += 1;
    }

    let recentToggles = 0;
    for (let i = 0; i < this.breathToggleCount; i += 1) {
      if (time - this.breathToggleTimes[i] <= BREATH_SPAM_WINDOW_MS) {
        recentToggles += 1;
      }
    }

    if (
      recentToggles > BREATH_SPAM_THRESHOLD &&
      this.raggedBreathCooldown <= 0
    ) {
      this.raggedBreathTimer = 1.4;
      this.raggedBreathCooldown = 1.8;
      this.heardAlertTimer = 2.2;
      this.horrorAudio.playGasp();
    }
  }

  #updateOxygenAndFilters(dt) {
    if (this.forcedGaspTimer > 0) {
      this.forcedGaspTimer = Math.max(0, this.forcedGaspTimer - dt);
    }
    if (this.forcedGaspCooldown > 0) {
      this.forcedGaspCooldown = Math.max(0, this.forcedGaspCooldown - dt);
    }

    const holding =
      bioState.isHoldingBreath &&
      this.forcedGaspTimer <= 0 &&
      this.raggedBreathTimer <= 0;
    if (holding) {
      this.breathHoldDurationSec += dt;
      if (this.breathHoldDurationSec > this.longestHoldSec) {
        this.longestHoldSec = this.breathHoldDurationSec;
      }
      this.oxygen = Math.max(0, this.oxygen - OXYGEN_DRAIN_PER_SEC * dt);
      if (this.oxygen <= 0 && this.forcedGaspCooldown <= 0) {
        this.forcedGaspTimer = FORCED_GASP_DURATION;
        this.forcedGaspCooldown = 2.0;
        this.heardAlertTimer = 2.2;
        this.cameraPunchTimer = CAMERA_PUNCH_DURATION;
        this.exhaleGaspCooldown = 0.8;
        this.breathHoldDurationSec = 0;
        this.horrorAudio.playGasp();
      }
    } else {
      this.oxygen = Math.min(100, this.oxygen + OXYGEN_RECOVER_PER_SEC * dt);
    }

    if (this.wasHoldingBreath && !bioState.isHoldingBreath) {
      const longHoldRelease =
        this.breathHoldDurationSec >= EXHALE_GASP_HOLD_THRESHOLD;
      if (
        (longHoldRelease || bioState.breathMotion > 0.8) &&
        this.exhaleGaspCooldown <= 0
      ) {
        this.heardAlertTimer = 2.0;
        this.cameraPunchTimer = CAMERA_PUNCH_DURATION;
        this.exhaleGaspTimer = 0.6;
        this.exhaleGaspCooldown = 0.8;
        this.horrorAudio.playGasp();
      }
      this.breathHoldDurationSec = 0;
    } else if (!holding && !bioState.isHoldingBreath) {
      this.breathHoldDurationSec = 0;
    }
    this.wasHoldingBreath = bioState.isHoldingBreath;

    if (this.vignetteFilter && this.blurFilter) {
      if (this.oxygen < 30) {
        const deficit = (30 - this.oxygen) / 30;
        this.vignetteFilter.strength = 0.38 + deficit * 0.72;
        this.vignetteFilter.radius = 0.58 - deficit * 0.24;
        this.blurFilter.setActive(true);
        this.blurFilter.strength = 0.15 + deficit * 1.65;
      } else {
        this.vignetteFilter.strength = 0.38;
        this.vignetteFilter.radius = 0.58;
        this.blurFilter.setActive(false);
      }
    }
  }

  #updateBlinkMechanic(dt) {
    if (this.blinkDarkTimer > 0) {
      this.blinkDarkTimer = Math.max(0, this.blinkDarkTimer - dt);
      if (this.blinkDarkTimer <= 0 && this.blinkOverlay) {
        this.blinkOverlay.setVisible(false);
      }
    }

    let blinkTriggered = false;
    if (bioState.blinkCount !== this.lastBlinkCount) {
      blinkTriggered = bioState.blinkCount > 0;
      this.lastBlinkCount = bioState.blinkCount;
    } else {
      const blinkRising = bioState.isBlinking && !this.wasBlinking;
      blinkTriggered = blinkRising;
    }
    this.wasBlinking = bioState.isBlinking;

    if (!blinkTriggered) return;

    this.totalBlinks += 1;
    this.#recordBioEvent('BLINK', 'BLINK');
    this.blinkDarkTimer = BLINK_BLACKOUT_DURATION;
    if (this.blinkOverlay) {
      this.blinkOverlay.setVisible(true);
    }
    this.horrorAudio.playBlinkSting();

    if (this.graceTimer > 0 || this.lockerState !== 'NONE') return;

    this.stalkerBlinkEvent = true;

    const cam = this.world.camera;
    const dist = this.#distanceXZ(
      cam.x,
      cam.z,
      this.stalkerPos.x,
      this.stalkerPos.z,
    );
    if (dist <= 16 && dist > 1.55) {
      findPath(
        worldToCol(this.stalkerPos.x),
        worldToRow(this.stalkerPos.z),
        worldToCol(cam.x),
        worldToRow(cam.z),
        this.activePath,
      );
      if (this.activePath.length > 0) {
        const nextCell = this.activePath.cells[0];
        const dx = nextCell.x - this.stalkerPos.x;
        const dz = nextCell.z - this.stalkerPos.z;
        const len = Math.sqrt(dx * dx + dz * dz);
        if (len > 1e-4) {
          const move = Math.min(2.0, dist - 1.4, len);
          this.stalkerPos.x += (dx / len) * move;
          this.stalkerPos.z += (dz / len) * move;
          resolveCircleGridCollision(
            this.stalkerPos.x,
            this.stalkerPos.z,
            0.38,
            this.tempPos,
          );
          this.stalkerPos.x = this.tempPos.x;
          this.stalkerPos.z = this.tempPos.z;
        }
        this.pathCursor = 0;
        if (this.urgentInvestigate && this.stalkerState === 'INVESTIGATE') {
          this.#computePathTo(
            this.investigateTarget.x,
            this.investigateTarget.z,
          );
        }
      }
    }
  }

  #updateObjectiveAndCompass(dt) {
    const cam = this.world.camera;

    for (let i = 0; i < this.breakers.length; i += 1) {
      const b = this.breakers[i];
      if (b.flashTimer > 0) {
        b.flashTimer = Math.max(0, b.flashTimer - dt);
        const surge = b.flashTimer / 0.35;
        b.light.setIntensity(1.8 + surge * 2.4);
      }
    }

    const eJustPressed = Phaser.Input.Keyboard.JustDown(this.keys.E);

    // Safeguard 3: lock out duplicate KeyE inputs during locker door/camera glide transitions.
    if (
      this.lockerState === 'ENTERING' ||
      this.lockerState === 'EXITING' ||
      this.lockerState === 'RIPPED'
    ) {
      this.activeBreakerIndex = -1;
      this.wasRepairingBreaker = false;
      this.wasOverriding = false;
      gameState.interactPrompt = '';
      gameState.interactProgress = 0;
      this.#updateCompassTelemetry();
      return;
    }

    if (this.lockerState === 'INSIDE') {
      this.activeBreakerIndex = -1;
      this.wasRepairingBreaker = false;
      this.wasOverriding = false;
      gameState.interactPrompt = '[E] EXIT LOCKER';
      gameState.interactProgress = 0;
      if (eJustPressed) {
        this.#exitLocker();
      }
      this.#updateCompassTelemetry();
      return;
    }

    let nearBreakerIdx = -1;
    let bestBreakerDist = BREAKER_INTERACT_RANGE;
    if (this.phase === 1) {
      for (let i = 0; i < this.breakers.length; i += 1) {
        const b = this.breakers[i];
        if (b.activated) continue;
        const d = this.#distanceXZ(cam.x, cam.z, b.x, b.z);
        if (d <= bestBreakerDist) {
          bestBreakerDist = d;
          nearBreakerIdx = i;
        }
      }
    }

    let nearOverrideDist = Infinity;
    if (this.phase === 2 && this.overrideTerminal) {
      const d = this.#distanceXZ(
        cam.x,
        cam.z,
        this.overrideTerminal.x,
        this.overrideTerminal.z,
      );
      if (d <= OVERRIDE_INTERACT_RANGE) {
        nearOverrideDist = d;
      }
    }

    let nearLocker = null;
    let bestLockerDist = LOCKER_INTERACT_RANGE;
    for (let i = 0; i < this.lockers.length; i += 1) {
      const locker = this.lockers[i];
      const d = this.#distanceXZ(cam.x, cam.z, locker.frontX, locker.frontZ);
      if (d <= bestLockerDist) {
        bestLockerDist = d;
        nearLocker = locker;
      }
    }

    if (
      nearLocker &&
      bestLockerDist < bestBreakerDist &&
      bestLockerDist < nearOverrideDist
    ) {
      this.activeBreakerIndex = -1;
      this.wasRepairingBreaker = false;
      this.wasOverriding = false;
      gameState.interactPrompt = '[E] HIDE IN LOCKER';
      gameState.interactProgress = 0;
      if (eJustPressed) {
        this.#enterLocker(nearLocker);
      }
      this.#updateCompassTelemetry();
      return;
    }

    if (nearBreakerIdx !== -1) {
      const b = this.breakers[nearBreakerIdx];
      if (this.activeBreakerIndex !== nearBreakerIdx) {
        this.activeBreakerIndex = nearBreakerIdx;
        this.breakerPingTimer = 0;
        this.wasRepairingBreaker = false;
      }
      gameState.interactPrompt = 'Hold E to Restore Power';
      if (this.keys.E.isDown) {
        if (!this.wasRepairingBreaker) {
          this.wasRepairingBreaker = true;
          this.breakerPingTimer = 0;
          this.horrorAudio.playElectricSparks(0.7);
          this.#alertStalkerToBreaker(b, false);
        } else {
          this.breakerPingTimer += dt;
          if (this.breakerPingTimer >= 0.8) {
            this.breakerPingTimer = 0;
            this.horrorAudio.playElectricSparks(0.7);
            this.#alertStalkerToBreaker(b, false);
          }
        }
        b.progress = Math.min(BREAKER_HOLD_SECONDS, b.progress + dt);
        gameState.interactProgress = Math.min(
          1,
          b.progress / BREAKER_HOLD_SECONDS,
        );
        if (b.progress >= BREAKER_HOLD_SECONDS) {
          this.#activateBreaker(nearBreakerIdx);
        }
      } else {
        this.wasRepairingBreaker = false;
        this.breakerPingTimer = 0;
        gameState.interactProgress = Math.min(
          1,
          b.progress / BREAKER_HOLD_SECONDS,
        );
      }
    } else if (
      nearOverrideDist <= OVERRIDE_INTERACT_RANGE &&
      this.overrideTerminal
    ) {
      this.activeBreakerIndex = -1;
      this.wasRepairingBreaker = false;
      gameState.interactPrompt = 'Hold E to Override Security';
      if (this.keys.E.isDown) {
        if (!this.wasOverriding) {
          this.wasOverriding = true;
          this.overridePingTimer = 0;
          this.horrorAudio.playElectricSparks(0.75);
          this.breakerSparks?.explode?.(
            8,
            this.overrideTerminal.mountX,
            1.35,
            this.overrideTerminal.mountZ,
          );
          this.#alertStalkerToPosition(
            this.overrideTerminal.x,
            this.overrideTerminal.z,
            false,
            6.5,
          );
        } else {
          this.overridePingTimer += dt;
          if (this.overridePingTimer >= 0.9) {
            this.overridePingTimer = 0;
            this.horrorAudio.playElectricSparks(0.75);
            this.breakerSparks?.explode?.(
              8,
              this.overrideTerminal.mountX,
              1.35,
              this.overrideTerminal.mountZ,
            );
            this.#alertStalkerToPosition(
              this.overrideTerminal.x,
              this.overrideTerminal.z,
              false,
              6.5,
            );
          }
        }
        this.overrideProgress = Math.min(
          OVERRIDE_HOLD_SECONDS,
          this.overrideProgress + dt,
        );
        const pct = Math.min(1, this.overrideProgress / OVERRIDE_HOLD_SECONDS);
        gameState.overrideProgress = pct;
        gameState.interactProgress = pct;
        if (this.overrideProgress >= OVERRIDE_HOLD_SECONDS) {
          this.#completeSecurityOverride();
        }
      } else {
        this.wasOverriding = false;
        this.overridePingTimer = 0;
        const pct = Math.min(1, this.overrideProgress / OVERRIDE_HOLD_SECONDS);
        gameState.overrideProgress = pct;
        gameState.interactProgress = pct;
      }
    } else {
      this.activeBreakerIndex = -1;
      this.breakerPingTimer = 0;
      this.wasRepairingBreaker = false;
      this.wasOverriding = false;
      this.overridePingTimer = 0;
      gameState.interactPrompt = '';
      gameState.interactProgress = 0;
    }

    if (this.phase === 3 && this.exitDoor && this.exitDoor.unlocked) {
      const exitDist = this.#distanceXZ(
        cam.x,
        cam.z,
        this.exitDoor.x,
        this.exitDoor.z,
      );
      if (exitDist <= EXIT_REACH_RANGE) {
        this.#triggerEscaped();
        return;
      }
      if (
        nearBreakerIdx === -1 &&
        nearOverrideDist > OVERRIDE_INTERACT_RANGE &&
        !nearLocker &&
        exitDist <= 3.5
      ) {
        gameState.interactPrompt = 'Exit Airlock Unlocked';
      }
    }

    this.#updateCompassTelemetry();
  }

  #activateBreaker(index) {
    const b = this.breakers[index];
    if (!b || b.activated) return;

    b.activated = true;
    b.progress = BREAKER_HOLD_SECONDS;
    b.flashTimer = 0.35;
    b.indicator.setTint(0x22c55e);
    b.light.setColor(0x22c55e).setIntensity(4.2);
    this.breakerSparks?.explode?.(16, b.mountX, 1.48, b.mountZ);

    this.breakersDone += 1;
    this.activeBreakerIndex = -1;
    this.wasRepairingBreaker = false;
    gameState.breakersDone = this.breakersDone;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;

    this.horrorAudio.playBreakerClank();
    this.horrorAudio.playElectricSparks(1.0);
    this.#recordBioEvent('BREAKER', b.label);

    if (this.breakersDone >= this.breakers.length) {
      this.phase = 2;
      gameState.phase = 2;
      this.overrideProgress = 0;
      gameState.overrideProgress = 0;
      if (this.overrideTerminal) {
        this.overrideTerminal.screenMesh.setTint(0xf59e0b).setGlow(0.95);
        this.overrideTerminal.light.setColor(0xf59e0b).setIntensity(2.2);
        this.#alertStalkerToPosition(
          this.overrideTerminal.x,
          this.overrideTerminal.z,
          true,
          8.0,
        );
      }
      this.powerNoticeTimer = POWER_NOTICE_DURATION;
      gameState.powerNotice = 'GRID RESTORED: OVERRIDE TERMINAL ONLINE';
      this.horrorAudio.playPowerSurgeHum();
      this.breakerPingTimer = 0;
      return;
    }

    // Loud breaker clank draws Stalker urgently to investigate that wing.
    this.breakerPingTimer = 0;
    this.#alertStalkerToBreaker(b, true);
  }

  #completeSecurityOverride() {
    if (this.phase >= 3 || !this.exitDoor) return;

    this.phase = 3;
    gameState.phase = 3;
    this.overrideProgress = OVERRIDE_HOLD_SECONDS;
    gameState.overrideProgress = 1;
    this.wasOverriding = false;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;

    if (this.overrideTerminal) {
      this.overrideTerminal.activated = true;
      this.overrideTerminal.screenMesh.setTint(0x22c55e).setGlow(1.0);
      this.overrideTerminal.light.setColor(0x22c55e).setIntensity(2.4);
      this.breakerSparks?.explode?.(
        18,
        this.overrideTerminal.mountX,
        1.35,
        this.overrideTerminal.mountZ,
      );
    }

    this.exitDoor.unlocked = true;
    this.exitDoor.statusBar.setTint(0x22c55e);
    this.exitDoor.light.setColor(0x22c55e).setRadius(8.5).setIntensity(2.8);
    gameState.exitUnlocked = true;

    this.powerNoticeTimer = POWER_NOTICE_DURATION;
    gameState.powerNotice = 'OVERRIDE COMPLETE: RED ALERT - EVACUATE';
    this.#recordBioEvent('OVERRIDE', 'OVERRIDE');
    this.horrorAudio.playAirlockUnlock();
    this.horrorAudio.startEvacuationSiren();
    this.#triggerExitIntercept(this.overrideTerminal || this.breakers[0]);
  }

  #triggerExitIntercept(breaker) {
    if (!this.exitDoor || !breaker) {
      this.#alertStalkerToBreaker(breaker, true);
      return;
    }

    const exitX = this.exitDoor.x;
    const exitZ = this.exitDoor.z;
    const distToExit = this.#distanceXZ(breaker.x, breaker.z, exitX, exitZ);
    let targetX = breaker.x;
    let targetZ = breaker.z;

    if (distToExit > 10.0 && this.patrolCells.length > 0) {
      const midX = (breaker.x + exitX) * 0.5;
      const midZ = (breaker.z + exitZ) * 0.5;
      let bestScore = Infinity;
      for (let i = 0; i < this.patrolCells.length; i += 1) {
        const cell = this.patrolCells[i];
        const dExit = this.#distanceXZ(cell.x, cell.z, exitX, exitZ);
        if (dExit < 4.0 || dExit > 14.0) continue;
        const dMid = this.#distanceXZ(cell.x, cell.z, midX, midZ);
        if (dMid < bestScore) {
          bestScore = dMid;
          targetX = cell.x;
          targetZ = cell.z;
        }
      }
    }

    this.#alertStalkerToPosition(targetX, targetZ, true, 9.0);
  }

  #alertStalkerToBreaker(breaker, isActivation) {
    if (!breaker) {
      return;
    }
    this.#alertStalkerToPosition(
      breaker.x,
      breaker.z,
      isActivation,
      isActivation ? 7.5 : 6.0,
    );
  }

  #alertStalkerToPosition(targetX, targetZ, isActivation, investigateSec) {
    if (this.graceTimer > 0) {
      this.graceTimer = 0;
    }

    this.heardAlertTimer = Math.max(
      this.heardAlertTimer,
      isActivation ? 2.6 : 1.6,
    );
    if (this.stalkerState === 'CHASE') {
      return;
    }

    const clean = this.#sanitizeTargetForLocker(targetX, targetZ);
    const tx = clean.x;
    const tz = clean.z;

    const sameUrgentTarget =
      !isActivation &&
      this.urgentInvestigate &&
      this.stalkerState === 'INVESTIGATE' &&
      Math.abs(this.investigateTarget.x - tx) < 0.05 &&
      Math.abs(this.investigateTarget.z - tz) < 0.05 &&
      this.pathCursor < this.activePath.length;

    this.urgentInvestigate = true;
    this.investigateTarget.x = tx;
    this.investigateTarget.z = tz;
    this.stalkerInvestigateTimer = investigateSec;
    this.stalkerJunctionPauseTimer = 0;
    this.stalkerState = 'INVESTIGATE';

    if (!sameUrgentTarget) {
      this.#computePathTo(tx, tz);
    }
  }

  #updateCompassTelemetry() {
    if (!this.world) return;
    const cam = this.world.camera;
    let targetX = this.exitDoor ? this.exitDoor.x : 0;
    let targetZ = this.exitDoor ? this.exitDoor.z : 0;
    let label = 'EXIT AIRLOCK';

    if (this.phase === 2 && this.overrideTerminal) {
      targetX = this.overrideTerminal.x;
      targetZ = this.overrideTerminal.z;
      label = 'OVERRIDE TERMINAL';
    } else if (this.phase === 1 && !this.exitDoor?.unlocked) {
      let minDist = Infinity;
      for (let i = 0; i < this.breakers.length; i += 1) {
        const b = this.breakers[i];
        if (b.activated) continue;
        const d = this.#distanceXZ(cam.x, cam.z, b.x, b.z);
        if (d < minDist) {
          minDist = d;
          targetX = b.x;
          targetZ = b.z;
          label = b.label;
        }
      }
    }

    const dx = targetX - cam.x;
    const dz = targetZ - cam.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const targetYaw = Math.atan2(-dx, -dz);
    const relAngleRad = Phaser.Math.Angle.Wrap(this.yaw - targetYaw);

    gameState.compassAngleDeg = Math.round(Phaser.Math.RadToDeg(relAngleRad));
    gameState.compassLabel = label;
    gameState.compassDist = Math.round(dist);
  }

  #sanitizeTargetForLocker(tx, tz) {
    let rx = tx;
    let rz = tz;
    const locker = this.lockerState !== 'NONE' ? this.activeLocker : null;
    if (
      locker &&
      ((worldToCol(tx) === locker.col && worldToRow(tz) === locker.row) ||
        this.#distanceXZ(tx, tz, locker.x, locker.z) < 0.95)
    ) {
      rx = locker.frontX;
      rz = locker.frontZ;
    }
    this.sanitizedTarget.x = rx;
    this.sanitizedTarget.z = rz;
    return this.sanitizedTarget;
  }

  #recoverFromStuck(px, pz) {
    this.urgentInvestigate = false;
    this.lockerInspectWarnTimer = 0;
    this.stalkerStuckTimer = 0;
    this.chaseHadLOS = false;
    this.stalkerJunctionPauseTimer = 0;
    this.stalkerStuckAnchor.x = this.stalkerPos.x;
    this.stalkerStuckAnchor.z = this.stalkerPos.z;
    this.stalkerState = 'PATROL';
    this.timeSinceCloseEncounter = 0;
    this.searchPointCount = 0;
    this.#pickNextRoamGoal(px, pz, false, true);
  }

  #applyGlobalStuckRecovery(dt, px, pz, attemptingMove) {
    if (!attemptingMove) {
      this.stalkerStuckTimer = 0;
      this.stalkerStuckAnchor.x = this.stalkerPos.x;
      this.stalkerStuckAnchor.z = this.stalkerPos.z;
      return;
    }

    const disp = this.#distanceXZ(
      this.stalkerPos.x,
      this.stalkerPos.z,
      this.stalkerStuckAnchor.x,
      this.stalkerStuckAnchor.z,
    );
    if (disp >= 0.15) {
      this.stalkerStuckAnchor.x = this.stalkerPos.x;
      this.stalkerStuckAnchor.z = this.stalkerPos.z;
      this.stalkerStuckTimer = 0;
      return;
    }

    this.stalkerStuckTimer += dt;
    if (this.stalkerStuckTimer >= 1.5) {
      this.#recoverFromStuck(px, pz);
    }
  }

  #updateStalkerAI(dt) {
    const cam = this.world.camera;
    const px = cam.x;
    const pz = cam.z;
    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    const dist = this.#distanceXZ(px, pz, sx, sz);

    const moved = this.#stepStalkerBehavior(dt, px, pz, sx, sz, dist);
    const intentionalPause =
      this.stalkerJunctionPauseTimer > 0 ||
      this.stalkerState === 'STALK' ||
      this.lockerInspectWarnTimer > 0 ||
      (this.stalkerState === 'SEARCH' &&
        this.searchPointIndex >= this.searchPointCount);

    this.#applyGlobalStuckRecovery(dt, px, pz, moved || !intentionalPause);
    return moved;
  }

  #stepStalkerBehavior(dt, px, pz, sx, sz, dist) {
    const blinkedThisStep = this.stalkerBlinkEvent;
    this.stalkerBlinkEvent = false;

    if (this.stalkerStalkCooldown > 0) {
      this.stalkerStalkCooldown = Math.max(0, this.stalkerStalkCooldown - dt);
    }
    if (this.stalkerJunctionPauseCooldown > 0) {
      this.stalkerJunctionPauseCooldown = Math.max(
        0,
        this.stalkerJunctionPauseCooldown - dt,
      );
    }
    if (this.stalkerJunctionPauseTimer > 0) {
      this.stalkerJunctionPauseTimer = Math.max(
        0,
        this.stalkerJunctionPauseTimer - dt,
      );
    }
    if (this.hearingRepathTimer > 0) {
      this.hearingRepathTimer = Math.max(0, this.hearingRepathTimer - dt);
    }

    const speedMult =
      (1 + this.breakersDone * 0.04) * (1 + this.panicLevel * 0.06);
    const baseChase = Math.min(
      PLAYER_SPEED * 0.85,
      STALKER_CHASE_SPEED * (1 + this.breakersDone * 0.04),
    );
    const chaseSpeed = Math.min(
      PLAYER_SPEED * 0.9,
      baseChase * (1 + this.panicLevel * 0.06),
    );
    const panicHearingMult = 1 + this.panicLevel * 0.18;

    const silentBreath =
      bioState.isHoldingBreath &&
      this.forcedGaspTimer <= 0 &&
      this.raggedBreathTimer <= 0;
    const hiding = isAlcoveWorldPosition(px, pz);
    const enteredAlcove = hiding && !this.wasHiding;
    this.wasHiding = hiding;

    if (!hiding) {
      this.stalkerSawAlcoveEntry = false;
    } else if (
      enteredAlcove &&
      this.stalkerState === 'CHASE' &&
      dist <= 12.0 &&
      hasLineOfSight(sx, sz, px, pz)
    ) {
      this.stalkerSawAlcoveEntry = true;
    }

    if (this.graceTimer > 0) {
      this.stalkerState = 'PATROL';
      return this.#updateRoamPatrol(dt, px, pz, dist, speedMult);
    }

    if (this.lockerState === 'INSIDE') {
      // Suppress 16s forward-tether Director while player waits inside a locker.
      this.timeSinceCloseEncounter = 0;
    } else if (dist < 9.0) {
      this.timeSinceCloseEncounter = 0;
    } else {
      this.timeSinceCloseEncounter += dt;
    }

    const loudGasp =
      this.forcedGaspTimer > 0 ||
      this.raggedBreathTimer > 0 ||
      this.exhaleGaspTimer > 0 ||
      bioState.breathMotion > 0.8;
    const loudTalk = bioState.isTalking;
    const flinch = bioState.excessiveMotion;

    const movingNow =
      this.keys.W.isDown ||
      this.keys.A.isDown ||
      this.keys.S.isDown ||
      this.keys.D.isDown ||
      this.keys.UP.isDown ||
      this.keys.DOWN.isDown;

    const inLockerNow =
      this.lockerState !== 'NONE' && Boolean(this.activeLocker);
    if (inLockerNow && this.graceTimer <= 0) {
      const locker = this.activeLocker;
      if (this.lockerSawEntry) {
        this.stalkerState = 'CHASE';
        this.urgentInvestigate = true;
        this.stalkerJunctionPauseTimer = 0;
        const dFront = this.#distanceXZ(sx, sz, locker.frontX, locker.frontZ);
        if (dFront <= 1.25 || dist <= 1.65) {
          this.#triggerJumpscare(locker);
          return false;
        }
        if (this.repathTimer <= 0 || this.activePath.length === 0) {
          this.repathTimer = 0.28;
          this.#computePathTo(locker.frontX, locker.frontZ);
        }
        return this.#followActivePath(
          locker.frontX,
          locker.frontZ,
          chaseSpeed,
          dt,
          dist,
        );
      }

      const lockerNoisy =
        bioState.isTalking ||
        this.forcedGaspTimer > 0 ||
        bioState.excessiveMotion ||
        this.raggedBreathTimer > 0;
      const closeLockerRange = 5.5;
      if (
        (bioState.isTalking || this.forcedGaspTimer > 0) &&
        dist <= closeLockerRange
      ) {
        this.#triggerJumpscare(locker);
        return false;
      }

      if (lockerNoisy && dist <= 15.0 * panicHearingMult) {
        const alreadyHeadingToLocker =
          this.stalkerState === 'INVESTIGATE' &&
          this.#distanceXZ(
            this.investigateTarget.x,
            this.investigateTarget.z,
            locker.frontX,
            locker.frontZ,
          ) < 0.8;
        if (!alreadyHeadingToLocker) {
          this.heardAlertTimer = 1.6;
          this.stalkerState = 'INVESTIGATE';
          this.investigateTarget.x = locker.frontX;
          this.investigateTarget.z = locker.frontZ;
          this.stalkerInvestigateTimer = 5.0;
          if (this.repathTimer <= 0 || this.activePath.length === 0) {
            this.repathTimer = 0.35;
            this.#computePathTo(locker.frontX, locker.frontZ);
          }
        }
      }

      const lockerBreathSafe =
        silentBreath && !bioState.isTalking && this.oxygen > 0;
      if (!lockerBreathSafe && dist <= closeLockerRange) {
        this.lockerInspectWarnTimer += dt;
        this.stalkerTargetYaw = Math.atan2(-(locker.x - sx), -(locker.z - sz));
        this.#setVisorAlert(LOCKER_BREATH_ALERT);
        if (this.lockerInspectWarnTimer >= LOCKER_INSPECT_WARN_SECONDS) {
          this.lockerInspectWarnTimer = 0;
          this.#triggerJumpscare(locker);
          return false;
        }
        const dFront = this.#distanceXZ(sx, sz, locker.frontX, locker.frontZ);
        if (dFront > 1.55) {
          if (this.hearingRepathTimer <= 0 || this.activePath.length === 0) {
            this.hearingRepathTimer = 0.45;
            this.#computePathTo(locker.frontX, locker.frontZ);
          }
          return this.#followActivePath(
            locker.frontX,
            locker.frontZ,
            STALKER_SEARCH_SPEED * speedMult,
            dt,
            dist,
          );
        }
        return false;
      }

      const wasLockerWarned = this.lockerInspectWarnTimer > 0;
      if (lockerBreathSafe) {
        this.lockerInspectWarnTimer = 0;
        if (gameState.visorAlert === LOCKER_BREATH_ALERT) {
          this.visorAlertTimer = 0;
          gameState.visorAlert = '';
        }
      } else {
        this.lockerInspectWarnTimer = Math.max(
          0,
          this.lockerInspectWarnTimer - dt * 2.0,
        );
      }

      if (
        (wasLockerWarned && lockerBreathSafe) ||
        this.stalkerState === 'CHASE' ||
        this.stalkerState === 'STALK'
      ) {
        this.stalkerState = 'SEARCH';
        this.stalkerSearchTimer = 2.4;
        this.urgentInvestigate = false;
        this.chaseHadLOS = false;
        this.#populateSearchSweep(locker.frontX, locker.frontZ);
      } else if (
        this.stalkerState === 'INVESTIGATE' &&
        (lockerBreathSafe || dist > closeLockerRange) &&
        this.stalkerInvestigateTimer > 4.5 &&
        !this.urgentInvestigate
      ) {
        this.stalkerInvestigateTimer = 4.5;
      }
    } else {
      this.lockerInspectWarnTimer = 0;
    }

    const hidingSilent =
      (hiding || inLockerNow) && silentBreath && !loudTalk && !flinch;
    const closeSoundHeard =
      !inLockerNow &&
      dist <= 6.5 * panicHearingMult &&
      !hidingSilent &&
      (!silentBreath || loudTalk || flinch);

    // Hearing detection: silentBreath silences normal breathing & steps, not talking, flinches, or gasps.
    const noisyBreath = !silentBreath && loudGasp;
    if (!inLockerNow && (noisyBreath || loudTalk || flinch)) {
      const alertRange =
        (noisyBreath ? 22 : loudTalk ? 16 : 13) * panicHearingMult;
      if (dist <= alertRange) {
        this.heardAlertTimer = 2.0;
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.stalkerInvestigateTimer = 6.5;
        this.stalkerJunctionPauseTimer = 0;
        if (hiding) {
          this.stalkerSawAlcoveEntry = true;
        }
        if (noisyBreath && dist <= 10 && hasLineOfSight(sx, sz, px, pz)) {
          if (this.stalkerState !== 'CHASE') {
            this.horrorAudio.playBoneCrack(Math.max(0.25, 1 - dist / 16));
          }
          this.stalkerState = 'CHASE';
          this.urgentInvestigate = false;
          this.lastKnownPlayerPos.x = px;
          this.lastKnownPlayerPos.z = pz;
          this.chaseMemoryTimer = 3.0;
          this.chaseHadLOS = true;
          this.stalkerStuckTimer = 0;
        } else if (this.stalkerState !== 'CHASE') {
          this.stalkerState = 'INVESTIGATE';
        }
        this.#computePathTo(px, pz);
      }
    } else if (!inLockerNow && !silentBreath) {
      const breathRange =
        (movingNow && !hiding ? 11.0 : 7.0) * panicHearingMult;
      if (dist <= breathRange) {
        if (hiding) {
          this.stalkerSawAlcoveEntry = true;
        }
        if (
          this.stalkerState === 'PATROL' ||
          this.stalkerState === 'STALK' ||
          (this.stalkerState === 'INVESTIGATE' &&
            !this.urgentInvestigate &&
            this.hearingRepathTimer <= 0)
        ) {
          this.heardAlertTimer = 1.4;
          this.stalkerState = 'INVESTIGATE';
          this.stalkerJunctionPauseTimer = 0;
          this.investigateTarget.x = px;
          this.investigateTarget.z = pz;
          this.stalkerInvestigateTimer = 4.8;
          this.hearingRepathTimer = 0.5;
          this.#computePathTo(px, pz);
        }
      }
    }

    // Visual sight check: separated from hearing, plus mid-range STALK corner-peek trigger.
    const hasLOS = dist <= 13.5 && hasLineOfSight(sx, sz, px, pz);
    if (
      !inLockerNow &&
      !this.urgentInvestigate &&
      (this.stalkerState === 'PATROL' || this.stalkerState === 'INVESTIGATE') &&
      this.stalkerStalkCooldown <= 0 &&
      !(hiding && silentBreath) &&
      dist >= 6.5 &&
      dist <= 13.5 &&
      hasLOS
    ) {
      this.stalkerState = 'STALK';
      this.stalkerStalkTimer = 1.6 + Math.random() * 0.8;
      this.stalkerStalkCooldown = 14.0;
      this.stalkerStareElapsed = 0;
      this.stalkerJunctionPauseTimer = 0;
      this.investigateTarget.x = px;
      this.investigateTarget.z = pz;
      this.horrorAudio.playBoneCrack(Math.max(0.25, 1 - dist / 16));
    }

    if (!inLockerNow && this.stalkerState === 'STALK') {
      this.stalkerStalkTimer -= dt;
      this.stalkerTargetYaw = Math.atan2(-(px - sx), -(pz - sz));
      const invDist = 1 / (dist || 1);
      const lookDot =
        (-Math.sin(this.yaw) * (sx - px) + -Math.cos(this.yaw) * (sz - pz)) *
        invDist;
      if (hasLOS && lookDot >= 0.72) {
        this.stalkerStareElapsed += dt;
      }

      if (
        !(hiding && silentBreath) &&
        hasLOS &&
        (blinkedThisStep || this.stalkerStareElapsed >= 1.25 || dist <= 4.8)
      ) {
        this.stalkerState = 'CHASE';
        this.urgentInvestigate = false;
        this.lastKnownPlayerPos.x = px;
        this.lastKnownPlayerPos.z = pz;
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.chaseMemoryTimer = 3.0;
        this.chaseHadLOS = true;
        this.stalkerStuckTimer = 0;
        this.horrorAudio.playBoneCrack(Math.max(0.35, 1 - dist / 16));
        this.#computePathTo(px, pz);
      } else if (this.stalkerStalkTimer <= 0) {
        this.stalkerState = 'INVESTIGATE';
        this.stalkerInvestigateTimer = 4.2;
        this.#computePathTo(px, pz);
      } else {
        // Slowly edge forward while tilted near corner if path allows
        this.repathTimer -= dt;
        if (this.repathTimer <= 0 || this.activePath.length === 0) {
          this.repathTimer = 0.5;
          this.#computePathTo(px, pz);
        }
        return dist > 7.2
          ? this.#followActivePath(px, pz, STALKER_STALK_SPEED, dt, dist)
          : false;
      }
    }

    let canSeePlayer = false;
    if (inLockerNow) {
      canSeePlayer = false;
    } else if (hidingSilent) {
      // Alcove safety: undetectable to passing Stalker unless watched entering during CHASE.
      canSeePlayer =
        this.stalkerState === 'CHASE' &&
        this.stalkerSawAlcoveEntry &&
        dist <= 7.0 &&
        hasLOS;
    } else if (this.stalkerState === 'CHASE') {
      // Holding breath outside an alcove does NOT break CHASE while Stalker has direct LOS.
      canSeePlayer = dist <= 12.0 && hasLOS;
    } else {
      const spotRange = silentBreath ? 4.0 : 8.5;
      canSeePlayer = dist <= spotRange && hasLOS;
    }

    if (canSeePlayer) {
      this.timeSinceCloseEncounter = 0;
      if (this.stalkerState !== 'CHASE') {
        this.horrorAudio.playBoneCrack(Math.max(0.35, 1 - dist / 16));
        this.stalkerStuckTimer = 0;
      }
      this.stalkerState = 'CHASE';
      this.urgentInvestigate = false;
      this.stalkerJunctionPauseTimer = 0;
      this.lastKnownPlayerPos.x = px;
      this.lastKnownPlayerPos.z = pz;
      this.investigateTarget.x = px;
      this.investigateTarget.z = pz;
      this.chaseMemoryTimer = 3.0;
      this.chaseHadLOS = true;
      if (hiding) {
        this.stalkerSawAlcoveEntry = true;
      }
      this.repathTimer -= dt;
      if (this.repathTimer <= 0 || this.activePath.length === 0) {
        this.repathTimer = 0.28;
        this.#computePathTo(px, pz);
      }
    }

    if (this.stalkerState === 'CHASE') {
      if (!canSeePlayer) {
        if (closeSoundHeard) {
          this.chaseHadLOS = false;
          this.lastKnownPlayerPos.x = px;
          this.lastKnownPlayerPos.z = pz;
          this.investigateTarget.x = px;
          this.investigateTarget.z = pz;
          this.chaseMemoryTimer = Math.max(this.chaseMemoryTimer, 1.4);
          this.repathTimer -= dt;
          if (this.repathTimer <= 0 || this.activePath.length === 0) {
            this.repathTimer = 0.28;
            this.#computePathTo(px, pz);
          }
        } else {
          if (this.chaseHadLOS) {
            this.chaseHadLOS = false;
            this.#extrapolateCornerTarget();
            this.#computePathTo(
              this.investigateTarget.x,
              this.investigateTarget.z,
            );
          }
          this.chaseMemoryTimer -= dt;
          const distToCorner = this.#distanceXZ(
            sx,
            sz,
            this.investigateTarget.x,
            this.investigateTarget.z,
          );
          if (
            distToCorner < 0.55 ||
            this.chaseMemoryTimer <= 0 ||
            this.stalkerStuckTimer >= 0.9
          ) {
            this.stalkerState = 'SEARCH';
            this.stalkerSearchTimer = 3.5;
            this.stalkerStuckTimer = 0;
            this.#populateSearchSweep(
              this.investigateTarget.x,
              this.investigateTarget.z,
            );
            if (dist <= 14) {
              this.horrorAudio.playLurkFlesh(Math.max(0.15, 1 - dist / 16));
            }
            return false;
          }
        }
      }

      const moved = this.#followActivePath(
        this.investigateTarget.x,
        this.investigateTarget.z,
        chaseSpeed,
        dt,
        dist,
      );
      return moved;
    }

    this.chaseHadLOS = false;

    if (this.stalkerState === 'INVESTIGATE') {
      if (!this.urgentInvestigate && this.stalkerJunctionPauseTimer > 0) {
        return false;
      }
      this.stalkerInvestigateTimer -= dt;
      const distToTarget = this.#distanceXZ(
        sx,
        sz,
        this.investigateTarget.x,
        this.investigateTarget.z,
      );
      if (distToTarget < 0.55 || this.stalkerInvestigateTimer <= 0) {
        this.stalkerState = 'SEARCH';
        this.stalkerSearchTimer = 3.5;
        this.#populateSearchSweep(
          this.investigateTarget.x,
          this.investigateTarget.z,
        );
        if (dist <= 14) {
          this.horrorAudio.playLurkFlesh(Math.max(0.15, 1 - dist / 16));
        }
        return false;
      }
      return this.#followActivePath(
        this.investigateTarget.x,
        this.investigateTarget.z,
        Math.min(
          chaseSpeed * 0.96,
          (this.urgentInvestigate
            ? STALKER_URGENT_SPEED
            : STALKER_INVESTIGATE_SPEED) * speedMult,
        ),
        dt,
        dist,
      );
    }

    if (this.stalkerState === 'SEARCH') {
      this.stalkerSearchTimer -= dt;
      if (
        inLockerNow &&
        !this.lockerSawEntry &&
        ((silentBreath && !bioState.isTalking && this.oxygen > 0) || dist > 5.5)
      ) {
        this.stalkerSearchTimer = Math.min(this.stalkerSearchTimer, 3.5);
      }

      if (closeSoundHeard) {
        this.stalkerState = 'CHASE';
        this.urgentInvestigate = false;
        this.chaseHadLOS = false;
        this.chaseMemoryTimer = 2.4;
        this.stalkerStuckTimer = 0;
        this.lastKnownPlayerPos.x = px;
        this.lastKnownPlayerPos.z = pz;
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.horrorAudio.playBoneCrack(Math.max(0.3, 1 - dist / 16));
        this.#computePathTo(px, pz);
        return this.#followActivePath(px, pz, chaseSpeed, dt, dist);
      }

      if (this.stalkerSearchTimer <= 0) {
        this.urgentInvestigate = false;
        this.stalkerSawAlcoveEntry = false;
        this.stalkerState = 'PATROL';
        this.timeSinceCloseEncounter = 0;
        this.searchPointCount = 0;
        this.#pickNextRoamGoal(px, pz, false, true);
        return false;
      }

      if (this.searchPointIndex < this.searchPointCount) {
        const target = this.searchPoints[this.searchPointIndex];
        const dSearch = this.#distanceXZ(sx, sz, target.x, target.z);
        if (dSearch < 0.45) {
          this.searchPointIndex += 1;
          if (this.searchPointIndex < this.searchPointCount) {
            const nextTarget = this.searchPoints[this.searchPointIndex];
            this.#computePathTo(nextTarget.x, nextTarget.z);
          } else {
            this.activePath.length = 0;
            this.stalkerSearchTimer = Math.min(this.stalkerSearchTimer, 0.8);
          }
          return false;
        }
        return this.#followActivePath(
          target.x,
          target.z,
          STALKER_SEARCH_SPEED * speedMult,
          dt,
          dist,
        );
      }
      // Safeguard 2: brief <= 0.8s look-around after sweep points finish, then retreat to PATROL.
      this.stalkerSearchTimer = Math.min(this.stalkerSearchTimer, 0.8);
      return false;
    }

    return this.#updateRoamPatrol(dt, px, pz, dist, speedMult);
  }

  #extrapolateCornerTarget() {
    const baseX = this.lastKnownPlayerPos.x;
    const baseZ = this.lastKnownPlayerPos.z;
    const vLen = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (vLen > 0.25) {
      const predX = baseX + (this.playerVel.x / vLen) * 1.2;
      const predZ = baseZ + (this.playerVel.z / vLen) * 1.2;
      if (!isSolidCell(worldToCol(predX), worldToRow(predZ))) {
        resolveCircleGridCollision(predX, predZ, 0.42, this.tempPos);
        this.investigateTarget.x = this.tempPos.x;
        this.investigateTarget.z = this.tempPos.z;
        return;
      }
    }
    this.investigateTarget.x = baseX;
    this.investigateTarget.z = baseZ;
  }

  #populateSearchSweep(centerX, centerZ) {
    const clean = this.#sanitizeTargetForLocker(centerX, centerZ);
    const cx = clean.x;
    const cz = clean.z;
    this.searchPointCount = 0;
    this.searchPointIndex = 0;
    for (
      let i = 0;
      i < SEARCH_OFFSETS.length && this.searchPointCount < 2;
      i += 1
    ) {
      const candX = cx + SEARCH_OFFSETS[i][0];
      const candZ = cz + SEARCH_OFFSETS[i][1];
      if (
        !isSolidCell(worldToCol(candX), worldToRow(candZ)) &&
        hasLineOfSight(cx, cz, candX, candZ)
      ) {
        resolveCircleGridCollision(candX, candZ, 0.42, this.tempPos);
        const slot = this.searchPoints[this.searchPointCount];
        slot.x = this.tempPos.x;
        slot.z = this.tempPos.z;
        this.searchPointCount += 1;
      }
    }
    if (this.searchPointCount > 0) {
      const first = this.searchPoints[0];
      this.#computePathTo(first.x, first.z);
    } else {
      this.activePath.length = 0;
    }
  }

  #pickNextRoamGoal(px, pz, forceAhead = false, preferAway = false) {
    if (
      this.patrolCells.length > 0 &&
      (forceAhead || preferAway || Math.random() < 0.8)
    ) {
      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      const minRing = preferAway ? 10.0 : 8.0;
      const maxRing = preferAway ? 24.0 : 15.0;
      let bestIdx = -1;
      let bestScore = -Infinity;

      for (let i = 0; i < this.patrolCells.length; i += 1) {
        const cell = this.patrolCells[i];
        const dPlayer = this.#distanceXZ(px, pz, cell.x, cell.z);
        if (dPlayer < minRing || dPlayer > maxRing) continue;
        const dStalker = this.#distanceXZ(
          this.stalkerPos.x,
          this.stalkerPos.z,
          cell.x,
          cell.z,
        );
        if (dStalker < 4.0) continue;
        if (hasLineOfSight(px, pz, cell.x, cell.z)) continue;

        let score = Math.random() * 5.0;
        if (forceAhead) {
          const aheadDot =
            ((cell.x - px) * fwdX + (cell.z - pz) * fwdZ) / (dPlayer || 1);
          score += aheadDot * 12.0 + Math.max(0, 14.0 - dPlayer) * 0.8;
        } else if (preferAway) {
          score += (dPlayer - minRing) * 0.9;
        } else {
          score += Math.max(0, 12.0 - Math.abs(dPlayer - 11.5)) * 0.6;
        }

        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      if (bestIdx !== -1) {
        const chosen = this.patrolCells[bestIdx];
        this.patrolTarget.x = chosen.x;
        this.patrolTarget.z = chosen.z;
        this.hasPatrolTarget = true;
        this.#computePathTo(this.patrolTarget.x, this.patrolTarget.z);
        return;
      }
    }

    if (this.roamNodes.length === 0) return;
    if (preferAway) {
      let bestNodeIdx = 0;
      let bestDist = -1;
      for (let i = 0; i < this.roamNodes.length; i += 1) {
        if (i === this.roamIndex && this.roamNodes.length > 1) continue;
        const node = this.roamNodes[i];
        const dPlayer = this.#distanceXZ(px, pz, node.x, node.z);
        if (dPlayer > bestDist) {
          bestDist = dPlayer;
          bestNodeIdx = i;
        }
      }
      this.roamIndex = bestNodeIdx;
    } else {
      this.roamIndex = pickRoamTargetIndex(
        this.roamNodes,
        this.stalkerPos.x,
        this.stalkerPos.z,
        px,
        pz,
        this.roamIndex,
      );
    }
    const goal = this.roamNodes[this.roamIndex];
    this.patrolTarget.x = goal.x;
    this.patrolTarget.z = goal.z;
    this.hasPatrolTarget = true;
    this.#computePathTo(goal.x, goal.z);
  }

  #updateRoamPatrol(dt, px, pz, playerDist, speedMult = 1.0) {
    if (this.roamNodes.length === 0) return false;
    if (this.stalkerJunctionPauseTimer > 0) return false;

    if (this.graceTimer <= 0 && this.timeSinceCloseEncounter >= 16.0) {
      this.timeSinceCloseEncounter = 0;
      this.#pickNextRoamGoal(px, pz, true);
    } else if (
      !this.hasPatrolTarget ||
      this.pathCursor >= this.activePath.length
    ) {
      this.#pickNextRoamGoal(px, pz, false);
    }

    const distToGoal = this.#distanceXZ(
      this.stalkerPos.x,
      this.stalkerPos.z,
      this.patrolTarget.x,
      this.patrolTarget.z,
    );
    if (distToGoal < 0.6) {
      this.#pickNextRoamGoal(px, pz, false);
    }

    return this.#followActivePath(
      this.patrolTarget.x,
      this.patrolTarget.z,
      STALKER_PATROL_SPEED * speedMult,
      dt,
      playerDist,
    );
  }

  #computePathTo(targetX, targetZ) {
    const clean = this.#sanitizeTargetForLocker(targetX, targetZ);
    findPath(
      worldToCol(this.stalkerPos.x),
      worldToRow(this.stalkerPos.z),
      worldToCol(clean.x),
      worldToRow(clean.z),
      this.activePath,
    );
    this.pathCursor = 0;
  }

  #followActivePath(fallbackX, fallbackZ, speed, dt, playerDist = 20) {
    let destX = fallbackX;
    let destZ = fallbackZ;

    if (this.pathCursor < this.activePath.length) {
      const node = this.activePath.cells[this.pathCursor];
      const dNode = this.#distanceXZ(
        this.stalkerPos.x,
        this.stalkerPos.z,
        node.x,
        node.z,
      );
      if (dNode < 0.45 && this.pathCursor + 1 < this.activePath.length) {
        this.pathCursor += 1;
        // Brief unpredictable junction pause before surging down next corridor.
        if (
          !this.urgentInvestigate &&
          this.stalkerState !== 'CHASE' &&
          this.stalkerState !== 'STALK' &&
          this.stalkerJunctionPauseCooldown <= 0 &&
          Math.random() < 0.22
        ) {
          this.stalkerJunctionPauseTimer = 0.6 + Math.random() * 0.6;
          this.stalkerJunctionPauseCooldown = 7.0;
          if (playerDist <= 14) {
            this.horrorAudio.playLurkFlesh(Math.max(0.15, 1 - playerDist / 16));
          }
          return false;
        }
      }
      const curr = this.activePath.cells[this.pathCursor];
      destX = curr.x;
      destZ = curr.z;

      // Safeguard 1: bypass corner-smoothing whenever slightly snagged so 0.38 radius clears corners cleanly.
      if (
        this.stalkerStuckTimer <= 0.35 &&
        this.pathCursor + 1 < this.activePath.length
      ) {
        const next = this.activePath.cells[this.pathCursor + 1];
        if (
          hasLineOfSight(this.stalkerPos.x, this.stalkerPos.z, next.x, next.z)
        ) {
          destX = curr.x * 0.65 + next.x * 0.35;
          destZ = curr.z * 0.65 + next.z * 0.35;
        }
      }
    }

    const dx = destX - this.stalkerPos.x;
    const dz = destZ - this.stalkerPos.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len < 1e-4) {
      if (this.pathCursor < this.activePath.length) {
        this.pathCursor += 1;
      }
      return false;
    }

    if (this.stalkerState !== 'STALK') {
      this.stalkerTargetYaw = Math.atan2(-dx, -dz);
    }

    const step = Math.min(speed * dt, len);
    this.stalkerPos.x += (dx / len) * step;
    this.stalkerPos.z += (dz / len) * step;

    resolveCircleGridCollision(
      this.stalkerPos.x,
      this.stalkerPos.z,
      0.38,
      this.tempPos,
    );
    this.stalkerPos.x = this.tempPos.x;
    this.stalkerPos.z = this.tempPos.z;

    if (this.pathCursor < this.activePath.length) {
      const curr = this.activePath.cells[this.pathCursor];
      if (
        this.#distanceXZ(this.stalkerPos.x, this.stalkerPos.z, curr.x, curr.z) <
        0.38
      ) {
        this.pathCursor += 1;
      }
    }

    return true;
  }

  #updateStalkerAnimation(dt, time, stalkerMoving) {
    if (!this.stalkerRig) return;

    if (this.stalkerState === 'CHASE') {
      this.stalkerAnimPhase += dt * 13.5;
    } else if (this.stalkerState === 'STALK') {
      this.stalkerAnimPhase += dt * 3.4;
    } else if (this.stalkerState === 'SEARCH') {
      this.stalkerAnimPhase += dt * 2.4;
    } else if (stalkerMoving) {
      const rate = this.stalkerState === 'INVESTIGATE' ? 8.0 : 5.4;
      this.stalkerAnimPhase += dt * rate;
    }

    this.stalkerRig.updatePose(
      this.stalkerState,
      this.stalkerAnimPhase,
      dt,
      time,
      this.stalkerTargetYaw,
      stalkerMoving,
    );
  }

  #triggerJumpscare(anchorLocker = null) {
    if (gameState.jumpscare || gameState.caught || gameState.escaped) return;

    const ripLocker =
      anchorLocker || (this.lockerState !== 'NONE' ? this.activeLocker : null);

    gameState.jumpscare = true;
    gameState.inLocker = false;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;
    gameState.powerNotice = '';
    gameState.visorAlert = '';
    this.powerNoticeTimer = 0;
    this.visorAlertTimer = 0;
    this.blinkDarkTimer = 0;
    if (this.blinkOverlay) {
      this.blinkOverlay.setVisible(false);
    }

    this.input.keyboard?.resetKeys();
    this.jumpscareTimer = JUMPSCARE_DURATION;

    const cam = this.world.camera;
    let targetX;
    let targetZ;

    if (ripLocker) {
      // Safeguard 1: swing locker door fully open and frame Stalker cleanly along outward normal.
      this.lockerState = 'RIPPED';
      this.activeLocker = ripLocker;
      ripLocker.doorAngle = LOCKER_DOOR_OPEN_ANGLE;
      ripLocker.doorPivot?.setRotation(0, LOCKER_DOOR_OPEN_ANGLE, 0);
      cam.setPosition(ripLocker.insideX, EYE_HEIGHT, ripLocker.insideZ);
      this.yaw = ripLocker.facingYaw;
      this.pitch = 0;
      this.#updateCameraOrientation();
      this.jumpscareStartYaw = this.yaw;
      this.jumpscareStartPitch = this.pitch;

      resolveCircleGridCollision(
        ripLocker.frontX,
        ripLocker.frontZ,
        0.34,
        this.tempPos,
      );
      targetX = this.tempPos.x;
      targetZ = this.tempPos.z;
    } else {
      this.jumpscareStartYaw = this.yaw;
      this.jumpscareStartPitch = this.pitch;

      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      targetX = cam.x + fwdX * 0.85;
      targetZ = cam.z + fwdZ * 0.85;

      resolveCircleGridCollision(targetX, targetZ, 0.36, this.tempPos);
      const frontValid =
        hasLineOfSight(cam.x, cam.z, this.tempPos.x, this.tempPos.z) &&
        this.#distanceXZ(cam.x, cam.z, this.tempPos.x, this.tempPos.z) >= 0.58;

      if (frontValid) {
        targetX = this.tempPos.x;
        targetZ = this.tempPos.z;
      } else {
        const dx = this.stalkerPos.x - cam.x;
        const dz = this.stalkerPos.z - cam.z;
        const len = Math.sqrt(dx * dx + dz * dz) || 1;
        const fbX = cam.x + (dx / len) * 0.85;
        const fbZ = cam.z + (dz / len) * 0.85;
        resolveCircleGridCollision(fbX, fbZ, 0.36, this.tempPos);
        if (
          hasLineOfSight(cam.x, cam.z, this.tempPos.x, this.tempPos.z) &&
          this.#distanceXZ(cam.x, cam.z, this.tempPos.x, this.tempPos.z) >= 0.48
        ) {
          targetX = this.tempPos.x;
          targetZ = this.tempPos.z;
        } else {
          targetX = this.stalkerPos.x;
          targetZ = this.stalkerPos.z;
        }
      }
    }

    this.stalkerPos.x = targetX;
    this.stalkerPos.z = targetZ;
    this.jumpscareStalkerYaw = Math.atan2(
      -(cam.x - targetX),
      -(cam.z - targetZ),
    );
    this.stalkerRig?.setPosition(targetX, targetZ);
    this.stalkerRig?.setYawImmediate(this.jumpscareStalkerYaw);
    this.horrorAudio.playJumpscare();
  }

  #updateJumpscareSequence(time, dt) {
    if (!this.world || !this.stalkerRig) return;

    const cam = this.world.camera;
    const t = 1 - this.jumpscareTimer / JUMPSCARE_DURATION;
    const whip = Math.min(1, t / 0.14);
    const decay = Math.max(0.18, 1 - t * 0.65);

    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    const faceY = 1.98;
    const dx = sx - cam.x;
    const dy = faceY - cam.y;
    const dz = sz - cam.z;
    const horiz = Math.sqrt(dx * dx + dz * dz) || 0.85;

    const targetYaw = Math.atan2(-dx, -dz);
    const targetPitch = Phaser.Math.Clamp(
      Math.atan2(dy, horiz),
      -MAX_PITCH,
      MAX_PITCH,
    );

    const dYaw = Phaser.Math.Angle.Wrap(targetYaw - this.jumpscareStartYaw);
    const shakeYaw = Math.sin(time * 0.082) * 0.055 * decay;
    const shakePitch = Math.cos(time * 0.071) * 0.048 * decay;
    this.yaw = Phaser.Math.Angle.Wrap(
      this.jumpscareStartYaw + dYaw * whip + shakeYaw,
    );
    this.pitch = Phaser.Math.Clamp(
      this.jumpscareStartPitch +
        (targetPitch - this.jumpscareStartPitch) * whip +
        shakePitch,
      -MAX_PITCH,
      MAX_PITCH,
    );

    this.#updateCameraOrientation();
    cam.rotationZ = Math.sin(time * 0.095) * 0.16 * decay;

    // Strobe existing flashlight + playerFillLight (reuses lights within maxLights budget).
    const flashCrimson = Math.sin(time * 0.078) > 0;
    if (this.flashlight) {
      this.flashlight.setPosition(cam.x, cam.y, cam.z);
      this.flashlight.lookAt(sx, faceY, sz);
      this.flashlight
        .setColor(flashCrimson ? 0xff2222 : 0xffffff)
        .setIntensity(flashCrimson ? 6.5 : 5.8);
    }
    if (this.playerFillLight) {
      this.playerFillLight
        .setPosition(cam.x, cam.y, cam.z)
        .setColor(flashCrimson ? 0xef4444 : 0xe2e8f0)
        .setIntensity(2.4);
    }

    this.stalkerRig.updatePose(
      'JUMPSCARE',
      time * 0.03,
      dt,
      time,
      this.jumpscareStalkerYaw,
      false,
    );
  }

  #syncRunStats() {
    gameState.runStats.sectorCode = this.sectorCode;
    gameState.runStats.durationSec = this.elapsedSeconds;
    gameState.runStats.breakersRestored = this.breakersDone;
    gameState.runStats.breakersTotal = this.breakers.length;
    gameState.runStats.peakBpm = this.peakBpm;
    gameState.runStats.restingBpm =
      bioState.mode === 'live' ? bioState.restingBpm : null;
    gameState.runStats.totalBlinks = this.totalBlinks;
    gameState.runStats.longestHoldSec = this.longestHoldSec;
    gameState.runStats.panicSpikes = this.panicSpikes;
    gameState.runStats.vocalAlerts = this.vocalAlerts;
    gameState.runStats.bpmSampleCount = this.bpmSampleCount;
    gameState.runStats.bioEventCount = this.bioEventCount;
  }

  #triggerCaught() {
    this.#recordBioEvent('CAUGHT', 'CAUGHT');
    this.#syncRunStats();
    gameState.jumpscare = false;
    gameState.caught = true;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;
    gameState.powerNotice = '';
    gameState.visorAlert = '';
    this.powerNoticeTimer = 0;
    this.visorAlertTimer = 0;
    if (this.blinkOverlay) {
      this.blinkOverlay.setVisible(false);
    }
    if (this.caughtFlashOverlay) {
      this.caughtFlashOverlay.setAlpha(0.75).setVisible(true);
      this.tweens.add({
        targets: this.caughtFlashOverlay,
        alpha: 0.28,
        duration: 450,
      });
    }
    this.horrorAudio.setEnded(true);
    this.#releasePointerLock();
    this.game?.events?.emit('run-ended');
  }

  #triggerEscaped() {
    this.#recordBioEvent('ESCAPED', 'ESCAPED');
    this.#syncRunStats();
    gameState.escaped = true;
    gameState.elapsedSeconds = this.elapsedSeconds;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;
    gameState.powerNotice = '';
    gameState.visorAlert = '';
    this.powerNoticeTimer = 0;
    this.visorAlertTimer = 0;
    this.horrorAudio.setEnded(true);
    this.horrorAudio.playEscapeChime();
    this.#releasePointerLock();
    this.game?.events?.emit('run-ended');
  }

  #releasePointerLock() {
    if (document.pointerLockElement === this.game?.canvas) {
      document.exitPointerLock();
    } else if (this.input.mouse && this.input.mouse.locked) {
      this.input.mouse.releasePointerLock();
    }
  }

  #unlockAudio() {
    this.horrorAudio?.unlock();
  }

  #onPointerUp() {
    if (gameState.paused) return;
    this.#unlockAudio();
  }

  #onCanvasClick = () => {
    this.#unlockAudio();
    if (
      gameState.paused ||
      gameState.jumpscare ||
      gameState.caught ||
      gameState.escaped
    ) {
      return;
    }
    const canvas = this.game?.canvas;
    if (!canvas || document.pointerLockElement) return;
    try {
      const lockPromise = canvas.requestPointerLock?.();
      if (lockPromise && typeof lockPromise.catch === 'function') {
        lockPromise.catch(() => {});
      }
    } catch {
      // Ignore transient pointer lock rejections right after ESC
    }
  };

  #onDocumentPointerLockChange = () => {
    gameState.pointerLocked = Boolean(document.pointerLockElement);
  };

  #onPointerMove(pointer) {
    if (
      gameState.paused ||
      gameState.jumpscare ||
      gameState.caught ||
      gameState.escaped ||
      this.lockerState === 'ENTERING' ||
      this.lockerState === 'EXITING' ||
      this.lockerState === 'RIPPED' ||
      !this.hasWebGL
    )
      return;

    const canvas = this.game?.canvas;
    const isLocked =
      pointer.locked ||
      Boolean(canvas && document.pointerLockElement === canvas);

    let movedX = 0;
    let movedY = 0;
    if (isLocked) {
      movedX =
        Phaser.Math.Clamp(pointer.movementX || 0, -60, 60) * MOUSE_SENSITIVITY;
      movedY =
        Phaser.Math.Clamp(pointer.movementY || 0, -60, 60) * MOUSE_SENSITIVITY;
    } else if (pointer.isDown) {
      movedX =
        Phaser.Math.Clamp(pointer.x - pointer.prevPosition.x, -60, 60) *
        MOUSE_SENSITIVITY *
        1.4;
      movedY =
        Phaser.Math.Clamp(pointer.y - pointer.prevPosition.y, -60, 60) *
        MOUSE_SENSITIVITY *
        1.4;
    } else {
      return;
    }

    this.yaw -= movedX;
    this.pitch = Phaser.Math.Clamp(this.pitch - movedY, -MAX_PITCH, MAX_PITCH);

    if (this.lockerState === 'INSIDE' && this.activeLocker) {
      const relYaw = Phaser.Math.Angle.Wrap(
        this.yaw - this.activeLocker.facingYaw,
      );
      this.yaw = Phaser.Math.Angle.Wrap(
        this.activeLocker.facingYaw +
          Phaser.Math.Clamp(relYaw, -LOCKER_YAW_CLAMP, LOCKER_YAW_CLAMP),
      );
      this.pitch = Phaser.Math.Clamp(
        this.pitch,
        -LOCKER_PITCH_CLAMP,
        LOCKER_PITCH_CLAMP,
      );
    }
  }

  #onPointerLockChange(_event, isLocked) {
    gameState.pointerLocked = Boolean(isLocked || document.pointerLockElement);
  }

  #onAssetLoadError = (file) => {
    console.warn(
      `[PlayScene] Failed loading asset "${file?.key ?? 'unknown'}", using procedural fallback.`,
    );
  };

  #onShutdown() {
    this.load?.off(
      Phaser.Loader.Events.FILE_LOAD_ERROR,
      this.#onAssetLoadError,
      this,
    );
    if (this.boundCanvas) {
      this.boundCanvas.removeEventListener('click', this.#onCanvasClick);
      this.boundCanvas = null;
    }
    document.removeEventListener(
      'pointerlockchange',
      this.#onDocumentPointerLockChange,
    );
    this.input.off(Phaser.Input.Events.POINTER_UP, this.#onPointerUp, this);
    this.input.off(Phaser.Input.Events.POINTER_MOVE, this.#onPointerMove, this);
    this.input.keyboard?.off(
      Phaser.Input.Keyboard.Events.ANY_KEY_DOWN,
      this.#unlockAudio,
      this,
    );
    this.input.keyboard?.removeCapture('W,A,S,D,E,UP,DOWN,LEFT,RIGHT,R');
    this.input.manager.events.off(
      Phaser.Input.Events.POINTERLOCK_CHANGE,
      this.#onPointerLockChange,
      this,
    );

    this.#releasePointerLock();

    const externalFilters = this.cameras?.main?.filters?.external;
    if (externalFilters) {
      if (this.vignetteFilter) {
        externalFilters.remove(this.vignetteFilter, true);
      }
      if (this.blurFilter) {
        externalFilters.remove(this.blurFilter, true);
      }
    }

    if (this.caughtFlashOverlay) {
      this.tweens.killTweensOf(this.caughtFlashOverlay);
    }

    if (this.breakerSparks) {
      this.breakerSparks.destroy();
      this.breakerSparks = null;
    }

    if (this.stalkerRig) {
      this.stalkerRig.destroy();
      this.stalkerRig = null;
    }

    this.#clearSectorGeometry();

    if (this.world && this.world.camera) {
      this.world.destroy();
    }

    this.horrorAudio?.destroy();
    this.horrorAudio = null;
    this.world = null;
    this.flashlight = null;
    this.playerFillLight = null;
    this.vignetteFilter = null;
    this.blurFilter = null;
    this.blinkOverlay = null;
    this.caughtFlashOverlay = null;
    this.keys = null;
    this.#resetStalkerAIState(0, 0);
    this.wasRepairingBreaker = false;
    this.wasOverriding = false;
    this.phase = 1;
    this.overrideProgress = 0;
    this.lockerState = 'NONE';
    this.panicLevel = 0;
    this.visorAlertTimer = 0;
    this.panicSpikeCooldown = 0;
    this.vocalAlertCooldown = 0;
    this.exprSpikeDwellSec = 0;
    this.prevMockPanicSpike = false;
    this.bpmSampleTimer = 0;
    this.bpmSampleCount = 0;
    this.bioEventCount = 0;
    this.panicSpikes = 0;
    this.vocalAlerts = 0;
    this.lastFogFar = BASE_FOG_FAR;
    this.roamNodes = [];
    this.patrolCells = [];
    this.activeHazardType = '';
    this.wasSteppingHazard = false;
    this.glassStepTimer = 0;
    this.waterStepTimer = 0;
    this.hazardEventCooldown = 0;
    this.playerMovedThisFrame = false;
  }

  #resetStalkerAIState(spawnX, spawnZ) {
    this.stalkerPos.x = spawnX;
    this.stalkerPos.z = spawnZ;
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerSearchTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.stalkerSawAlcoveEntry = false;
    this.wasHiding = false;
    this.stalkerAnimPhase = 0;
    this.stalkerTargetYaw = 0;
    this.stalkerStalkTimer = 0;
    this.stalkerStalkCooldown = 4.0;
    this.stalkerJunctionPauseTimer = 0;
    this.stalkerJunctionPauseCooldown = 3.0;
    this.stalkerStareElapsed = 0;
    this.stalkerBlinkEvent = false;
    this.jumpscareTimer = 0;
    this.jumpscareStartYaw = 0;
    this.jumpscareStartPitch = 0;
    this.jumpscareStalkerYaw = 0;
    this.urgentInvestigate = false;
    this.breakerPingTimer = 0;
    this.chaseMemoryTimer = 0;
    this.chaseHadLOS = false;
    this.stalkerStuckTimer = 0;
    this.timeSinceCloseEncounter = 0;
    this.hearingRepathTimer = 0;
    this.hasPatrolTarget = false;
    this.searchPointCount = 0;
    this.searchPointIndex = 0;
    this.investigateTarget.x = spawnX;
    this.investigateTarget.z = spawnZ;
    this.lastKnownPlayerPos.x = spawnX;
    this.lastKnownPlayerPos.z = spawnZ;
    this.patrolTarget.x = spawnX;
    this.patrolTarget.z = spawnZ;
    this.stalkerStuckAnchor.x = spawnX;
    this.stalkerStuckAnchor.z = spawnZ;
    this.sanitizedTarget.x = spawnX;
    this.sanitizedTarget.z = spawnZ;
    this.playerVel.x = 0;
    this.playerVel.z = 0;
    this.searchPoints[0].x = 0;
    this.searchPoints[0].z = 0;
    this.searchPoints[1].x = 0;
    this.searchPoints[1].z = 0;
    this.roamIndex = -1;
    this.activePath.length = 0;
    this.pathCursor = 0;
    this.repathTimer = 0;
  }

  #distanceXZ(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    return Math.sqrt(dx * dx + dz * dz);
  }

  #ensureProceduralTextures() {
    this.#buildCanvasTexture('concrete_dirty', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#566070';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
          const v = 74 + (hash % 32) - (y > 46 ? 16 : 0);
          ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 10})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      ctx.fillStyle = '#2c333f';
      ctx.fillRect(0, 30, w, 2);
      ctx.fillRect(30, 0, 2, 30);
      ctx.fillRect(14, 32, 2, 32);
      ctx.fillRect(48, 32, 2, 32);
      ctx.fillStyle = 'rgba(180, 195, 215, 0.22)';
      ctx.fillRect(0, 0, w, 2);
    });

    this.#buildCanvasTexture('rust_metal', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#314054';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 4) {
        ctx.fillStyle = y % 8 === 0 ? '#41536b' : '#253140';
        ctx.fillRect(0, y, w, 2);
      }
      ctx.strokeStyle = '#647996';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#a16207';
      ctx.fillRect(2, h - 10, w - 4, 6);
      ctx.fillStyle = '#1e293b';
      for (let x = 4; x < w - 4; x += 10) {
        ctx.fillRect(x, h - 10, 5, 6);
      }
      ctx.fillStyle = '#94a3b8';
      for (let i = 6; i < w; i += 12) {
        ctx.fillRect(i, 5, 2, 2);
      }
    });

    this.#buildCanvasTexture('corridor_floor', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#384150';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const hash = ((x * 83492791) ^ (y * 2971215073)) & 255;
          const v = 50 + (hash % 20);
          ctx.fillStyle = `rgb(${v}, ${v + 3}, ${v + 8})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      ctx.strokeStyle = '#202631';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, w, h);
      ctx.fillRect(w / 2, 0, 1, h);
      ctx.fillRect(0, h / 2, w, 1);
    });

    this.#buildCanvasTexture('grunge_tile', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#2c3442';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#404b5e';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, w - 2, h - 2);
      ctx.fillStyle = '#1a202b';
      for (let y = 14; y < 50; y += 6) {
        ctx.fillRect(14, y, 36, 3);
      }
    });

    this.#buildCanvasTexture('dirty_floor', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#2d332c';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
          const hash = ((x * 49979687) ^ (y * 67867967)) & 255;
          const v = 38 + (hash % 28);
          ctx.fillStyle = `rgb(${v}, ${v + 6}, ${v - 2})`;
          ctx.fillRect(x, y, 2, 2);
        }
      }
    });

    this.#buildCanvasTexture('ps1-decal-grime', 64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 28);
      grad.addColorStop(0, 'rgba(18, 12, 10, 0.85)');
      grad.addColorStop(0.6, 'rgba(28, 18, 14, 0.45)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    });

    this.#buildCanvasTexture('ps1-decal-warning', 64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(217, 119, 6, 0.78)';
      for (let i = -32; i < 96; i += 16) {
        ctx.beginPath();
        ctx.moveTo(i, 12);
        ctx.lineTo(i + 8, 12);
        ctx.lineTo(i - 8, 52);
        ctx.lineTo(i - 16, 52);
        ctx.closePath();
        ctx.fill();
      }
    });

    this.#buildCanvasTexture('ps1-decal-glass', 128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const dust = ctx.createRadialGradient(64, 64, 8, 64, 64, 58);
      dust.addColorStop(0, 'rgba(30, 36, 44, 0.45)');
      dust.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = dust;
      ctx.fillRect(0, 0, w, h);

      const shardColors = ['#cbd5e1', '#e2e8f0', '#bae6fd', '#94a3b8'];
      for (let i = 0; i < 32; i += 1) {
        const angle = ((i * 137.5) % 360) * (Math.PI / 180);
        const radius = 10 + ((i * 29) % 42);
        const cx = 64 + Math.cos(angle) * radius;
        const cy = 64 + Math.sin(angle) * radius;
        const sz = 5 + ((i * 13) % 10);
        const rot = ((i * 53) % 314) / 100;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
        ctx.beginPath();
        ctx.moveTo(-sz * 0.6, sz * 0.5);
        ctx.lineTo(sz * 0.8, 0);
        ctx.lineTo(-sz * 0.2, -sz * 0.7);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = shardColors[i % shardColors.length];
        ctx.beginPath();
        ctx.moveTo(-sz * 0.5, sz * 0.4);
        ctx.lineTo(sz * 0.7, -0.5);
        ctx.lineTo(-sz * 0.15, -sz * 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    });

    this.#buildCanvasTexture('ps1-decal-water', 128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const img = ctx.createImageData(w, h);
      const data = img.data;
      const bayer4x4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      const mainBlobs = [
        [64, 64, 24],
        [47, 56, 17],
        [80, 68, 18],
        [55, 79, 16],
        [73, 49, 15],
      ];
      const droplets = [
        [31, 42, 4.8],
        [96, 84, 5.2],
        [42, 92, 4.2],
      ];

      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          let field = 0;
          for (let i = 0; i < mainBlobs.length; i += 1) {
            const [bx, by, br] = mainBlobs[i];
            const dx = x - bx;
            const dy = y - by;
            field += (br * br) / (dx * dx + dy * dy + 18);
          }

          const angle = Math.atan2(y - 64, x - 64);
          const edgeNoise =
            Math.sin(angle * 3.0 + 0.7) * 0.08 +
            Math.cos(angle * 5.0 - x * 0.06 + y * 0.05) * 0.06;
          const f = field + edgeNoise;

          let dropField = 0;
          for (let i = 0; i < droplets.length; i += 1) {
            const [dx0, dy0, dr] = droplets[i];
            const dx = x - dx0;
            const dy = y - dy0;
            dropField += (dr * dr) / (dx * dx + dy * dy + 6);
          }
          dropField += Math.sin(x * 0.35 + y * 0.25) * 0.05;

          const bayer = bayer4x4[(y & 3) * 4 + (x & 3)] / 16;
          const idx = (y * w + x) * 4;

          const inMainWater = f >= 1.05;
          const inDroplet = dropField >= 0.95;

          if (inMainWater || inDroplet) {
            const depth = inMainWater
              ? Math.max(0, Math.min(1, (f - 1.05) / 1.15))
              : 0.22;

            // Dark murky oily slate/charcoal water body so corridor floor bleeds through shallow edges.
            let r = 17 - depth * 7;
            let g = 24 - depth * 9;
            let b = 31 - depth * 11;
            let alpha = 0.62 + depth * 0.22 + (bayer - 0.5) * 0.05;

            // Soft broken specular reflection streaks + subtle off-center ripple ring.
            const diagA = (x - 52) * 0.68 + (y - 50) * 0.73;
            const waveBreak = Math.sin(x * 0.14 - y * 0.19);
            const streakA =
              Math.exp(-Math.pow((diagA - 4) / 3.2, 2)) *
              (waveBreak > -0.15 ? 1 : 0.25) *
              Math.max(0, 1 - Math.hypot(x - 56, y - 54) / 28);
            const streakB =
              Math.exp(-Math.pow((diagA + 13) / 2.4, 2)) *
              (Math.cos(x * 0.18 + y * 0.12) > 0 ? 0.9 : 0.15) *
              Math.max(0, 1 - Math.hypot(x - 74, y - 70) / 24);
            const rippleDist = Math.hypot(x - 68, y - 58);
            const ripple =
              (Math.exp(-Math.pow((rippleDist - 16) / 1.4, 2)) * 0.45 +
                Math.exp(-Math.pow((rippleDist - 24) / 1.3, 2)) * 0.3) *
              (Math.sin(x * 0.22 + y * 0.15) > -0.2 ? 1 : 0.3);

            const specRaw = Math.min(1, streakA + streakB * 0.85 + ripple);
            const specThreshold = specRaw * 0.38;
            if (specThreshold > 0.04 && specRaw > bayer * 0.42) {
              const blend = Math.max(0, Math.min(0.38, specThreshold));
              r = r * (1 - blend) + 178 * blend;
              g = g * (1 - blend) + 196 * blend;
              b = b * (1 - blend) + 210 * blend;
              alpha = Math.min(0.9, alpha + blend * 0.16);
            }

            data[idx] = Math.round(r);
            data[idx + 1] = Math.round(g);
            data[idx + 2] = Math.round(b);
            data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
          } else {
            // Outer wet concrete rim stain fading smoothly into surrounding floor.
            const mainRim =
              f >= 0.72 ? Math.max(0, Math.min(1, (f - 0.72) / 0.33)) : 0;
            const dropRim =
              dropField >= 0.62
                ? Math.max(0, Math.min(1, (dropField - 0.62) / 0.33))
                : 0;
            const rimT = Math.max(mainRim, dropRim);
            if (rimT > 0.02) {
              const rimAlpha = Math.max(
                0,
                Math.min(0.42, rimT * 0.42 + (bayer - 0.5) * 0.06),
              );
              data[idx] = 5;
              data[idx + 1] = 7;
              data[idx + 2] = 9;
              data[idx + 3] = Math.round(rimAlpha * 255);
            }
          }
        }
      }

      ctx.putImageData(img, 0, 0);
    });

    this.#buildCanvasTexture('ps1-spark', 4, 4, (ctx, w, h) => {
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(1, 1, 2, 2);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.fillRect(0, 1, w, 2);
      ctx.fillRect(1, 0, 2, h);
    });
  }

  #buildCanvasTexture(key, width, height, drawFn) {
    if (this.textures.exists(key)) return;
    const canvasTex = this.textures.createCanvas(key, width, height);
    const ctx = canvasTex.getContext();
    drawFn(ctx, width, height);
    canvasTex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    canvasTex.refresh();
  }
}
