import * as Phaser from 'phaser';
import { bioState } from '../../bio/bioState.js';

const ROOM_WIDTH = 1280;
const ROOM_HEIGHT = 720;
const WALL_THICKNESS = 28;
const PLAYER_SPEED = 220;
const STALKER_SPEED = 115;
const WAYPOINT_REACH_DIST = 14;

/**
 * Day 1 PlayScene: dark 1280x720 top-down room with Arcade Physics cover,
 * WASD player movement, WebGL Cone Light flashlight, and patrolling Stalker.
 */
export class PlayScene extends Phaser.Scene {
  constructor() {
    super('PlayScene');
    this.player = null;
    this.stalker = null;
    this.walls = null;
    this.flashlight = null;
    this.wasd = null;
    this.patrolWaypoints = [];
    this.waypointIndex = 0;
    this.hasWebGLLighting = false;
  }

  create() {
    this.#ensureTextures();

    this.physics.world.setBounds(0, 0, ROOM_WIDTH, ROOM_HEIGHT);
    this.hasWebGLLighting = this.renderer.type === Phaser.WEBGL;

    if (this.hasWebGLLighting) {
      this.lights.enable().setAmbientColor(0x161d28);
    }

    const floor = this.add
      .tileSprite(
        ROOM_WIDTH / 2,
        ROOM_HEIGHT / 2,
        ROOM_WIDTH,
        ROOM_HEIGHT,
        'floor-tile',
      )
      .setDepth(0);
    if (this.hasWebGLLighting) {
      floor.setLighting(true);
    }

    this.#createWallsAndCover();
    this.#createPlayerAndLight();
    this.#createStalker();

    this.physics.add.collider(this.player, this.walls);
    this.physics.add.collider(this.stalker, this.walls);

    // Only capture WASD so Space, B, M, T, and F remain available to MockBioProvider.
    this.wasd = this.input.keyboard.addKeys('W,A,S,D');

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.player = null;
      this.stalker = null;
      this.walls = null;
      this.flashlight = null;
      this.wasd = null;
      this.patrolWaypoints = [];
    });
  }

  update() {
    if (!this.player || !this.wasd) return;

    this.#updatePlayerMovement();
    this.#updateFlashlightAim();
    this.#updateStalkerPatrol();
  }

  #ensureTextures() {
    if (!this.textures.exists('floor-tile')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0x121822, 1);
      g.fillRect(0, 0, 64, 64);
      g.lineStyle(1, 0x1d2736, 1);
      g.strokeRect(0, 0, 64, 64);
      g.generateTexture('floor-tile', 64, 64);
      g.destroy();
    }

    if (!this.textures.exists('wall-block')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0x2d3748, 1);
      g.fillRect(0, 0, 32, 32);
      g.lineStyle(2, 0x4a5568, 1);
      g.strokeRect(1, 1, 30, 30);
      g.generateTexture('wall-block', 32, 32);
      g.destroy();
    }

    if (!this.textures.exists('cover-block')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0x3a4659, 1);
      g.fillRect(0, 0, 64, 64);
      g.lineStyle(2, 0x62748e, 1);
      g.strokeRect(2, 2, 60, 60);
      g.lineBetween(4, 4, 60, 60);
      g.generateTexture('cover-block', 64, 64);
      g.destroy();
    }

    if (!this.textures.exists('player-rig')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      // Facing +X (0 radians) so rotation aligns directly with Cone Light direction.
      g.fillStyle(0x38bdf8, 1);
      g.fillCircle(18, 18, 14);
      g.fillStyle(0xe0f2fe, 1);
      g.fillRect(22, 14, 12, 8);
      g.generateTexture('player-rig', 36, 36);
      g.destroy();
    }

    if (!this.textures.exists('stalker-rig')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0xdc2626, 1);
      g.fillTriangle(20, 2, 38, 20, 20, 38);
      g.fillTriangle(20, 2, 2, 20, 20, 38);
      g.fillStyle(0xfca5a5, 1);
      g.fillCircle(20, 20, 5);
      g.generateTexture('stalker-rig', 40, 40);
      g.destroy();
    }
  }

  #addStaticBlock(x, y, width, height, textureKey) {
    const block = this.walls.create(x, y, textureKey);
    block.setDisplaySize(width, height).refreshBody().setDepth(2);
    if (this.hasWebGLLighting) {
      block.setLighting(true);
    }
    return block;
  }

  #createWallsAndCover() {
    this.walls = this.physics.add.staticGroup();

    // Outer perimeter walls
    this.#addStaticBlock(
      ROOM_WIDTH / 2,
      WALL_THICKNESS / 2,
      ROOM_WIDTH,
      WALL_THICKNESS,
      'wall-block',
    );
    this.#addStaticBlock(
      ROOM_WIDTH / 2,
      ROOM_HEIGHT - WALL_THICKNESS / 2,
      ROOM_WIDTH,
      WALL_THICKNESS,
      'wall-block',
    );
    this.#addStaticBlock(
      WALL_THICKNESS / 2,
      ROOM_HEIGHT / 2,
      WALL_THICKNESS,
      ROOM_HEIGHT,
      'wall-block',
    );
    this.#addStaticBlock(
      ROOM_WIDTH - WALL_THICKNESS / 2,
      ROOM_HEIGHT / 2,
      WALL_THICKNESS,
      ROOM_HEIGHT,
      'wall-block',
    );

    // 4 interior cover obstacles
    this.#addStaticBlock(360, 230, 150, 48, 'cover-block');
    this.#addStaticBlock(920, 230, 150, 48, 'cover-block');
    this.#addStaticBlock(360, 500, 150, 48, 'cover-block');
    this.#addStaticBlock(910, 490, 56, 150, 'cover-block');
  }

  #createPlayerAndLight() {
    this.player = this.physics.add
      .sprite(ROOM_WIDTH / 2, ROOM_HEIGHT / 2, 'player-rig')
      .setDepth(4);
    this.player.setCollideWorldBounds(true);
    this.player.body.setCircle(14, 4, 4);

    if (this.hasWebGLLighting) {
      this.player.setLighting(true);
      this.flashlight = this.lights.addConeLight(
        this.player.x,
        this.player.y,
        460,
        0xffe4ad,
        2.8,
        0,
        Phaser.Math.DegToRad(32),
        Phaser.Math.DegToRad(68),
      );
    }
  }

  #createStalker() {
    this.patrolWaypoints = [
      { x: 180, y: 120 },
      { x: 1100, y: 120 },
      { x: 1100, y: 600 },
      { x: 180, y: 600 },
    ];
    this.waypointIndex = 1;

    const start = this.patrolWaypoints[0];
    this.stalker = this.physics.add
      .sprite(start.x, start.y, 'stalker-rig')
      .setDepth(4);
    this.stalker.setCollideWorldBounds(true);
    this.stalker.body.setCircle(15, 5, 5);
    if (this.hasWebGLLighting) {
      this.stalker.setLighting(true);
    }
  }

  #updatePlayerMovement() {
    const moveX = (this.wasd.D.isDown ? 1 : 0) - (this.wasd.A.isDown ? 1 : 0);
    const moveY = (this.wasd.S.isDown ? 1 : 0) - (this.wasd.W.isDown ? 1 : 0);

    if (moveX === 0 && moveY === 0) {
      this.player.setVelocity(0, 0);
      return;
    }

    const scale = moveX !== 0 && moveY !== 0 ? Math.SQRT1_2 : 1;
    this.player.setVelocity(
      moveX * PLAYER_SPEED * scale,
      moveY * PLAYER_SPEED * scale,
    );
  }

  #updateFlashlightAim() {
    const pointer = this.input.activePointer;
    pointer.updateWorldPoint(this.cameras.main);

    const aimAngle = Phaser.Math.Angle.Between(
      this.player.x,
      this.player.y,
      pointer.worldX,
      pointer.worldY,
    );
    this.player.setRotation(aimAngle);

    if (this.flashlight) {
      this.flashlight.setPosition(this.player.x, this.player.y);
      this.flashlight.setConeRotation(aimAngle);
      // Passive read of bioState: dim flashlight slightly when holding breath, flare on gasp.
      const intensity = bioState.isHoldingBreath
        ? 2.2
        : bioState.breathMotion > 0.8
          ? 3.2
          : 2.8;
      this.flashlight.setIntensity(intensity);
    }
  }

  #updateStalkerPatrol() {
    if (!this.stalker || this.patrolWaypoints.length === 0) return;

    const target = this.patrolWaypoints[this.waypointIndex];
    const dist = Phaser.Math.Distance.Between(
      this.stalker.x,
      this.stalker.y,
      target.x,
      target.y,
    );

    if (dist <= WAYPOINT_REACH_DIST) {
      this.waypointIndex =
        (this.waypointIndex + 1) % this.patrolWaypoints.length;
      return;
    }

    const angle = Phaser.Math.Angle.Between(
      this.stalker.x,
      this.stalker.y,
      target.x,
      target.y,
    );
    this.stalker.setVelocity(
      Math.cos(angle) * STALKER_SPEED,
      Math.sin(angle) * STALKER_SPEED,
    );
    this.stalker.setRotation(angle);
  }
}
