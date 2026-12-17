import Phaser from 'phaser';

function createCanvasTextureIfMissing(scene, key, width, height, drawFn) {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, width, height);
  const ctx = tex.getContext();
  drawFn(ctx, width, height);
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  tex.refresh();
}

/**
 * Generates gritty PS1 Stalker face, pale skin, and tattered rag textures once per scene.
 */
export function ensureStalkerTextures(scene) {
  createCanvasTextureIfMissing(scene, 'stalker_face', 128, 128, (ctx, w, h) => {
    // Pale ashen base skin with PS1 pixel grain
    ctx.fillStyle = '#8e928f';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        const v = 122 + (hash % 30) - (y > 88 ? 18 : 0);
        ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v - 2})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // Hollow sunken brow & cheekbone shadows
    ctx.fillStyle = 'rgba(28, 28, 32, 0.72)';
    ctx.fillRect(10, 26, 108, 10);
    ctx.fillRect(14, 58, 22, 34);
    ctx.fillRect(92, 58, 22, 34);

    // Deep hollow eye sockets
    ctx.fillStyle = '#09090c';
    ctx.fillRect(20, 34, 34, 24);
    ctx.fillRect(74, 34, 34, 24);
    ctx.fillStyle = '#1d1c22';
    ctx.fillRect(16, 30, 42, 6);
    ctx.fillRect(70, 30, 42, 6);

    // Gaunt nasal bridge & dark nostril cleft
    ctx.fillStyle = '#565958';
    ctx.fillRect(58, 36, 12, 30);
    ctx.fillStyle = '#121216';
    ctx.fillRect(56, 66, 6, 8);
    ctx.fillRect(66, 66, 6, 8);

    // Gaping stretched mouth cavity with jagged pale teeth
    ctx.fillStyle = '#160709';
    ctx.fillRect(36, 82, 56, 36);
    ctx.fillStyle = '#070203';
    ctx.fillRect(42, 86, 44, 28);
    ctx.fillStyle = '#c8c4b8';
    for (let tx = 42; tx < 84; tx += 7) {
      ctx.fillRect(tx, 84, 4, 6);
      ctx.fillRect(tx + 1, 108, 4, 6);
    }

    // Dried dark blood/rust stains around jaw and eyes
    ctx.fillStyle = 'rgba(92, 18, 18, 0.48)';
    ctx.fillRect(28, 58, 8, 18);
    ctx.fillRect(88, 58, 6, 22);
    ctx.fillRect(34, 110, 60, 14);
  });

  createCanvasTextureIfMissing(scene, 'stalker_skin', 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#7b807d';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const hash = ((x * 83492791) ^ (y * 2971215073)) & 255;
        const v = 104 + (hash % 28);
        ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v - 2})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.fillStyle = 'rgba(65, 22, 20, 0.35)';
    ctx.fillRect(0, 44, w, 20);
  });

  createCanvasTextureIfMissing(scene, 'stalker_rags', 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#362e2c';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const hash = ((x * 49979687) ^ (y * 67867967)) & 255;
        const v = 38 + (hash % 24);
        ctx.fillStyle = `rgb(${v + 8}, ${v}, ${v - 2})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // Dried rust/blood streaking
    ctx.fillStyle = 'rgba(92, 28, 22, 0.45)';
    ctx.fillRect(8, 0, 10, h);
    ctx.fillRect(40, 10, 8, h - 10);
  });
}

/**
 * Articulated ~2.35m PS1 humanoid Stalker built from Phaser 4.3 World3D primitive hierarchies.
 * Animates joints with zero per-frame object allocations.
 */
export class StalkerRig {
  #root = null;
  #pelvisPivot = null;
  #torsoPivot = null;
  #neckPivot = null;
  #headPivot = null;
  #jawPivot = null;
  #leftShoulder = null;
  #leftElbow = null;
  #rightShoulder = null;
  #rightElbow = null;
  #leftHip = null;
  #leftKnee = null;
  #rightHip = null;
  #rightKnee = null;
  #yawRad = 0;

  constructor(world, x, z) {
    this.#root = world.addContainer(x, 0, z);
    this.#pelvisPivot = world.addContainer(0, 1.04, 0);
    this.#root.add(this.#pelvisPivot);

    const pelvisMesh = world
      .addBox(0, 0.04, 0, 0.3, 0.16, 0.18, 'stalker_rags')
      .setTint(0x9a928e);
    this.#pelvisPivot.add(pelvisMesh);

    // Legs attached to pelvisPivot (total length 1.04m reaches y=0)
    const leftLeg = this.#createLeg(world, -0.14);
    this.#leftHip = leftLeg.hip;
    this.#leftKnee = leftLeg.knee;
    this.#pelvisPivot.add(this.#leftHip);

    const rightLeg = this.#createLeg(world, 0.14);
    this.#rightHip = rightLeg.hip;
    this.#rightKnee = rightLeg.knee;
    this.#pelvisPivot.add(this.#rightHip);

    // Spine, ribcage, and shoulders
    this.#torsoPivot = world.addContainer(0, 0.1, 0);
    this.#pelvisPivot.add(this.#torsoPivot);

    const lowerSpine = world
      .addBox(0, 0.17, 0.02, 0.13, 0.34, 0.13, 'stalker_skin')
      .setTint(0x908c88);
    const ribcage = world
      .addBox(0, 0.48, 0, 0.4, 0.44, 0.22, 'stalker_rags')
      .setTint(0x88807c);
    const shoulders = world
      .addBox(0, 0.68, 0, 0.56, 0.12, 0.2, 'stalker_skin')
      .setTint(0x8c8a86);
    this.#torsoPivot.add([lowerSpine, ribcage, shoulders]);

    // Exposed pale rib struts along the chest front (-Z)
    for (let i = 0; i < 4; i += 1) {
      const rib = world
        .addBox(0, 0.34 + i * 0.085, -0.112, 0.32 - i * 0.02, 0.032, 0.03)
        .setTint(0xc8c4b8);
      this.#torsoPivot.add(rib);
    }

    // Neck, skull, face plate, reflective pinprick pupils, and hinged lower jaw
    this.#neckPivot = world.addContainer(0, 0.74, -0.02);
    this.#torsoPivot.add(this.#neckPivot);

    const neckMesh = world
      .addBox(0, 0.09, 0, 0.11, 0.18, 0.11, 'stalker_skin')
      .setTint(0x8c8a86);
    this.#neckPivot.add(neckMesh);

    this.#headPivot = world.addContainer(0, 0.18, -0.02);
    this.#neckPivot.add(this.#headPivot);

    const cranium = world
      .addBox(0, 0.14, 0, 0.28, 0.32, 0.3, 'stalker_skin')
      .setTint(0xa0a4a0);
    // Quad faces +Z by default; rotate PI around Y to face -Z (front), offset ~0.005m proud to avoid z-fighting
    const faceQuad = world
      .addQuad(0, 0.15, -0.155, 0.27, 0.3, 'stalker_face')
      .setRotation(0, Math.PI, 0)
      .setTint(0xe8e4dc);
    const leftPupil = world
      .addQuad(-0.056, 0.18, -0.159, 0.022, 0.022)
      .setRotation(0, Math.PI, 0)
      .setTint(0xe2d0d0)
      .setReflection(0.55);
    const rightPupil = world
      .addQuad(0.056, 0.18, -0.159, 0.022, 0.022)
      .setRotation(0, Math.PI, 0)
      .setTint(0xe2d0d0)
      .setReflection(0.55);
    this.#headPivot.add([cranium, faceQuad, leftPupil, rightPupil]);

    this.#jawPivot = world.addContainer(0, 0.02, -0.02);
    this.#headPivot.add(this.#jawPivot);
    const lowerJaw = world
      .addBox(0, -0.035, -0.045, 0.19, 0.08, 0.18, 'stalker_skin')
      .setTint(0x94908c);
    const mouthCavity = world
      .addBox(0, 0.008, -0.055, 0.14, 0.055, 0.14)
      .setTint(0x160608);
    this.#jawPivot.add([lowerJaw, mouthCavity]);

    // Long gaunt arms + claws
    const leftArm = this.#createArm(world, -0.28);
    this.#leftShoulder = leftArm.shoulder;
    this.#leftElbow = leftArm.elbow;
    this.#torsoPivot.add(this.#leftShoulder);

    const rightArm = this.#createArm(world, 0.28);
    this.#rightShoulder = rightArm.shoulder;
    this.#rightElbow = rightArm.elbow;
    this.#torsoPivot.add(this.#rightShoulder);
  }

  #createLeg(world, hipOffsetX) {
    const hip = world.addContainer(hipOffsetX, 0, 0);
    const thigh = world
      .addBox(0, -0.26, 0, 0.1, 0.52, 0.1, 'stalker_rags')
      .setTint(0x7c7470);
    hip.add(thigh);

    const knee = world.addContainer(0, -0.52, 0);
    hip.add(knee);
    const shin = world
      .addBox(0, -0.26, 0, 0.075, 0.52, 0.075, 'stalker_skin')
      .setTint(0x8a8682);
    knee.add(shin);

    return { hip, knee };
  }

  #createArm(world, shoulderOffsetX) {
    const shoulder = world.addContainer(shoulderOffsetX, 0.68, 0);
    const upperArm = world
      .addBox(0, -0.24, 0, 0.085, 0.48, 0.085, 'stalker_skin')
      .setTint(0x908e8a);
    shoulder.add(upperArm);

    const elbow = world.addContainer(0, -0.48, 0);
    shoulder.add(elbow);
    const forearm = world
      .addBox(0, -0.27, 0, 0.07, 0.54, 0.07, 'stalker_skin')
      .setTint(0x989490);
    const hand = world
      .addBox(0, -0.54, -0.02, 0.08, 0.09, 0.1, 'stalker_skin')
      .setTint(0x888480);
    elbow.add([forearm, hand]);

    // 3 elongated pale claws per hand
    for (let c = -1; c <= 1; c += 1) {
      const claw = world
        .addBox(c * 0.026, -0.63, -0.035, 0.016, 0.15, 0.02)
        .setRotation(0.18, 0, 0)
        .setTint(0xcbd5e1);
      elbow.add(claw);
    }

    return { shoulder, elbow };
  }

  setPosition(x, z) {
    if (this.#root) {
      this.#root.setPosition(x, 0, z);
    }
  }

  setYawImmediate(yawRad) {
    this.#yawRad = yawRad;
    if (this.#root) {
      this.#root.rotationY = yawRad;
    }
  }

  getYaw() {
    return this.#yawRad;
  }

  /**
   * Drives articulated state animation with zero per-frame object allocations.
   */
  updatePose(state, animPhase, dt, timeMs, targetYawRad, moving = true) {
    if (!this.#root) return;

    const deltaYaw = Phaser.Math.Angle.Wrap(targetYawRad - this.#yawRad);
    const turnSpeed = state === 'JUMPSCARE' ? 28 : state === 'CHASE' ? 11 : 6.2;
    this.#yawRad = Phaser.Math.Angle.Wrap(
      this.#yawRad + deltaYaw * Math.min(1, turnSpeed * Math.max(dt, 0.001)),
    );
    this.#root.rotationY = this.#yawRad;

    const stride = moving ? Math.sin(animPhase) : 0;
    const asymStride = moving ? Math.sin(animPhase + 0.38) : 0;
    const twitchA = Math.sin(timeMs * 0.019) * Math.cos(timeMs * 0.043);
    const twitchB = Math.sin(timeMs * 0.031);

    if (state === 'JUMPSCARE') {
      const violent = Math.sin(timeMs * 0.085);
      const jitter = Math.cos(timeMs * 0.067);
      this.#pelvisPivot.setPosition(violent * 0.03, 1.02 + jitter * 0.02, 0);
      this.#pelvisPivot.setRotation(0, 0, violent * 0.08);
      this.#torsoPivot.setRotation(-0.18 + jitter * 0.07, 0, violent * 0.06);
      this.#neckPivot.setRotation(-0.16, violent * 0.14, 0);
      this.#headPivot.setRotation(0.08 + jitter * 0.12, 0, violent * 0.22);
      this.#jawPivot.setRotation(-0.92 + violent * 0.12, 0, 0);

      // Raised splayed claws framing the camera
      this.#leftShoulder.setRotation(1.65 + jitter * 0.18, 0, 0.38);
      this.#leftElbow.setRotation(0.42, 0, 0);
      this.#rightShoulder.setRotation(1.65 - jitter * 0.18, 0, -0.38);
      this.#rightElbow.setRotation(0.42, 0, 0);

      this.#leftHip.setRotation(0.18, 0, 0);
      this.#leftKnee.setRotation(-0.32, 0, 0);
      this.#rightHip.setRotation(-0.12, 0, 0);
      this.#rightKnee.setRotation(-0.24, 0, 0);
      return;
    }

    if (state === 'CHASE') {
      const headJitter = twitchA > 0.72 ? twitchA * 0.35 : 0;
      const swayX = Math.cos(animPhase) * 0.045;
      const bobY = Math.abs(Math.sin(animPhase)) * 0.065;
      this.#pelvisPivot.setPosition(swayX, 0.99 + bobY, 0);
      this.#pelvisPivot.setRotation(0, 0, Math.sin(animPhase) * 0.09);
      this.#torsoPivot.setRotation(-0.44, 0, -Math.sin(animPhase) * 0.06);
      this.#neckPivot.setRotation(0.24, headJitter * 0.4, 0);
      this.#headPivot.setRotation(0.15 + twitchB * 0.06, 0, headJitter);
      this.#jawPivot.setRotation(-0.66 - Math.abs(twitchB) * 0.16, 0, 0);

      // Reaching forward predatory arms
      this.#leftShoulder.setRotation(1.05 + stride * 0.55, 0, 0.14);
      this.#leftElbow.setRotation(0.48, 0, 0);
      this.#rightShoulder.setRotation(1.05 - stride * 0.55, 0, -0.14);
      this.#rightElbow.setRotation(0.48, 0, 0);

      // Aggressive predatory stride
      this.#leftHip.setRotation(stride * 0.72, 0, 0);
      this.#leftKnee.setRotation(-Math.max(0.12, -stride * 0.85), 0, 0);
      this.#rightHip.setRotation(-stride * 0.72, 0, 0);
      this.#rightKnee.setRotation(-Math.max(0.12, stride * 0.85), 0, 0);
      return;
    }

    if (state === 'STALK' || state === 'SEARCH') {
      const twitchSnap = Math.abs(twitchA) > 0.8 ? twitchA * 0.28 : 0;
      const tiltDir = state === 'STALK' ? 0.62 : 0.45;
      this.#pelvisPivot.setPosition(
        0,
        1.0 + Math.sin(timeMs * 0.004) * 0.015,
        0,
      );
      this.#pelvisPivot.setRotation(0, 0, 0.04);
      this.#torsoPivot.setRotation(-0.34, twitchSnap * 0.2, 0.08);
      this.#neckPivot.setRotation(0.14, twitchSnap * 0.35, tiltDir * 0.35);
      this.#headPivot.setRotation(0.08, 0, tiltDir + twitchSnap * 0.5);
      this.#jawPivot.setRotation(-0.32 - Math.abs(twitchB) * 0.1, 0, 0);

      const armSwing = moving ? stride * 0.22 : Math.sin(timeMs * 0.003) * 0.08;
      this.#leftShoulder.setRotation(0.28 + armSwing, 0, 0.08);
      this.#leftElbow.setRotation(0.35, 0, 0);
      this.#rightShoulder.setRotation(0.36 - armSwing, 0, -0.1);
      this.#rightElbow.setRotation(0.45, 0, 0);

      const legSwing = moving ? stride * 0.34 : 0.08;
      this.#leftHip.setRotation(legSwing, 0, 0);
      this.#leftKnee.setRotation(-0.22, 0, 0);
      this.#rightHip.setRotation(-legSwing * 0.7, 0, 0);
      this.#rightKnee.setRotation(-0.14, 0, 0);
      return;
    }

    // PATROL / INVESTIGATE: asymmetrical dragging limp & hunched shoulders (lateral sway inside pelvisPivot)
    const limpBias = moving ? Math.max(0, Math.sin(animPhase)) * 0.06 : 0;
    const swayX = moving ? Math.sin(animPhase) * 0.055 : 0;
    this.#pelvisPivot.setPosition(swayX, 1.02 - limpBias, 0);
    this.#pelvisPivot.setRotation(0, 0, moving ? 0.06 + stride * 0.07 : 0.03);
    this.#torsoPivot.setRotation(-0.28, 0, moving ? -stride * 0.05 : 0);
    this.#neckPivot.setRotation(0.12, twitchB * 0.06, 0.08);
    this.#headPivot.setRotation(0.05, 0, 0.12 + (twitchA > 0.85 ? 0.18 : 0));
    this.#jawPivot.setRotation(-0.16, 0, 0);

    // Out-of-phase hanging long arms
    this.#leftShoulder.setRotation(0.16 + stride * 0.32, 0, 0.06);
    this.#leftElbow.setRotation(0.28, 0, 0);
    this.#rightShoulder.setRotation(0.22 - asymStride * 0.24, 0, -0.07);
    this.#rightElbow.setRotation(0.36, 0, 0);

    // Left leg takes heavier drag stride, right leg stiffens/trails asymmetrically
    this.#leftHip.setRotation(stride * 0.48, 0, 0);
    this.#leftKnee.setRotation(-Math.max(0.1, -stride * 0.55), 0, 0);
    this.#rightHip.setRotation(-asymStride * 0.32, 0, 0);
    this.#rightKnee.setRotation(-0.18 - Math.max(0, asymStride * 0.25), 0, 0);
  }

  destroy() {
    if (this.#root) {
      this.#root.destroy();
      this.#root = null;
    }
    this.#pelvisPivot = null;
    this.#torsoPivot = null;
    this.#neckPivot = null;
    this.#headPivot = null;
    this.#jawPivot = null;
    this.#leftShoulder = null;
    this.#leftElbow = null;
    this.#rightShoulder = null;
    this.#rightElbow = null;
    this.#leftHip = null;
    this.#leftKnee = null;
    this.#rightHip = null;
    this.#rightKnee = null;
  }
}
