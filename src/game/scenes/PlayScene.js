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
  createCorridorLightCoords,
  createPatrolWaypoints,
  findNextStepToward,
  findSpawnPoint,
  hasLineOfSight,
  isAlcoveWorldPosition,
  resolveCircleGridCollision,
} from '../map/FacilityMap.js';

const EYE_HEIGHT = 1.65;
const PLAYER_RADIUS = 0.42;
const PLAYER_SPEED = 3.5;
const KEY_TURN_SPEED = 2.1;
const MOUSE_SENSITIVITY = 0.0026;
const MAX_PITCH = 1.15;

const OXYGEN_DRAIN_PER_SEC = 12.5; // 100 -> 0 in ~8s
const OXYGEN_RECOVER_PER_SEC = 22.0;
const FORCED_GASP_DURATION = 0.9;
const BLINK_BLACKOUT_DURATION = 0.18;
const STARTUP_GRACE_SECONDS = 3.0;

const STALKER_PATROL_SPEED = 1.65;
const STALKER_INVESTIGATE_SPEED = 2.35;
const STALKER_CHASE_SPEED = 3.15;
const STALKER_CAUGHT_DISTANCE = 1.05;

/**
 * First-person PS1 stealth-horror scene built with Phaser 4.3 World3D,
 * driven passively by bioState and HorrorAudio.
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

    this.graceTimer = STARTUP_GRACE_SECONDS;
    this.oxygen = 100;
    this.forcedGaspTimer = 0;
    this.forcedGaspCooldown = 0;
    this.blinkDarkTimer = 0;
    this.heardAlertTimer = 0;
    this.silentEscapeTimer = 0;
    this.wasBlinking = false;
    this.wasHoldingBreath = false;

    this.stalkerPos = { x: 0, z: 0 };
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.patrolWaypoints = [];
    this.patrolIndex = 0;
    this.lastRetryTime = -1000;

    // Pre-allocated scratch structs to keep update() allocation-free.
    this.playerSpawn = { x: 0, z: 0 };
    this.stalkerSpawn = { x: 0, z: 0 };
    this.tempPos = { x: 0, z: 0 };
    this.tempStep = { x: 0, z: 0 };
    this.investigateTarget = { x: 0, z: 0 };
    this.forwardVec = { x: 0, y: 0, z: -1 };
    this.audioInput = {
      isHoldingBreath: false,
      pulseBpm: 75,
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
    this.graceTimer = STARTUP_GRACE_SECONDS;
    this.oxygen = 100;
    this.forcedGaspTimer = 0;
    this.forcedGaspCooldown = 0;
    this.blinkDarkTimer = 0;
    this.heardAlertTimer = 0;
    this.silentEscapeTimer = 0;
    this.wasBlinking = false;
    this.wasHoldingBreath = false;
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.patrolIndex = 0;
    this.lastRetryTime = -1000;
  }

  create() {
    const { width, height } = this.scale;
    this.hasWebGL = this.renderer.type === Phaser.WEBGL;

    this.#ensureProceduralTextures();
    this.horrorAudio = new HorrorAudio();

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

    // Capture movement, fallback turning, and retry only; keep Space/B/M/T/F free for MockBioProvider.
    this.keys = this.input.keyboard.addKeys('W,A,S,D,Q,E,UP,DOWN,LEFT,RIGHT,R');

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

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.#onShutdown, this);
  }

  update(time, delta) {
    if (!this.hasWebGL || !this.world || !this.keys) return;

    const dt = Math.min(delta, 50) * 0.001;

    if (gameState.caught) {
      if (
        Phaser.Input.Keyboard.JustDown(this.keys.R) &&
        time - this.lastRetryTime >= 300
      ) {
        this.lastRetryTime = time;
        this.resetRun();
      }
      return;
    }

    if (this.graceTimer > 0) {
      this.graceTimer = Math.max(0, this.graceTimer - dt);
    }
    if (this.heardAlertTimer > 0) {
      this.heardAlertTimer = Math.max(0, this.heardAlertTimer - dt);
    }

    this.#updatePlayerControl(dt);
    this.#updateFlashlightAndFill(time, dt);
    this.#updateOxygenAndFilters(dt);
    this.#updateBlinkMechanic(dt);
    const stalkerMoving = this.#updateStalkerAI(dt);
    this.#updateStalkerBillboards();

    const stalkerDist = this.#distanceXZ(
      this.world.camera.x,
      this.world.camera.z,
      this.stalkerPos.x,
      this.stalkerPos.z,
    );

    const silentBreath = bioState.isHoldingBreath && this.forcedGaspTimer <= 0;
    gameState.oxygen = this.oxygen;
    gameState.stalkerState = this.stalkerState;
    gameState.stalkerDistance = stalkerDist;
    gameState.forcedGaspActive = this.forcedGaspTimer > 0;
    gameState.isHiding = isAlcoveWorldPosition(
      this.world.camera.x,
      this.world.camera.z,
    );
    gameState.heardAlert = this.heardAlertTimer > 0 && !silentBreath;

    this.audioInput.isHoldingBreath = silentBreath;
    this.audioInput.pulseBpm = bioState.pulseBpm;
    this.audioInput.stalkerDistance = stalkerDist;
    this.audioInput.stalkerMoving = stalkerMoving;
    this.audioInput.stalkerState = this.stalkerState;
    this.horrorAudio.update(delta, this.audioInput);

    if (
      this.graceTimer <= 0 &&
      this.stalkerState === 'CHASE' &&
      stalkerDist <= STALKER_CAUGHT_DISTANCE
    ) {
      this.#triggerCaught();
    }
  }

  /** Reset player, Stalker, overlays, filters, and audio in-place without tearing down World3D. */
  resetRun() {
    if (!this.world) return;

    const wasLocked = Boolean(this.input.mouse && this.input.mouse.locked);
    resetGameState();
    gameState.pointerLocked = wasLocked;
    resetTransientBioState();

    this.yaw = 0;
    this.pitch = 0;
    this.walkPhase = 0;
    this.flickerPhase = 0;
    this.graceTimer = STARTUP_GRACE_SECONDS;
    this.oxygen = 100;
    this.forcedGaspTimer = 0;
    this.forcedGaspCooldown = 0;
    this.blinkDarkTimer = 0;
    this.heardAlertTimer = 0;
    this.silentEscapeTimer = 0;
    this.wasBlinking = false;
    this.wasHoldingBreath = false;

    this.stalkerPos.x = this.stalkerSpawn.x;
    this.stalkerPos.z = this.stalkerSpawn.z;
    this.stalkerState = 'PATROL';
    this.stalkerInvestigateTimer = 0;
    this.stalkerLoseSightTimer = 0;
    this.patrolIndex = 0;
    this.investigateTarget.x = this.stalkerSpawn.x;
    this.investigateTarget.z = this.stalkerSpawn.z;

    this.world.camera.setPosition(
      this.playerSpawn.x,
      EYE_HEIGHT,
      this.playerSpawn.z,
    );
    this.#updateCameraOrientation();
    this.#updateFlashlightAndFill(0, 0);
    this.#updateStalkerBillboards();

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
  }

  #createWorld3D(width, height) {
    const world = this.add.world3D(width / 2, height / 2, width, height);
    world.setBackgroundColor(0x060910);
    world.setAmbientColor(0x222a3a);
    world.setFog(0x060910, 4, 20);
    world.setGlow(2.0, 1.2, 0.25);

    // Generous near plane avoids depth-buffer z-fighting on corridor walls and decals.
    world.camera.setPerspective(62, 0.18, 45);

    // Floor & ceiling planes (ceiling rotated 180 deg on X so its visible face points down).
    world
      .addPlane(0, 0, 0, WORLD_WIDTH, WORLD_DEPTH, 'ps1-floor')
      .setTextureRepeat(GRID_COLS, GRID_ROWS);
    world
      .addPlane(0, WALL_HEIGHT, 0, WORLD_WIDTH, WORLD_DEPTH, 'ps1-ceiling')
      .setTextureRepeat(GRID_COLS, GRID_ROWS)
      .setRotation(Math.PI, 0, 0);

    // Build walls, pillars, and dark-metal hiding alcoves from the 2D grid.
    for (let row = 0; row < GRID_ROWS; row += 1) {
      for (let col = 0; col < GRID_COLS; col += 1) {
        const ch = FACILITY_GRID[row][col];
        if (ch !== '#' && ch !== 'M') continue;

        const wx = cellToWorldX(col);
        const wz = cellToWorldZ(row);
        const textureKey = ch === 'M' ? 'ps1-metal' : 'ps1-wall';
        world.addBox(
          wx,
          WALL_HEIGHT * 0.5,
          wz,
          CELL_SIZE,
          WALL_HEIGHT,
          CELL_SIZE,
          textureKey,
        );
      }
    }

    // Grime & alcove warning decals on the floor (normalY = 1).
    world.addDecal(
      cellToWorldX(7),
      0,
      cellToWorldZ(7),
      0,
      1,
      0,
      1.8,
      'ps1-decal-grime',
      null,
      0.4,
    );
    world.addDecal(
      cellToWorldX(5),
      0,
      cellToWorldZ(3),
      0,
      1,
      0,
      1.5,
      'ps1-decal-grime',
      null,
      1.9,
    );
    world.addDecal(
      cellToWorldX(10),
      0,
      cellToWorldZ(11),
      0,
      1,
      0,
      1.6,
      'ps1-decal-grime',
      null,
      2.5,
    );
    world.addDecal(
      cellToWorldX(7),
      0,
      cellToWorldZ(2),
      0,
      1,
      0,
      1.6,
      'ps1-decal-warning',
      null,
      0,
    );
    world.addDecal(
      cellToWorldX(2),
      0,
      cellToWorldZ(7),
      0,
      1,
      0,
      1.6,
      'ps1-decal-warning',
      null,
      Math.PI * 0.5,
    );
    world.addDecal(
      cellToWorldX(12),
      0,
      cellToWorldZ(7),
      0,
      1,
      0,
      1.6,
      'ps1-decal-warning',
      null,
      Math.PI * 0.5,
    );

    // 4 dim emergency corridor point lights + unlit ceiling bulb markers.
    const corridorLights = createCorridorLightCoords();
    for (let i = 0; i < corridorLights.length; i += 1) {
      const cl = corridorLights[i];
      world.addLight(cl.x, WALL_HEIGHT - 0.35, cl.z, 8, cl.color, 1.4);
      world
        .addBox(cl.x, WALL_HEIGHT - 0.06, cl.z, 0.28, 0.08, 0.28)
        .setTint(cl.color)
        .setLighting(false)
        .setGlow(0.8);
    }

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

    // Stalker billboards: pale gaunt silhouette body + unlit additive glowing eyes with bloom.
    const stalkerSpawn = findSpawnPoint('S');
    this.stalkerSpawn.x = stalkerSpawn.x;
    this.stalkerSpawn.z = stalkerSpawn.z;
    this.stalkerPos.x = stalkerSpawn.x;
    this.stalkerPos.z = stalkerSpawn.z;
    this.patrolWaypoints = createPatrolWaypoints();
    this.patrolIndex = 0;

    this.stalkerBody = world
      .addBillboard(stalkerSpawn.x, 0, stalkerSpawn.z, 'stalker-body')
      .setSize(1.25, 2.35);

    this.stalkerEyes = world
      .addBillboard(stalkerSpawn.x, 0, stalkerSpawn.z, 'stalker-eyes')
      .setSize(1.25, 2.35)
      .setLighting(false)
      .setBlendMode('ADD')
      .setGlow(1.0);

    this.#updateFlashlightAndFill(0, 0);
    this.#updateStalkerBillboards();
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
    const cosPitch = Math.cos(this.pitch);
    const fwdX = -Math.sin(this.yaw) * cosPitch;
    const fwdY = Math.sin(this.pitch);
    const fwdZ = -Math.cos(this.yaw) * cosPitch;

    this.forwardVec.x = fwdX;
    this.forwardVec.y = fwdY;
    this.forwardVec.z = fwdZ;

    cam.lookAt(cam.x + fwdX * 10, cam.y + fwdY * 10, cam.z + fwdZ * 10);
  }

  #updatePlayerControl(dt) {
    const turnInput =
      (this.keys.Q.isDown || this.keys.LEFT.isDown ? 1 : 0) -
      (this.keys.E.isDown || this.keys.RIGHT.isDown ? 1 : 0);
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

    // Horizontal forward and right basis derived from the same yaw as forwardVec.
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);

    const dx = (fx * forwardInput + rx * rightInput) * step;
    const dz = (fz * forwardInput + rz * rightInput) * step;

    // Resolve X and Z independently for smooth sliding along corridor walls.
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
    this.world.camera.y = EYE_HEIGHT + Math.sin(this.walkPhase) * 0.045;
  }

  #updateFlashlightAndFill(time, dt) {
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

    // Offset flashlight slightly forward and right so it never clips inside a wall behind the camera.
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
    const panicDrop =
      this.stalkerState === 'CHASE' && Math.sin(time * 0.07) > 0.88 ? -1.1 : 0;
    this.flashlight.setIntensity(Math.max(2.0, baseFlicker + panicDrop));
  }

  #updateOxygenAndFilters(dt) {
    if (this.forcedGaspTimer > 0) {
      this.forcedGaspTimer = Math.max(0, this.forcedGaspTimer - dt);
    }
    if (this.forcedGaspCooldown > 0) {
      this.forcedGaspCooldown = Math.max(0, this.forcedGaspCooldown - dt);
    }

    const holding = bioState.isHoldingBreath && this.forcedGaspTimer <= 0;
    if (holding) {
      this.oxygen = Math.max(0, this.oxygen - OXYGEN_DRAIN_PER_SEC * dt);
      if (this.oxygen <= 0 && this.forcedGaspCooldown <= 0) {
        this.forcedGaspTimer = FORCED_GASP_DURATION;
        this.forcedGaspCooldown = 2.0;
        this.heardAlertTimer = 2.2;
        this.horrorAudio.playGasp();
      }
    } else {
      this.oxygen = Math.min(100, this.oxygen + OXYGEN_RECOVER_PER_SEC * dt);
    }

    if (
      this.wasHoldingBreath &&
      !bioState.isHoldingBreath &&
      bioState.breathMotion > 0.8
    ) {
      this.heardAlertTimer = 2.0;
      this.horrorAudio.playGasp();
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

    const blinkRising = bioState.isBlinking && !this.wasBlinking;
    this.wasBlinking = bioState.isBlinking;

    if (!blinkRising) return;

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
      const lungeDist = Math.min(2.0, dist - 1.45);
      findNextStepToward(
        this.stalkerPos.x,
        this.stalkerPos.z,
        cam.x,
        cam.z,
        this.tempStep,
      );
      const stepDx = this.tempStep.x - this.stalkerPos.x;
      const stepDz = this.tempStep.z - this.stalkerPos.z;
      const stepLen = Math.sqrt(stepDx * stepDx + stepDz * stepDz);
      if (stepLen > 1e-4) {
        const move = Math.min(lungeDist, stepLen);
        this.stalkerPos.x += (stepDx / stepLen) * move;
        this.stalkerPos.z += (stepDz / stepLen) * move;
        resolveCircleGridCollision(
          this.stalkerPos.x,
          this.stalkerPos.z,
          0.4,
          this.tempPos,
        );
        this.stalkerPos.x = this.tempPos.x;
        this.stalkerPos.z = this.tempPos.z;
      }
    }
  }

  #updateStalkerAI(dt) {
    const cam = this.world.camera;
    const px = cam.x;
    const pz = cam.z;
    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    const dist = this.#distanceXZ(px, pz, sx, sz);

    const silentBreath = bioState.isHoldingBreath && this.forcedGaspTimer <= 0;
    const hiding = isAlcoveWorldPosition(px, pz);

    // During startup grace period, Stalker peacefully patrols far from spawn.
    if (this.graceTimer > 0) {
      this.stalkerState = 'PATROL';
      return this.#patrolNextWaypoint(dt);
    }

    const loudGasp = this.forcedGaspTimer > 0 || bioState.breathMotion > 0.8;
    const loudTalk = bioState.isTalking;
    const flinch = bioState.excessiveMotion;

    const movingNow =
      this.keys.W.isDown ||
      this.keys.A.isDown ||
      this.keys.S.isDown ||
      this.keys.D.isDown ||
      this.keys.UP.isDown ||
      this.keys.DOWN.isDown;

    // Hearing is completely silenced while holding breath (unless forced gasp occurs).
    if (!silentBreath && (loudGasp || loudTalk || flinch)) {
      const alertRange = loudGasp ? 18 : loudTalk ? 14 : 12;
      if (dist <= alertRange) {
        this.heardAlertTimer = 2.0;
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.stalkerInvestigateTimer = 5.0;
        if (loudGasp && dist <= 9.5) {
          this.stalkerState = 'CHASE';
          this.stalkerLoseSightTimer = 2.5;
        } else if (this.stalkerState !== 'CHASE') {
          this.stalkerState = 'INVESTIGATE';
        }
      }
    } else if (!silentBreath && movingNow && !hiding && dist <= 5.0) {
      if (this.stalkerState === 'PATROL') {
        this.heardAlertTimer = 1.4;
        this.stalkerState = 'INVESTIGATE';
        this.investigateTarget.x = px;
        this.investigateTarget.z = pz;
        this.stalkerInvestigateTimer = 3.5;
      }
    }

    // Visual sight check: undetectable inside alcove while holding breath; drastically reduced in open corridor.
    const sightRange = silentBreath ? (hiding ? 0 : 2.8) : hiding ? 3.5 : 6.0;
    const canSeePlayer =
      sightRange > 0 && dist <= sightRange && hasLineOfSight(sx, sz, px, pz);

    // Holding breath in open corridor only triggers CHASE if you are dangerously close (<= 2.8m) in LOS;
    // otherwise holding breath lets you break trail or evade!
    if (canSeePlayer) {
      this.stalkerState = 'CHASE';
      this.investigateTarget.x = px;
      this.investigateTarget.z = pz;
      this.stalkerLoseSightTimer = silentBreath ? 1.0 : 2.5;
      this.silentEscapeTimer = 0;
    }

    if (this.stalkerState === 'CHASE') {
      if (silentBreath && (hiding || dist > 3.2)) {
        // Holding breath breaks pursuit quickly when not right in front of it.
        this.stalkerLoseSightTimer -= dt * 1.8;
      } else if (!canSeePlayer) {
        this.stalkerLoseSightTimer -= dt;
      }

      if (this.stalkerLoseSightTimer <= 0) {
        this.stalkerState = 'INVESTIGATE';
        this.stalkerInvestigateTimer = 2.5;
        this.silentEscapeTimer = 0;
      } else {
        return this.#moveStalkerToward(
          this.investigateTarget.x,
          this.investigateTarget.z,
          STALKER_CHASE_SPEED,
          dt,
        );
      }
    }

    if (this.stalkerState === 'INVESTIGATE') {
      if (silentBreath && dist > 3.0) {
        // Player held breath before Stalker closed in: Stalker pauses, loses trail after ~2s, and leaves.
        this.silentEscapeTimer += dt;
        if (this.silentEscapeTimer >= 2.0) {
          this.#advancePatrolAwayFrom(px, pz);
          this.stalkerState = 'PATROL';
        }
        return false;
      }

      this.silentEscapeTimer = 0;
      this.stalkerInvestigateTimer -= dt;
      const distToTarget = this.#distanceXZ(
        sx,
        sz,
        this.investigateTarget.x,
        this.investigateTarget.z,
      );
      if (distToTarget < 0.5 || this.stalkerInvestigateTimer <= 0) {
        this.#advancePatrolAwayFrom(px, pz);
        this.stalkerState = 'PATROL';
        return false;
      }
      return this.#moveStalkerToward(
        this.investigateTarget.x,
        this.investigateTarget.z,
        STALKER_INVESTIGATE_SPEED,
        dt,
      );
    }

    return this.#patrolNextWaypoint(dt);
  }

  #patrolNextWaypoint(dt) {
    const waypoint = this.patrolWaypoints[this.patrolIndex];
    if (!waypoint) return false;

    const distToWp = this.#distanceXZ(
      this.stalkerPos.x,
      this.stalkerPos.z,
      waypoint.x,
      waypoint.z,
    );
    if (distToWp < 0.5) {
      this.patrolIndex = (this.patrolIndex + 1) % this.patrolWaypoints.length;
      return true;
    }
    return this.#moveStalkerToward(
      waypoint.x,
      waypoint.z,
      STALKER_PATROL_SPEED,
      dt,
    );
  }

  #advancePatrolAwayFrom(px, pz) {
    let bestIdx = this.patrolIndex;
    let bestDist = -1;
    for (let i = 0; i < this.patrolWaypoints.length; i += 1) {
      const wp = this.patrolWaypoints[i];
      const d = this.#distanceXZ(px, pz, wp.x, wp.z);
      if (d > bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    this.patrolIndex = bestIdx;
  }

  #moveStalkerToward(targetX, targetZ, speed, dt) {
    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    findNextStepToward(sx, sz, targetX, targetZ, this.tempStep);

    const dx = this.tempStep.x - sx;
    const dz = this.tempStep.z - sz;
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
    return true;
  }

  #updateStalkerBillboards() {
    if (!this.stalkerBody || !this.stalkerEyes || !this.world) return;

    const sx = this.stalkerPos.x;
    const sz = this.stalkerPos.z;
    this.stalkerBody.setPosition(sx, 0, sz);

    // Offset glowing eyes slightly toward camera to avoid billboard plane z-fighting.
    const dx = this.world.camera.x - sx;
    const dz = this.world.camera.z - sz;
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    const eyeOffset = 0.035;
    this.stalkerEyes.setPosition(
      sx + (dx / len) * eyeOffset,
      0,
      sz + (dz / len) * eyeOffset,
    );
  }

  #triggerCaught() {
    gameState.caught = true;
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
    this.horrorAudio.playCaughtSting();
    if (this.input.mouse && this.input.mouse.locked) {
      this.input.mouse.releasePointerLock();
    }
  }

  #unlockAudio() {
    this.horrorAudio?.unlock();
  }

  #onPointerUp() {
    this.#unlockAudio();
    if (gameState.caught) return;
    if (this.input.mouse && !this.input.mouse.locked) {
      this.input.mouse.requestPointerLock();
    }
  }

  #onPointerMove(pointer) {
    if (gameState.caught || !this.hasWebGL) return;

    if (pointer.locked) {
      this.yaw -= pointer.movementX * MOUSE_SENSITIVITY;
      this.pitch = Phaser.Math.Clamp(
        this.pitch - pointer.movementY * MOUSE_SENSITIVITY,
        -MAX_PITCH,
        MAX_PITCH,
      );
      return;
    }

    // Drag-to-look fallback when Pointer Lock is not engaged.
    if (pointer.isDown) {
      const dx = pointer.x - pointer.prevPosition.x;
      const dy = pointer.y - pointer.prevPosition.y;
      this.yaw -= dx * MOUSE_SENSITIVITY * 1.4;
      this.pitch = Phaser.Math.Clamp(
        this.pitch - dy * MOUSE_SENSITIVITY * 1.4,
        -MAX_PITCH,
        MAX_PITCH,
      );
    }
  }

  #onPointerLockChange(_event, isLocked) {
    gameState.pointerLocked = Boolean(isLocked);
  }

  #onShutdown() {
    this.input.off(Phaser.Input.Events.POINTER_UP, this.#onPointerUp, this);
    this.input.off(Phaser.Input.Events.POINTER_MOVE, this.#onPointerMove, this);
    this.input.keyboard?.off(
      Phaser.Input.Keyboard.Events.ANY_KEY_DOWN,
      this.#unlockAudio,
      this,
    );
    this.input.keyboard?.removeCapture('W,A,S,D,Q,E,UP,DOWN,LEFT,RIGHT,R');
    this.input.manager.events.off(
      Phaser.Input.Events.POINTERLOCK_CHANGE,
      this.#onPointerLockChange,
      this,
    );

    if (this.input.mouse && this.input.mouse.locked) {
      this.input.mouse.releasePointerLock();
    }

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
    this.patrolWaypoints = [];
  }

  #distanceXZ(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    return Math.sqrt(dx * dx + dz * dz);
  }

  #ensureProceduralTextures() {
    this.#buildCanvasTexture('ps1-wall', 64, 64, (ctx, w, h) => {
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

    this.#buildCanvasTexture('ps1-metal', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#314054';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 4) {
        ctx.fillStyle = y % 8 === 0 ? '#41536b' : '#253140';
        ctx.fillRect(0, y, w, 2);
      }
      ctx.strokeStyle = '#647996';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      // Hazard stripe along base so hiding alcove doorways are recognizable.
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

    this.#buildCanvasTexture('ps1-floor', 64, 64, (ctx, w, h) => {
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

    this.#buildCanvasTexture('ps1-ceiling', 64, 64, (ctx, w, h) => {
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

    this.#buildCanvasTexture('stalker-body', 64, 128, (ctx) => {
      ctx.clearRect(0, 0, 64, 128);
      // Pale, gaunt ashen-grey horror silhouette so flashlight dramatically reveals it.
      ctx.fillStyle = '#8b95a5';
      ctx.beginPath();
      ctx.ellipse(32, 22, 10, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sunken dark facial sockets & jaw seam
      ctx.fillStyle = '#232833';
      ctx.fillRect(24, 18, 6, 5);
      ctx.fillRect(34, 18, 6, 5);
      ctx.fillRect(28, 28, 8, 4);

      // Hunched gaunt torso
      ctx.fillStyle = '#737d8c';
      ctx.beginPath();
      ctx.moveTo(13, 40);
      ctx.lineTo(51, 40);
      ctx.lineTo(42, 92);
      ctx.lineTo(22, 92);
      ctx.closePath();
      ctx.fill();

      // Long thin limbs
      ctx.fillStyle = '#7f8999';
      ctx.fillRect(9, 41, 6, 62);
      ctx.fillRect(49, 41, 6, 62);
      ctx.fillRect(21, 90, 8, 38);
      ctx.fillRect(35, 90, 8, 38);

      // Pale skeletal rib highlights
      ctx.fillStyle = '#c4cdd9';
      ctx.fillRect(25, 47, 14, 3);
      ctx.fillRect(26, 54, 12, 3);
      ctx.fillRect(27, 61, 10, 3);
      ctx.fillRect(28, 68, 8, 3);
    });

    this.#buildCanvasTexture('stalker-eyes', 64, 128, (ctx) => {
      ctx.clearRect(0, 0, 64, 128);
      const drawEye = (ex, ey) => {
        const g = ctx.createRadialGradient(ex, ey, 1, ex, ey, 7);
        g.addColorStop(0, 'rgba(255, 220, 220, 1)');
        g.addColorStop(0.35, 'rgba(255, 45, 65, 0.95)');
        g.addColorStop(1, 'rgba(255, 0, 30, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(ex - 7, ey - 7, 14, 14);
      };
      drawEye(27, 21);
      drawEye(37, 21);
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
