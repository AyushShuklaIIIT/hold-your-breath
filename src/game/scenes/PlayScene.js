import * as Phaser from 'phaser';
import { bioState, resetTransientBioState } from '../../bio/bioState.js';
import { HorrorAudio } from '../audio/HorrorAudio.js';
import { gameState, resetGameState } from '../gameState.js';
import {
  CELL_SIZE,
  FACILITY_GRID,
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
  createPathBuffer,
  createRoamNodes,
  findExitDoorConfig,
  findPath,
  findSpawnPoint,
  hasLineOfSight,
  isAlcoveWorldPosition,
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

const OXYGEN_DRAIN_PER_SEC = 12.5; // 100 -> 0 in ~8s
const OXYGEN_RECOVER_PER_SEC = 22.0;
const FORCED_GASP_DURATION = 0.9;
const BLINK_BLACKOUT_DURATION = 0.18;
const STARTUP_GRACE_SECONDS = 3.0;
const BREAKER_HOLD_SECONDS = 2.0;
const BREAKER_INTERACT_RANGE = 2.4;
const EXIT_REACH_RANGE = 2.0;
const CAMERA_PUNCH_DURATION = 0.12;
const EXHALE_GASP_HOLD_THRESHOLD = 2.0;
const POWER_NOTICE_DURATION = 3.0;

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
const STALKER_INVESTIGATE_SPEED = 2.45;
const STALKER_CHASE_SPEED = 3.2;
const STALKER_CAUGHT_DISTANCE = 1.05;

const WALK_BODY_FRAMES = [
  'stalker_walk_0',
  'stalker_walk_1',
  'stalker_walk_0',
  'stalker_walk_2',
];
const WALK_EYE_FRAMES = [
  'stalker_eyes_0',
  'stalker_eyes_1',
  'stalker_eyes_0',
  'stalker_eyes_2',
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
    this.stalkerBody = null;
    this.stalkerEyes = null;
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
    this.stalkerFrameKey = '';
    this.stalkerEyesKey = '';

    this.roamNodes = [];
    this.roamIndex = -1;
    this.activePath = createPathBuffer();
    this.pathCursor = 0;
    this.repathTimer = 0;
    this.lastRetryTime = -1000;

    this.breakers = [];
    this.breakersDone = 0;
    this.activeBreakerIndex = -1;
    this.breakerHoldTimer = 0;
    this.breakerSparks = null;
    this.corridorFixtures = [];
    this.exitDoor = null;
    this.powerNoticeTimer = 0;
    this.breathHoldDurationSec = 0;
    this.cameraPunchTimer = 0;
    this.exhaleGaspTimer = 0;
    this.exhaleGaspCooldown = 0;
    this.peakBpm = null;
    this.totalBlinks = 0;
    this.longestHoldSec = 0;

    // Pre-allocated scratch structs to keep update() allocation-free.
    this.playerSpawn = { x: 0, z: 0 };
    this.stalkerSpawn = { x: 0, z: 0 };
    this.tempPos = { x: 0, z: 0 };
    this.investigateTarget = { x: 0, z: 0 };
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
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerSearchTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.stalkerSawAlcoveEntry = false;
    this.wasHiding = false;
    this.stalkerAnimPhase = 0;
    this.stalkerFrameKey = '';
    this.stalkerEyesKey = '';
    this.roamIndex = -1;
    this.activePath.length = 0;
    this.pathCursor = 0;
    this.repathTimer = 0;
    this.lastRetryTime = -1000;
    this.breakers = [];
    this.breakersDone = 0;
    this.activeBreakerIndex = -1;
    this.breakerHoldTimer = 0;
    this.breakerSparks = null;
    this.corridorFixtures = [];
    this.exitDoor = null;
    this.powerNoticeTimer = 0;
    this.breathHoldDurationSec = 0;
    this.cameraPunchTimer = 0;
    this.exhaleGaspTimer = 0;
    this.exhaleGaspCooldown = 0;
    this.peakBpm = null;
    this.totalBlinks = 0;
    this.longestHoldSec = 0;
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

    if (bioState.mode === 'live' && bioState.pulseBpm > 0) {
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
    this.#updateFlashlightAndFill(time, dt, preStalkerDist);
    this.#updateCorridorFixtures(time);
    this.#updateAntiSpam(dt, time);
    this.#updateOxygenAndFilters(dt);
    this.#updateBlinkMechanic(dt);
    this.#updateObjectiveAndCompass(dt);

    if (gameState.escaped) return;

    const stalkerMoving = this.#updateStalkerAI(dt);
    this.#updateStalkerAnimation(dt, stalkerMoving);
    this.#updateStalkerBillboards();

    const stalkerDist = this.#distanceXZ(
      this.world.camera.x,
      this.world.camera.z,
      this.stalkerPos.x,
      this.stalkerPos.z,
    );

    const silentBreath =
      bioState.isHoldingBreath &&
      this.forcedGaspTimer <= 0 &&
      this.raggedBreathTimer <= 0;
    const hiding = isAlcoveWorldPosition(
      this.world.camera.x,
      this.world.camera.z,
    );

    gameState.oxygen = this.oxygen;
    gameState.stalkerState = this.stalkerState;
    gameState.stalkerDistance = stalkerDist;
    gameState.forcedGaspActive = this.forcedGaspTimer > 0;
    gameState.isHiding = hiding;
    gameState.heardAlert = this.heardAlertTimer > 0 && !silentBreath;
    gameState.raggedBreathAlert = this.raggedBreathTimer > 0;
    gameState.elapsedSeconds = this.elapsedSeconds;
    this.#syncRunStats();

    this.audioInput.mode = bioState.mode;
    this.audioInput.isHoldingBreath = silentBreath;
    this.audioInput.pulseBpm = bioState.pulseBpm;
    this.audioInput.oxygen = this.oxygen;
    this.audioInput.stalkerDistance = stalkerDist;
    this.audioInput.stalkerMoving = stalkerMoving;
    this.audioInput.stalkerState = this.stalkerState;
    this.horrorAudio.update(delta, this.audioInput);

    // Alcove safety: only catch inside an alcove if Stalker saw player enter or player made noise.
    const canCatchInCurrentSpot =
      !hiding || this.stalkerSawAlcoveEntry || !silentBreath;
    if (
      this.graceTimer <= 0 &&
      this.stalkerState === 'CHASE' &&
      stalkerDist <= STALKER_CAUGHT_DISTANCE &&
      canCatchInCurrentSpot
    ) {
      this.#triggerCaught();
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
    this.wasBlinking = false;
    this.lastBlinkCount = 0;
    this.wasHoldingBreath = false;
    this.prevRawHoldState = false;
    this.prevBioMode = bioState.mode;

    this.breathToggleTimes.fill(-9999);
    this.breathToggleHead = 0;
    this.breathToggleCount = 0;

    this.activeBreakerIndex = -1;
    this.breakerHoldTimer = 0;
    this.breakersDone = 0;
    for (let i = 0; i < this.breakers.length; i += 1) {
      const b = this.breakers[i];
      b.activated = false;
      b.flashTimer = 0;
      b.indicator.setTint(0xef4444);
      b.light.setColor(0xef4444).setIntensity(1.4);
    }

    this.breakerSparks?.killAll?.();

    if (this.exitDoor) {
      this.exitDoor.unlocked = false;
      this.exitDoor.statusBar.setTint(0xef4444);
      this.exitDoor.light.setColor(0xef4444).setRadius(6.5).setIntensity(1.6);
    }

    this.stalkerPos.x = this.stalkerSpawn.x;
    this.stalkerPos.z = this.stalkerSpawn.z;
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerSearchTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.stalkerSawAlcoveEntry = false;
    this.wasHiding = false;
    this.stalkerAnimPhase = 0;
    this.investigateTarget.x = this.stalkerSpawn.x;
    this.investigateTarget.z = this.stalkerSpawn.z;
    this.roamIndex = -1;
    this.activePath.length = 0;
    this.pathCursor = 0;
    this.repathTimer = 0;

    this.world.camera.setPosition(
      this.playerSpawn.x,
      EYE_HEIGHT,
      this.playerSpawn.z,
    );
    this.#updateCameraOrientation();
    this.#updateFlashlightAndFill(0, 0, 20);
    this.#assignStalkerTextures('stalker_walk_0', 'stalker_eyes_0');
    this.stalkerBody.setRotation(0);
    this.stalkerEyes.setRotation(0);
    this.#updateStalkerBillboards();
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

    // Floor & ceiling planes (ceiling rotated 180 deg on X so its visible face points down).
    world
      .addPlane(0, 0, 0, WORLD_WIDTH, WORLD_DEPTH, 'corridor_floor')
      .setTextureRepeat(GRID_COLS, GRID_ROWS)
      .setTint(0xc8d0da);
    world
      .addPlane(0, WALL_HEIGHT, 0, WORLD_WIDTH, WORLD_DEPTH, 'grunge_tile')
      .setTextureRepeat(GRID_COLS, GRID_ROWS)
      .setRotation(Math.PI, 0, 0)
      .setTint(0x6e7884);

    // Build walls, pillars, and dark-metal hiding alcoves from the 18x18 grid.
    for (let row = 0; row < GRID_ROWS; row += 1) {
      for (let col = 0; col < GRID_COLS; col += 1) {
        const ch = FACILITY_GRID[row][col];
        if (ch !== '#' && ch !== 'M') continue;

        const wx = cellToWorldX(col);
        const wz = cellToWorldZ(row);
        const isAlcoveWall = ch === 'M';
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
          .setTint(isAlcoveWall ? 0x627080 : 0x8e99a6);
      }
    }

    // Damp dirty_floor patches and dark grime decals across junctions & damp wings.
    const dampPatches = [
      { col: 8, row: 8, size: 2.3, rot: 0.4 },
      { col: 4, row: 5, size: 1.9, rot: 1.8 },
      { col: 13, row: 11, size: 2.0, rot: 2.4 },
      { col: 2, row: 13, size: 1.8, rot: 0.9 },
      { col: 14, row: 4, size: 1.7, rot: 2.1 },
    ];
    for (let i = 0; i < dampPatches.length; i += 1) {
      const dp = dampPatches[i];
      const dx = cellToWorldX(dp.col);
      const dz = cellToWorldZ(dp.row);
      world
        .addDecal(dx, 0, dz, 0, 1, 0, dp.size, 'dirty_floor', null, dp.rot)
        .setTint(0x6c756c);
      world.addDecal(
        dx + 0.18,
        0,
        dz - 0.15,
        0,
        1,
        0,
        dp.size * 0.72,
        'ps1-decal-grime',
        null,
        dp.rot + 0.7,
      );
    }

    // 6 hiding alcove warning decals, damp alcove floors, & dim cyan sanctuary lights.
    const alcoves = createAlcoveLightCoords();
    for (let i = 0; i < alcoves.length; i += 1) {
      const al = alcoves[i];
      world
        .addDecal(al.x, 0, al.z, 0, 1, 0, 1.9, 'dirty_floor', null, i * 0.8)
        .setTint(0x657065);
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
      );
      world.addLight(al.x, WALL_HEIGHT - 0.55, al.z, 4.0, 0x3b667a, 0.9);
    }

    // Emergency corridor point lights + rust_metal fluorescent tube housings.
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
      const alongX = i % 2 === 1;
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
        .setTint(0x64748b);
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
      this.corridorFixtures.push({
        light,
        tubeMesh,
        baseIntensity: 1.3,
        flicker: i === 0 || i === 4,
        seed: i * 1.9 + 0.7,
      });
    }

    // 3 Circuit Breakers mounted onto adjacent walls.
    const breakerConfigs = createBreakerConfigs();
    this.breakers = [];
    for (let i = 0; i < breakerConfigs.length; i += 1) {
      const cfg = breakerConfigs[i];
      const offset = CELL_SIZE * 0.5 - 0.14;
      const bx = cfg.x + cfg.wallDx * offset;
      const bz = cfg.z + cfg.wallDz * offset;
      const mountedXAxis = cfg.wallDx !== 0;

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
        .setTint(0xb0b8c2);

      // Vertical conduit drop feeding the breaker housing cleanly from the ceiling.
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
        .setTint(0x88929e);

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

      const light = world.addLight(
        cfg.x - cfg.wallDx * 0.2,
        1.5,
        cfg.z - cfg.wallDz * 0.2,
        5.5,
        0xef4444,
        1.4,
      );

      this.breakers.push({
        id: cfg.id,
        x: cfg.x,
        z: cfg.z,
        mountX: indX,
        mountZ: indZ,
        col: cfg.col,
        row: cfg.row,
        activated: false,
        flashTimer: 0,
        indicator,
        light,
      });
    }
    gameState.breakersTotal = this.breakers.length;
    gameState.runStats.breakersTotal = this.breakers.length;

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

    // 1 Exit Airlock Door on North bulkhead.
    const exitCfg = findExitDoorConfig();
    const exitOffset = CELL_SIZE * 0.5 - 0.16;
    const ex = exitCfg.x + exitCfg.wallDx * exitOffset;
    const ez = exitCfg.z + exitCfg.wallDz * exitOffset;
    const exitOnX = exitCfg.wallDx !== 0;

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
      .setTint(0xb8c0cc);

    this.#createFacilityClutter(world, alcoves, exitCfg);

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

    const exitLight = world.addLight(
      exitCfg.x - exitCfg.wallDx * 0.2,
      2.2,
      exitCfg.z - exitCfg.wallDz * 0.2,
      6.5,
      0xef4444,
      1.6,
    );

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
    this.world = world;
    world.camera.setPosition(playerSpawn.x, EYE_HEIGHT, playerSpawn.z);
    this.#updateCameraOrientation();

    // Handheld flashlight spot light + soft player fill light synced to camera every frame.
    this.flashlight = world
      .addLight(
        playerSpawn.x,
        EYE_HEIGHT - 0.1,
        playerSpawn.z - 0.15,
        22,
        0xffe4b5,
        4.5,
      )
      .setCone(0.9, 0.55);

    this.playerFillLight = world.addLight(
      playerSpawn.x,
      EYE_HEIGHT,
      playerSpawn.z,
      4.5,
      0x6688aa,
      0.7,
    );

    // Animated Stalker billboards + dynamic roam nodes.
    const stalkerSpawn = findSpawnPoint('S');
    this.stalkerSpawn.x = stalkerSpawn.x;
    this.stalkerSpawn.z = stalkerSpawn.z;
    this.stalkerPos.x = stalkerSpawn.x;
    this.stalkerPos.z = stalkerSpawn.z;
    this.roamNodes = createRoamNodes();
    this.roamIndex = -1;

    this.stalkerBody = world
      .addBillboard(stalkerSpawn.x, 0, stalkerSpawn.z, 'stalker_walk_0')
      .setSize(1.25, 2.35);

    this.stalkerEyes = world
      .addBillboard(stalkerSpawn.x, 0, stalkerSpawn.z, 'stalker_eyes_0')
      .setSize(1.25, 2.35)
      .setLighting(false)
      .setBlendMode('ADD')
      .setGlow(1.0);

    this.stalkerFrameKey = 'stalker_walk_0';
    this.stalkerEyesKey = 'stalker_eyes_0';

    this.#updateFlashlightAndFill(0, 0, 20);
    this.#updateStalkerBillboards();
    this.#updateCompassTelemetry();
  }

  #createFacilityClutter(world, alcoves, exitCfg) {
    // 1. Overhead rust_metal conduit pipes running beneath the 3.2m ceiling (zero floor collision).
    const pipeY = WALL_HEIGHT - 0.13;
    const spanLen = (GRID_COLS - 2) * CELL_SIZE;
    const xPipeRows = [5, 11];
    for (let i = 0; i < xPipeRows.length; i += 1) {
      const pz = cellToWorldZ(xPipeRows[i]) - 0.35;
      world
        .addCylinder(0, pipeY, pz, 0.075, spanLen, 'rust_metal', null, 8)
        .setRotation(0, 0, Math.PI * 0.5)
        .setTextureRepeat(1, 10)
        .setTint(0x9ca3af);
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
        .setTint(0x7c8490);
    }

    const zPipeCols = [4, 13];
    for (let i = 0; i < zPipeCols.length; i += 1) {
      const px = cellToWorldX(zPipeCols[i]) + 0.35;
      world
        .addCylinder(px, pipeY - 0.05, 0, 0.065, spanLen, 'rust_metal', null, 8)
        .setRotation(Math.PI * 0.5, 0, 0)
        .setTextureRepeat(1, 10)
        .setTint(0x9ca3af);
    }

    // 2. Interior pillar baseboard collars & wall pilasters (merged horizontal runs avoid z-fighting).
    for (let row = 3; row <= 14; row += 1) {
      let col = 2;
      while (col <= 15) {
        if (FACILITY_GRID[row][col] !== '#') {
          col += 1;
          continue;
        }
        const startCol = col;
        while (col + 1 <= 15 && FACILITY_GRID[row][col + 1] === '#') {
          col += 1;
        }
        const endCol = col;
        const runCols = endCol - startCol + 1;
        const centerX = (cellToWorldX(startCol) + cellToWorldX(endCol)) * 0.5;
        const wz = cellToWorldZ(row);
        const spanW = runCols * CELL_SIZE + 0.05;

        world
          .addBox(centerX, 0.08, wz, spanW, 0.16, 2.05, 'rust_metal')
          .setTextureRepeat(2 * runCols, 0.25)
          .setTint(0x7d8590);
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
          .setTint(0x707884);

        for (let c = startCol; c <= endCol; c += 1) {
          if ((c === 6 || c === 11) && row % 2 === 0) {
            const wx = cellToWorldX(c);
            world
              .addBox(wx, WALL_HEIGHT * 0.5, wz, 2.04, 3.14, 0.24, 'rust_metal')
              .setTextureRepeat(1, 2)
              .setTint(0x88909c);
            world
              .addBox(wx, WALL_HEIGHT * 0.5, wz, 0.24, 3.14, 2.04, 'rust_metal')
              .setTextureRepeat(1, 2)
              .setTint(0x88909c);
          }
        }
        col += 1;
      }
    }

    // 3. Overhead metal header beams framing each hiding alcove doorway & Exit Airlock.
    for (let i = 0; i < alcoves.length; i += 1) {
      const al = alcoves[i];
      const beamX = (al.x + al.doorX) * 0.5;
      const beamZ = (al.z + al.doorZ) * 0.5;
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
        .setTint(0x7c8694);
    }

    const exitOnX = exitCfg.wallDx !== 0;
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
      .setTint(0x9aa4b2);

    // 4. Two dead broken fluorescent tube housings in outer patrol wings (zero extra lights).
    const deadTubes = [
      { col: 2, row: 2, alongX: true },
      { col: 15, row: 14, alongX: false },
    ];
    for (let i = 0; i < deadTubes.length; i += 1) {
      const dt = deadTubes[i];
      const tx = cellToWorldX(dt.col);
      const tz = cellToWorldZ(dt.row);
      world
        .addBox(
          tx,
          WALL_HEIGHT - 0.03,
          tz,
          dt.alongX ? 1.15 : 0.22,
          0.06,
          dt.alongX ? 0.22 : 1.15,
          'rust_metal',
        )
        .setTint(0x525a66);
      world
        .addBox(
          tx,
          WALL_HEIGHT - 0.075,
          tz,
          dt.alongX ? 0.96 : 0.09,
          0.045,
          dt.alongX ? 0.09 : 0.96,
        )
        .setTint(0x1f2630);
    }
  }

  #updateCorridorFixtures(time) {
    for (let i = 0; i < this.corridorFixtures.length; i += 1) {
      const fx = this.corridorFixtures[i];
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

  #updatePlayerControl(dt) {
    const turnInput =
      (this.keys.LEFT.isDown ? 1 : 0) - (this.keys.RIGHT.isDown ? 1 : 0);
    if (turnInput !== 0) {
      this.yaw += turnInput * KEY_TURN_SPEED * dt;
    }

    this.#updateCameraOrientation();

    const forwardInput =
      (this.keys.W.isDown || this.keys.UP.isDown ? 1 : 0) -
      (this.keys.S.isDown || this.keys.DOWN.isDown ? 1 : 0);
    const rightInput =
      (this.keys.D.isDown ? 1 : 0) - (this.keys.A.isDown ? 1 : 0);

    if (forwardInput === 0 && rightInput === 0) {
      this.world.camera.y = Phaser.Math.Linear(
        this.world.camera.y,
        EYE_HEIGHT,
        0.2,
      );
      return;
    }

    const norm = forwardInput !== 0 && rightInput !== 0 ? Math.SQRT1_2 : 1;
    const step = PLAYER_SPEED * dt * norm;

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
    this.world.camera.x = this.tempPos.x;

    resolveCircleGridCollision(
      this.world.camera.x,
      this.world.camera.z + dz,
      PLAYER_RADIUS,
      this.tempPos,
    );
    this.world.camera.z = this.tempPos.z;

    this.walkPhase += dt * 10.5;
    const silentHold =
      bioState.isHoldingBreath &&
      this.forcedGaspTimer <= 0 &&
      this.raggedBreathTimer <= 0;
    const bobAmp = silentHold ? 0.014 : 0.045;
    this.world.camera.y = EYE_HEIGHT + Math.sin(this.walkPhase) * bobAmp;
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
    this.flashlight.setIntensity(
      Math.max(1.15, baseFlicker + proximityDip + panicDrop),
    );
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
    this.blinkDarkTimer = BLINK_BLACKOUT_DURATION;
    if (this.blinkOverlay) {
      this.blinkOverlay.setVisible(true);
    }
    this.horrorAudio.playBlinkSting();

    if (this.graceTimer > 0) return;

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

    let nearIdx = -1;
    let bestDist = BREAKER_INTERACT_RANGE;
    for (let i = 0; i < this.breakers.length; i += 1) {
      const b = this.breakers[i];
      if (b.activated) continue;
      const d = this.#distanceXZ(cam.x, cam.z, b.x, b.z);
      if (d <= bestDist) {
        bestDist = d;
        nearIdx = i;
      }
    }

    if (nearIdx === -1) {
      this.activeBreakerIndex = -1;
      this.breakerHoldTimer = 0;
      gameState.interactPrompt = '';
      gameState.interactProgress = 0;
    } else {
      if (this.activeBreakerIndex !== nearIdx) {
        this.activeBreakerIndex = nearIdx;
        this.breakerHoldTimer = 0;
      }
      gameState.interactPrompt = 'Hold E to Restore Power';
      if (this.keys.E.isDown) {
        this.breakerHoldTimer += dt;
        gameState.interactProgress = Math.min(
          1,
          this.breakerHoldTimer / BREAKER_HOLD_SECONDS,
        );
        if (this.breakerHoldTimer >= BREAKER_HOLD_SECONDS) {
          this.#activateBreaker(nearIdx);
        }
      } else {
        this.breakerHoldTimer = 0;
        gameState.interactProgress = 0;
      }
    }

    if (this.exitDoor && this.exitDoor.unlocked) {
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
      if (nearIdx === -1 && exitDist <= 3.5) {
        gameState.interactPrompt = 'Exit Airlock Unlocked';
      }
    }

    this.#updateCompassTelemetry();
  }

  #activateBreaker(index) {
    const b = this.breakers[index];
    if (!b || b.activated) return;

    b.activated = true;
    b.flashTimer = 0.35;
    b.indicator.setTint(0x22c55e);
    b.light.setColor(0x22c55e).setIntensity(4.2);
    this.breakerSparks?.explode?.(16, b.mountX, 1.48, b.mountZ);

    this.breakersDone += 1;
    this.activeBreakerIndex = -1;
    this.breakerHoldTimer = 0;
    gameState.breakersDone = this.breakersDone;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;

    this.horrorAudio.playBreakerClank();

    if (this.breakersDone >= this.breakers.length && this.exitDoor) {
      this.exitDoor.unlocked = true;
      this.exitDoor.statusBar.setTint(0x22c55e);
      this.exitDoor.light.setColor(0x22c55e).setRadius(8.5).setIntensity(2.8);
      gameState.exitUnlocked = true;
      this.powerNoticeTimer = POWER_NOTICE_DURATION;
      gameState.powerNotice = 'POWER RESTORED: REACH SECTOR EXIT';
      this.horrorAudio.playPowerSurgeHum();
    }

    // Loud breaker clank draws Stalker to investigate that wing.
    this.heardAlertTimer = 2.4;
    this.investigateTarget.x = b.x;
    this.investigateTarget.z = b.z;
    this.stalkerInvestigateTimer = 7.0;
    if (this.stalkerState !== 'CHASE') {
      this.stalkerState = 'INVESTIGATE';
    }
    this.#computePathTo(b.x, b.z);
  }

  #updateCompassTelemetry() {
    if (!this.world) return;
    const cam = this.world.camera;
    let targetX = this.exitDoor ? this.exitDoor.x : 0;
    let targetZ = this.exitDoor ? this.exitDoor.z : 0;
    let label = 'EXIT AIRLOCK';

    if (!this.exitDoor?.unlocked) {
      let minDist = Infinity;
      for (let i = 0; i < this.breakers.length; i += 1) {
        const b = this.breakers[i];
        if (b.activated) continue;
        const d = this.#distanceXZ(cam.x, cam.z, b.x, b.z);
        if (d < minDist) {
          minDist = d;
          targetX = b.x;
          targetZ = b.z;
          label = `BREAKER ${b.id}`;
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

  #updateStalkerAI(dt) {
    const cam = this.world.camera;
    const px = cam.x;
    const pz = cam.z;
    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    const dist = this.#distanceXZ(px, pz, sx, sz);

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
      return this.#updateRoamPatrol(dt, px, pz);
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

    // Hearing detection: silentBreath silences normal breathing & footsteps, not ragged/forced gasps.
    if (!silentBreath && (loudGasp || loudTalk || flinch)) {
      const alertRange = loudGasp ? 22 : loudTalk ? 16 : 13;
      if (dist <= alertRange) {
        this.heardAlertTimer = 2.0;
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.stalkerInvestigateTimer = 6.5;
        if (hiding) {
          this.stalkerSawAlcoveEntry = true;
        }
        if (loudGasp && dist <= 10 && hasLineOfSight(sx, sz, px, pz)) {
          this.stalkerState = 'CHASE';
          this.stalkerLoseSightTimer = 2.6;
        } else if (this.stalkerState !== 'CHASE') {
          this.stalkerState = 'INVESTIGATE';
        }
        this.#computePathTo(px, pz);
      }
    } else if (!silentBreath && movingNow && !hiding && dist <= 5.5) {
      if (this.stalkerState === 'PATROL' || this.stalkerState === 'SEARCH') {
        this.heardAlertTimer = 1.4;
        this.stalkerState = 'INVESTIGATE';
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.stalkerInvestigateTimer = 4.5;
        this.#computePathTo(px, pz);
      }
    }

    // Visual sight check: separated from hearing.
    let canSeePlayer = false;
    if (hiding && silentBreath) {
      // Alcove safety: undetectable to passing Stalker unless watched entering during CHASE.
      canSeePlayer =
        this.stalkerState === 'CHASE' &&
        this.stalkerSawAlcoveEntry &&
        dist <= 7.0 &&
        hasLineOfSight(sx, sz, px, pz);
    } else if (this.stalkerState === 'CHASE') {
      // Holding breath outside an alcove does NOT break CHASE while Stalker has direct LOS.
      canSeePlayer = dist <= 12.0 && hasLineOfSight(sx, sz, px, pz);
    } else {
      const spotRange = silentBreath ? 4.0 : 9.0;
      canSeePlayer = dist <= spotRange && hasLineOfSight(sx, sz, px, pz);
    }

    if (canSeePlayer) {
      this.stalkerState = 'CHASE';
      this.investigateTarget.x = px;
      this.investigateTarget.z = pz;
      this.stalkerLoseSightTimer = 2.2;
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
        this.stalkerLoseSightTimer -= dt;
        if (this.stalkerLoseSightTimer <= 0) {
          // Transition cleanly to INVESTIGATE toward last known position (never freeze in place).
          this.stalkerState = 'INVESTIGATE';
          this.stalkerInvestigateTimer = 5.0;
          this.#computePathTo(
            this.investigateTarget.x,
            this.investigateTarget.z,
          );
        }
      }
      if (this.stalkerState === 'CHASE') {
        return this.#followActivePath(
          this.investigateTarget.x,
          this.investigateTarget.z,
          STALKER_CHASE_SPEED,
          dt,
        );
      }
    }

    if (this.stalkerState === 'INVESTIGATE') {
      this.stalkerInvestigateTimer -= dt;
      const distToTarget = this.#distanceXZ(
        sx,
        sz,
        this.investigateTarget.x,
        this.investigateTarget.z,
      );
      if (distToTarget < 0.55 || this.stalkerInvestigateTimer <= 0) {
        this.stalkerState = 'SEARCH';
        this.stalkerSearchTimer = 2.8;
        return false;
      }
      return this.#followActivePath(
        this.investigateTarget.x,
        this.investigateTarget.z,
        STALKER_INVESTIGATE_SPEED,
        dt,
      );
    }

    if (this.stalkerState === 'SEARCH') {
      this.stalkerSearchTimer -= dt;
      if (this.stalkerSearchTimer <= 0) {
        this.stalkerSawAlcoveEntry = false;
        this.stalkerState = 'PATROL';
        this.activePath.length = 0;
      }
      return false;
    }

    return this.#updateRoamPatrol(dt, px, pz);
  }

  #updateRoamPatrol(dt, px, pz) {
    if (this.roamNodes.length === 0) return false;

    const pickNextGoal = () => {
      this.roamIndex = pickRoamTargetIndex(
        this.roamNodes,
        this.stalkerPos.x,
        this.stalkerPos.z,
        px,
        pz,
        this.roamIndex,
      );
      const goal = this.roamNodes[this.roamIndex];
      this.#computePathTo(goal.x, goal.z);
    };

    if (this.roamIndex === -1 || this.pathCursor >= this.activePath.length) {
      pickNextGoal();
    }

    let target = this.roamNodes[this.roamIndex];
    const distToGoal = this.#distanceXZ(
      this.stalkerPos.x,
      this.stalkerPos.z,
      target.x,
      target.z,
    );
    if (distToGoal < 0.6) {
      pickNextGoal();
      target = this.roamNodes[this.roamIndex];
    }

    return this.#followActivePath(target.x, target.z, STALKER_PATROL_SPEED, dt);
  }

  #computePathTo(targetX, targetZ) {
    findPath(
      worldToCol(this.stalkerPos.x),
      worldToRow(this.stalkerPos.z),
      worldToCol(targetX),
      worldToRow(targetZ),
      this.activePath,
    );
    this.pathCursor = 0;
  }

  #followActivePath(fallbackX, fallbackZ, speed, dt) {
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
      if (dNode < 0.35 && this.pathCursor + 1 < this.activePath.length) {
        this.pathCursor += 1;
      }
      const curr = this.activePath.cells[this.pathCursor];
      destX = curr.x;
      destZ = curr.z;
    }

    const dx = destX - this.stalkerPos.x;
    const dz = destZ - this.stalkerPos.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len < 1e-4) return false;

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
        0.32
      ) {
        this.pathCursor += 1;
      }
    }

    return true;
  }

  #updateStalkerAnimation(dt, stalkerMoving) {
    if (!this.stalkerBody || !this.stalkerEyes) return;

    let bobY = 0;
    let tiltRad = 0;

    if (this.stalkerState === 'CHASE') {
      this.stalkerAnimPhase += dt * 13.5;
      this.#assignStalkerTextures('stalker_chase_lunge', 'stalker_eyes_chase');
      bobY = Math.abs(Math.sin(this.stalkerAnimPhase)) * 0.11;
      tiltRad = Math.sin(this.stalkerAnimPhase * 0.5) * 0.095;
    } else if (this.stalkerState === 'SEARCH') {
      this.stalkerAnimPhase += dt * 2.4;
      this.#assignStalkerTextures('stalker_walk_0', 'stalker_eyes_0');
      bobY = (Math.sin(this.stalkerAnimPhase) * 0.5 + 0.5) * 0.05;
      tiltRad = Math.sin(this.stalkerAnimPhase) * 0.065;
    } else if (stalkerMoving) {
      const rate = this.stalkerState === 'INVESTIGATE' ? 8.0 : 5.4;
      this.stalkerAnimPhase += dt * rate;
      const frameIdx =
        Math.floor(this.stalkerAnimPhase * 0.65) % WALK_BODY_FRAMES.length;
      this.#assignStalkerTextures(
        WALK_BODY_FRAMES[frameIdx],
        WALK_EYE_FRAMES[frameIdx],
      );
      bobY = Math.abs(Math.sin(this.stalkerAnimPhase)) * 0.075;
      tiltRad = Math.sin(this.stalkerAnimPhase * 0.5) * 0.045;
    } else {
      this.#assignStalkerTextures('stalker_walk_0', 'stalker_eyes_0');
    }

    this.stalkerBody.y = bobY;
    this.stalkerEyes.y = bobY;
    this.stalkerBody.setRotation(tiltRad);
    this.stalkerEyes.setRotation(tiltRad);
  }

  #assignStalkerTextures(bodyKey, eyesKey) {
    if (this.stalkerFrameKey !== bodyKey) {
      this.stalkerFrameKey = bodyKey;
      this.stalkerBody.setTexture(bodyKey);
    }
    if (this.stalkerEyesKey !== eyesKey) {
      this.stalkerEyesKey = eyesKey;
      this.stalkerEyes.setTexture(eyesKey);
    }
  }

  #updateStalkerBillboards() {
    if (!this.stalkerBody || !this.stalkerEyes || !this.world) return;

    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    this.stalkerBody.setPosition(sx, this.stalkerBody.y, sz);

    // Offset glowing eyes slightly toward camera to avoid billboard plane z-fighting.
    const dx = this.world.camera.x - sx;
    const dz = this.world.camera.z - sz;
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    const eyeOffset = 0.035;
    this.stalkerEyes.setPosition(
      sx + (dx / len) * eyeOffset,
      this.stalkerEyes.y,
      sz + (dz / len) * eyeOffset,
    );
  }

  #syncRunStats() {
    gameState.runStats.durationSec = this.elapsedSeconds;
    gameState.runStats.breakersRestored = this.breakersDone;
    gameState.runStats.breakersTotal = this.breakers.length;
    gameState.runStats.peakBpm = this.peakBpm;
    gameState.runStats.totalBlinks = this.totalBlinks;
    gameState.runStats.longestHoldSec = this.longestHoldSec;
  }

  #triggerCaught() {
    this.#syncRunStats();
    gameState.caught = true;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;
    gameState.powerNotice = '';
    this.powerNoticeTimer = 0;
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
    this.horrorAudio.playCaughtSting();
    this.#releasePointerLock();
    this.game?.events?.emit('run-ended');
  }

  #triggerEscaped() {
    this.#syncRunStats();
    gameState.escaped = true;
    gameState.elapsedSeconds = this.elapsedSeconds;
    gameState.interactPrompt = '';
    gameState.interactProgress = 0;
    gameState.powerNotice = '';
    this.powerNoticeTimer = 0;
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
    if (gameState.paused || gameState.caught || gameState.escaped) return;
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
      gameState.caught ||
      gameState.escaped ||
      !this.hasWebGL
    )
      return;

    const canvas = this.game?.canvas;
    const isLocked =
      pointer.locked ||
      Boolean(canvas && document.pointerLockElement === canvas);

    if (isLocked) {
      const mx = Phaser.Math.Clamp(pointer.movementX || 0, -60, 60);
      const my = Phaser.Math.Clamp(pointer.movementY || 0, -60, 60);
      this.yaw -= mx * MOUSE_SENSITIVITY;
      this.pitch = Phaser.Math.Clamp(
        this.pitch - my * MOUSE_SENSITIVITY,
        -MAX_PITCH,
        MAX_PITCH,
      );
      return;
    }

    if (pointer.isDown) {
      const dx = Phaser.Math.Clamp(pointer.x - pointer.prevPosition.x, -60, 60);
      const dy = Phaser.Math.Clamp(pointer.y - pointer.prevPosition.y, -60, 60);
      this.yaw -= dx * MOUSE_SENSITIVITY * 1.4;
      this.pitch = Phaser.Math.Clamp(
        this.pitch - dy * MOUSE_SENSITIVITY * 1.4,
        -MAX_PITCH,
        MAX_PITCH,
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

    if (this.world && this.world.camera) {
      this.world.destroy();
    }

    this.horrorAudio?.destroy();
    this.horrorAudio = null;
    this.world = null;
    this.flashlight = null;
    this.playerFillLight = null;
    this.stalkerBody = null;
    this.stalkerEyes = null;
    this.vignetteFilter = null;
    this.blurFilter = null;
    this.blinkOverlay = null;
    this.caughtFlashOverlay = null;
    this.keys = null;
    this.roamNodes = [];
    this.breakers = [];
    this.corridorFixtures = [];
    this.exitDoor = null;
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

    this.#buildCanvasTexture('ps1-spark', 4, 4, (ctx, w, h) => {
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(1, 1, 2, 2);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.fillRect(0, 1, w, 2);
      ctx.fillRect(1, 0, 2, h);
    });

    this.#buildStalkerFrames();
  }

  #buildStalkerFrames() {
    this.#drawStalkerFrame('stalker_walk_0', 'stalker_eyes_0', {
      headX: 32,
      headY: 22,
      leftArmY: 42,
      rightArmY: 42,
      leftArmSpread: 0,
      rightArmSpread: 0,
      leftLegY: 90,
      rightLegY: 90,
      leftLegHeight: 38,
      rightLegHeight: 38,
      lunge: false,
    });

    this.#drawStalkerFrame('stalker_walk_1', 'stalker_eyes_1', {
      headX: 30,
      headY: 21,
      leftArmY: 44,
      rightArmY: 36,
      leftArmSpread: -3,
      rightArmSpread: 4,
      leftLegY: 88,
      rightLegY: 92,
      leftLegHeight: 40,
      rightLegHeight: 32,
      lunge: false,
    });

    this.#drawStalkerFrame('stalker_walk_2', 'stalker_eyes_2', {
      headX: 34,
      headY: 21,
      leftArmY: 36,
      rightArmY: 44,
      leftArmSpread: 4,
      rightArmSpread: -3,
      leftLegY: 92,
      rightLegY: 88,
      leftLegHeight: 32,
      rightLegHeight: 40,
      lunge: false,
    });

    this.#drawStalkerFrame('stalker_chase_lunge', 'stalker_eyes_chase', {
      headX: 32,
      headY: 25,
      leftArmY: 30,
      rightArmY: 30,
      leftArmSpread: 7,
      rightArmSpread: 7,
      leftLegY: 88,
      rightLegY: 88,
      leftLegHeight: 40,
      rightLegHeight: 40,
      lunge: true,
    });
  }

  #drawStalkerFrame(bodyKey, eyesKey, pose) {
    this.#buildCanvasTexture(bodyKey, 64, 128, (ctx) => {
      ctx.clearRect(0, 0, 64, 128);

      // Head
      ctx.fillStyle = '#8b95a5';
      ctx.beginPath();
      ctx.ellipse(
        pose.headX,
        pose.headY,
        pose.lunge ? 11 : 10,
        14,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      // Sunken eye sockets & gaping jaw
      ctx.fillStyle = '#1f242e';
      ctx.fillRect(pose.headX - 8, pose.headY - 4, 6, 5);
      ctx.fillRect(pose.headX + 2, pose.headY - 4, 6, 5);
      ctx.fillRect(pose.headX - 4, pose.headY + 5, 8, pose.lunge ? 8 : 4);

      // Hunched gaunt torso
      ctx.fillStyle = '#737d8c';
      ctx.beginPath();
      ctx.moveTo(pose.headX - 18, 40);
      ctx.lineTo(pose.headX + 18, 40);
      ctx.lineTo(pose.headX + 10, 92);
      ctx.lineTo(pose.headX - 10, 92);
      ctx.closePath();
      ctx.fill();

      // Long gaunt arms with outstretched claws on lunge
      ctx.fillStyle = '#8590a0';
      const lx = pose.headX - 22 - pose.leftArmSpread;
      const rx = pose.headX + 16 + pose.rightArmSpread;
      ctx.fillRect(lx, pose.leftArmY, 6, pose.lunge ? 50 : 60);
      ctx.fillRect(rx, pose.rightArmY, 6, pose.lunge ? 50 : 60);
      if (pose.lunge) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(lx - 2, pose.leftArmY - 6, 2, 10);
        ctx.fillRect(lx + 2, pose.leftArmY - 8, 2, 10);
        ctx.fillRect(rx + 2, pose.rightArmY - 8, 2, 10);
        ctx.fillRect(rx + 6, pose.rightArmY - 6, 2, 10);
      }

      // Striding legs
      ctx.fillStyle = '#788291';
      ctx.fillRect(pose.headX - 11, pose.leftLegY, 8, pose.leftLegHeight);
      ctx.fillRect(pose.headX + 3, pose.rightLegY, 8, pose.rightLegHeight);

      // Pale skeletal rib highlights
      ctx.fillStyle = '#c4cdd9';
      ctx.fillRect(pose.headX - 7, 47, 14, 3);
      ctx.fillRect(pose.headX - 6, 54, 12, 3);
      ctx.fillRect(pose.headX - 5, 61, 10, 3);
      ctx.fillRect(pose.headX - 4, 68, 8, 3);
    });

    this.#buildCanvasTexture(eyesKey, 64, 128, (ctx) => {
      ctx.clearRect(0, 0, 64, 128);
      const radius = pose.lunge ? 9 : 7;
      const drawEye = (ex, ey) => {
        const g = ctx.createRadialGradient(ex, ey, 1, ex, ey, radius);
        g.addColorStop(0, 'rgba(255, 235, 235, 1)');
        g.addColorStop(0.35, 'rgba(255, 45, 65, 0.95)');
        g.addColorStop(1, 'rgba(255, 0, 30, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(ex - radius, ey - radius, radius * 2, radius * 2);
      };
      drawEye(pose.headX - 5, pose.headY - 1);
      drawEye(pose.headX + 5, pose.headY - 1);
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
