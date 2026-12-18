import Phaser from 'phaser';

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function clampByte(value) {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

function ditherChannel(base, spread, bayerVal) {
  const threshold = bayerVal / 16 - 0.5;
  return clampByte(Math.round(base + threshold * spread));
}

function hash2D(x, y) {
  let n = (x * 73856093) ^ (y * 19349663);
  n = ((n >> 13) ^ n) * 1274126177;
  return ((n >> 16) ^ n) & 255;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createCanvasTextureIfMissing(scene, key, width, height, drawFn) {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, width, height);
  const ctx = tex.getContext();
  drawFn(ctx, width, height);
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  tex.refresh();
}

/**
 * Generates desaturated, Bayer-dithered PS1 horror textures for the Stalker once per scene.
 */
export function ensureStalkerTextures(scene) {
  // Desaturated bruised ash-charcoal flesh (#24262b to #4a4745) so limbs hold a gaunt silhouette.
  createCanvasTextureIfMissing(scene, 'stalker_skin', 64, 64, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const bayer = BAYER_4X4[(y & 3) * 4 + (x & 3)];
        const mottle =
          Math.sin(x * 0.24 + y * 0.13) * 0.5 +
          Math.cos(x * 0.11 - y * 0.29) * 0.5;
        const vein = Math.abs(Math.sin(x * 0.18 + Math.sin(y * 0.14) * 2.2));
        const veinDarken = vein < 0.11 ? -10 : 0;
        const grain = (hash2D(x >> 1, y >> 1) % 14) - 6;

        const base = 52 + mottle * 16 + grain + veinDarken;
        const idx = (y * w + x) * 4;
        data[idx] = ditherChannel(base + 1, 14, bayer);
        data[idx + 1] = ditherChannel(base, 14, bayer);
        data[idx + 2] = ditherChannel(base + 2 - mottle * 2, 14, bayer);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });

  // Near-black soot & dried rust shroud (#121113 to #281a18) — zero white stripes.
  createCanvasTextureIfMissing(scene, 'stalker_rags', 64, 64, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const bayer = BAYER_4X4[(y & 3) * 4 + (x & 3)];
        const thread = ((hash2D(x >> 1, y >> 3) & 31) / 31) * 14;
        const rustPatch =
          Math.sin(x * 0.17) * Math.cos(y * 0.15) > 0.25 ? 1 : 0;
        const base = 20 + thread * 0.7;

        const idx = (y * w + x) * 4;
        data[idx] = ditherChannel(base + (rustPatch ? 14 : 2), 10, bayer);
        data[idx + 1] = ditherChannel(base + (rustPatch ? 2 : 0), 10, bayer);
        data[idx + 2] = ditherChannel(base + (rustPatch ? 0 : 3), 10, bayer);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });

  // Smoothly dithered pale-ash skull face (#787a76 dimmed into deep pitch-black hollows).
  createCanvasTextureIfMissing(scene, 'stalker_face', 128, 128, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    const data = img.data;

    for (let y = 0; y < h; y += 1) {
      const ny = y / (h - 1); // 0 = forehead, 1 = upper lip
      for (let x = 0; x < w; x += 1) {
        const nx = x / (w - 1); // 0 = left edge, 1 = right edge
        const bayer = BAYER_4X4[(y & 3) * 4 + (x & 3)];
        const pxGrain = (hash2D(x >> 1, y >> 1) % 10) - 5;

        // Subtle asymmetry so the skull feels organically wrong
        const dxCenter = nx - 0.5;
        const edgeVignette = smoothstep(0.18, 0.52, Math.abs(dxCenter));
        const browShadow =
          Math.exp(-Math.pow((ny - 0.29) / 0.08, 2)) * (1 - edgeVignette * 0.4);

        // Deep smudged pitch-black hollow eye sockets (no cartoon squares)
        const leftEyeDist = Math.hypot((nx - 0.325) * 1.15, (ny - 0.42) * 1.45);
        const rightEyeDist = Math.hypot(
          (nx - 0.675) * 1.15,
          (ny - 0.435) * 1.4,
        );
        const eyeDist = Math.min(leftEyeDist, rightEyeDist);
        const eyeHollow = 1 - smoothstep(0.065, 0.165, eyeDist);

        // Tiny off-center dull reflection pinprick deep inside each black socket
        const leftGlint =
          Math.hypot((nx - 0.335) * 1.4, (ny - 0.415) * 1.4) < 0.016 ? 1 : 0;
        const rightGlint =
          Math.hypot((nx - 0.665) * 1.4, (ny - 0.43) * 1.4) < 0.015 ? 1 : 0;
        const glintBoost = (leftGlint || rightGlint) * 42;

        // Sunken gaunt cheek hollows
        const leftCheek = Math.exp(
          -(Math.pow((nx - 0.28) / 0.1, 2) + Math.pow((ny - 0.66) / 0.14, 2)),
        );
        const rightCheek = Math.exp(
          -(Math.pow((nx - 0.72) / 0.1, 2) + Math.pow((ny - 0.67) / 0.14, 2)),
        );

        // Shadowed nasal cleft + twin dark nostril hollows
        const noseBridgeShadow =
          Math.exp(-Math.pow((nx - 0.5) / 0.045, 2)) *
          smoothstep(0.38, 0.58, ny) *
          (1 - smoothstep(0.68, 0.76, ny));
        const leftNostril =
          1 -
          smoothstep(
            0.015,
            0.042,
            Math.hypot((nx - 0.472) * 1.4, (ny - 0.67) * 1.1),
          );
        const rightNostril =
          1 -
          smoothstep(
            0.015,
            0.042,
            Math.hypot((nx - 0.528) * 1.4, (ny - 0.675) * 1.1),
          );
        const nostrilHollow = Math.max(leftNostril, rightNostril);

        // Dark smeared vertical mouth shadow blending smoothly into lower jaw void
        const mouthWidth = Math.exp(-Math.pow((nx - 0.5) / 0.17, 2));
        const mouthSpread = smoothstep(0.74, 0.96, ny) * mouthWidth;
        const mouthCore =
          smoothstep(0.83, 0.98, ny) *
          Math.exp(-Math.pow((nx - 0.5) / 0.11, 2));

        // Base dim ash (#787a76 max -> ~120) sculpted by hollows & vignette
        let lum = 118 + pxGrain;
        lum -= edgeVignette * 64;
        lum -= browShadow * 28;
        lum -= Math.max(leftCheek, rightCheek) * 52;
        lum -= noseBridgeShadow * 22;
        lum *= 1 - eyeHollow * 0.94;
        lum *= 1 - nostrilHollow * 0.85;
        lum *= 1 - mouthSpread * 0.68;
        lum *= 1 - mouthCore * 0.86;
        lum += glintBoost;

        const rTint = mouthSpread * 10 - browShadow * 4;
        const idx = (y * w + x) * 4;
        data[idx] = ditherChannel(lum + rTint, 16, bayer);
        data[idx + 1] = ditherChannel(lum + 1, 16, bayer);
        data[idx + 2] = ditherChannel(lum - 3 - mouthSpread * 6, 16, bayer);
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
  });
}

function ensureStalkerGeometries(world) {
  // Capped gaunt torso lathe: pinched waist flaring into emaciated hollow ribcage & neck socket.
  if (!world.geometries.stalker_torso_lathe) {
    world.createLathe(
      'stalker_torso_lathe',
      [
        0, 0.72, 0.085, 0.68, 0.165, 0.56, 0.18, 0.42, 0.12, 0.28, 0.062, 0.14,
        0.072, 0.03, 0, 0.0,
      ],
      8,
      true,
    );
  }

  // Capped spindly tapered limb geometry (thicker joint socket tapering down to bony shaft).
  if (!world.geometries.stalker_limb_lathe) {
    world.createLathe(
      'stalker_limb_lathe',
      [0, 0.5, 0.048, 0.46, 0.038, 0.2, 0.03, -0.15, 0.024, -0.47, 0, -0.5],
      7,
      true,
    );
  }

  // Capped thin craned neck geometry.
  if (!world.geometries.stalker_neck_lathe) {
    world.createLathe(
      'stalker_neck_lathe',
      [0, 0.13, 0.044, 0.1, 0.034, 0.0, 0.052, -0.1, 0, -0.12],
      7,
      true,
    );
  }

  // Capped narrow lower jawbone lathe.
  if (!world.geometries.stalker_jaw_lathe) {
    world.createLathe(
      'stalker_jaw_lathe',
      [0, 0.12, 0.042, 0.09, 0.065, 0.01, 0.048, -0.09, 0, -0.12],
      7,
      true,
    );
  }

  // Curved 6x6 low-poly facial shell hugging the -Z cranium hemisphere (+0.005m proud).
  // Ends at phi = -0.26 (upper lip / cheekbones) so the hinged lower jaw & throat open cleanly beneath.
  if (!world.geometries.stalker_face_mask) {
    const cols = 6;
    const rows = 6;
    const stride = cols + 1;
    // Cranium uses radius 0.14 scaled by (0.78, 1.38, 0.94); +0.005m offset prevents z-fighting.
    const maskRx = 0.14 * 0.78 + 0.005;
    const maskRy = 0.14 * 1.38 + 0.005;
    const maskRz = 0.14 * 0.94 + 0.005;

    const vertices = [];
    const uvs = [];
    const normals = [];
    const indices = [];

    for (let row = 0; row <= rows; row += 1) {
      const v = row / rows; // v=0 top forehead, v=1 bottom upper-lip
      const phi = 0.94 - v * 1.2; // +0.94 rad down to -0.26 rad
      const cosPhi = Math.cos(phi);
      const sinPhi = Math.sin(phi);

      for (let col = 0; col <= cols; col += 1) {
        const u = col / cols; // u=0 viewer's left (+X), u=1 viewer's right (-X)
        const theta = (u - 0.5) * 1.42;
        const sinTheta = Math.sin(theta);
        const cosTheta = Math.cos(theta);

        const ux = -sinTheta * cosPhi;
        const uy = sinPhi;
        const uz = -cosTheta * cosPhi;

        vertices.push(ux * maskRx, uy * maskRy, uz * maskRz);
        uvs.push(u, v);

        // Exact outward ellipsoid normal (guaranteed nz < 0 on -Z front hemisphere).
        const nx = ux / maskRx;
        const ny = uy / maskRy;
        const nz = uz / maskRz;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        normals.push(nx / nLen, ny / nLen, nz / nLen);

        if (row < rows && col < cols) {
          const a = row * stride + col;
          const b = (row + 1) * stride + col;
          const c = b + 1;
          const d = a + 1;
          // CCW winding looking from -Z outward: (b - a) x (c - b) points along -Z.
          indices.push(a, b, c, a, c, d);
        }
      }
    }

    world.createGeometry('stalker_face_mask', vertices, uvs, indices, normals);
  }
}

/**
 * Articulated ~2.35m organic PS1 humanoid Stalker built from Phaser 4.3 World3D
 * spheres, cylinders, cones, custom lathes, and a curved facial shell (zero addBox cubes).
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
    ensureStalkerGeometries(world);

    this.#root = world.addContainer(x, 0, z);
    this.#pelvisPivot = world.addContainer(0, 1.04, 0);
    this.#root.add(this.#pelvisPivot);

    // Gaunt pinched pelvis
    const pelvisMesh = world
      .addSphere(0, 0.02, 0, 0.145, 'stalker_rags', null, 8)
      .setScale(1.05, 0.65, 0.72)
      .setTint(0x9a9492);
    this.#pelvisPivot.add(pelvisMesh);

    // Legs attached to pelvisPivot (total length 1.04m reaches y=0)
    const leftLeg = this.#createLeg(world, -0.115);
    this.#leftHip = leftLeg.hip;
    this.#leftKnee = leftLeg.knee;
    this.#pelvisPivot.add(this.#leftHip);

    const rightLeg = this.#createLeg(world, 0.115);
    this.#rightHip = rightLeg.hip;
    this.#rightKnee = rightLeg.knee;
    this.#pelvisPivot.add(this.#rightHip);

    // Starved hunched torso + protruding spinal vertebrae ridge
    this.#torsoPivot = world.addContainer(0, 0.06, 0);
    this.#pelvisPivot.add(this.#torsoPivot);

    const torsoMesh = world
      .addMesh(0, 0.02, 0, 'stalker_torso_lathe', 'stalker_rags')
      .setScale(1.1, 1.02, 0.74)
      .setTint(0xa09a98);
    const upperChest = world
      .addSphere(0, 0.52, -0.025, 0.155, 'stalker_skin', null, 8)
      .setScale(1.22, 0.72, 0.68)
      .setTint(0xa8a4a0);
    this.#torsoPivot.add([torsoMesh, upperChest]);

    // 5 protruding knobby spinal vertebrae along the hunched back (+Z)
    for (let v = 0; v < 5; v += 1) {
      const vt = v / 4;
      const vertebra = world
        .addSphere(
          (v % 2 === 0 ? 1 : -1) * 0.008,
          0.22 + vt * 0.44,
          0.095 + Math.sin(vt * Math.PI) * 0.035,
          0.036,
          'stalker_skin',
          null,
          6,
        )
        .setScale(0.75, 0.85, 1.35)
        .setTint(0xc0bcb8);
      this.#torsoPivot.add(vertebra);
    }

    // Craned neck, elongated ovoid cranium, curved face shell, throat cone, and hinged jaw
    this.#neckPivot = world.addContainer(0, 0.7, -0.03);
    this.#torsoPivot.add(this.#neckPivot);

    const neckMesh = world
      .addMesh(0, 0.1, -0.015, 'stalker_neck_lathe', 'stalker_skin')
      .setRotation(-0.24, 0, 0)
      .setTint(0xb0aca8);
    const neckNode = world
      .addSphere(0, 0.03, 0.04, 0.036, 'stalker_skin', null, 6)
      .setTint(0xb8b4b0);
    this.#neckPivot.add([neckMesh, neckNode]);

    this.#headPivot = world.addContainer(0, 0.2, -0.045);
    this.#neckPivot.add(this.#headPivot);

    const cranium = world
      .addSphere(0, 0.16, 0, 0.14, 'stalker_skin', null, 10)
      .setScale(0.78, 1.38, 0.94)
      .setTint(0xa8a6a2);
    const faceMask = world
      .addMesh(0, 0.16, 0, 'stalker_face_mask', 'stalker_face')
      .setTint(0xd8d6d0);
    const throatVoid = world
      .addCone(0, 0.02, -0.03, 0.064, 0.14, null, null, 6)
      .setRotation(Math.PI * 0.62, 0, 0)
      .setTint(0x050304);
    this.#headPivot.add([cranium, faceMask, throatVoid]);

    // Narrow hinged lower jaw swinging downward to expose the black throat cone
    this.#jawPivot = world.addContainer(0, 0.025, -0.015);
    this.#headPivot.add(this.#jawPivot);
    const lowerJaw = world
      .addMesh(0, -0.03, -0.055, 'stalker_jaw_lathe', 'stalker_skin')
      .setScale(0.84, 1.18, 0.58)
      .setRotation(Math.PI * 0.52, 0, 0)
      .setTint(0x9c9894);
    const mouthFloor = world
      .addCylinder(0, 0.005, -0.05, 0.042, 0.075, null, null, 6)
      .setRotation(Math.PI * 0.5, 0, 0)
      .setTint(0x050304);
    this.#jawPivot.add([lowerJaw, mouthFloor]);

    // Asymmetrical broken shoulders (right shoulder offset crookedly higher & forward)
    const leftArm = this.#createArm(world, -0.215, 0.61, -0.01);
    this.#leftShoulder = leftArm.shoulder;
    this.#leftElbow = leftArm.elbow;
    this.#torsoPivot.add(this.#leftShoulder);

    const rightArm = this.#createArm(world, 0.215, 0.655, -0.045);
    this.#rightShoulder = rightArm.shoulder;
    this.#rightElbow = rightArm.elbow;
    this.#torsoPivot.add(this.#rightShoulder);
  }

  #createLeg(world, hipOffsetX) {
    const hip = world.addContainer(hipOffsetX, 0, 0);
    const hipKnob = world
      .addSphere(0, 0, 0, 0.056, 'stalker_skin', null, 6)
      .setTint(0x9e9a96);
    const thigh = world
      .addMesh(0, -0.26, 0, 'stalker_limb_lathe', 'stalker_rags')
      .setScale(1.05, 0.54, 1.05)
      .setTint(0x948e8c);
    hip.add([hipKnob, thigh]);

    const knee = world.addContainer(0, -0.52, 0);
    hip.add(knee);
    const kneeKnob = world
      .addSphere(0, 0, -0.006, 0.056, 'stalker_skin', null, 6)
      .setTint(0xa8a4a0);
    const shin = world
      .addMesh(0, -0.26, 0, 'stalker_limb_lathe', 'stalker_skin')
      .setScale(0.84, 0.54, 0.84)
      .setTint(0xb0aca8);
    knee.add([kneeKnob, shin]);

    return { hip, knee };
  }

  #createArm(world, sx, sy, sz) {
    const shoulder = world.addContainer(sx, sy, sz);
    const shoulderKnob = world
      .addSphere(0, 0, 0, 0.06, 'stalker_skin', null, 7)
      .setTint(0xa8a4a0);
    const upperArm = world
      .addMesh(0, -0.25, 0, 'stalker_limb_lathe', 'stalker_skin')
      .setScale(0.92, 0.52, 0.92)
      .setTint(0xb0aca8);
    shoulder.add([shoulderKnob, upperArm]);

    const elbow = world.addContainer(0, -0.5, 0);
    shoulder.add(elbow);
    const elbowKnob = world
      .addSphere(0, 0, 0.006, 0.05, 'stalker_skin', null, 6)
      .setTint(0xb0aca8);
    const forearm = world
      .addMesh(0, -0.3, 0, 'stalker_limb_lathe', 'stalker_skin')
      .setScale(0.76, 0.62, 0.76)
      .setTint(0xb8b4b0);
    const handSphere = world
      .addSphere(0, -0.6, -0.01, 0.038, 'stalker_skin', null, 6)
      .setScale(0.95, 1.35, 0.75)
      .setTint(0xb4b0ac);
    elbow.add([elbowKnob, forearm, handSphere]);

    // 4 splayed crooked needle-like claw cones (varying lengths/angles)
    const clawSpecs = [
      { ox: -0.03, oz: -0.015, len: 0.16, tilt: 0.25, splay: -0.26 },
      { ox: -0.01, oz: -0.025, len: 0.22, tilt: 0.18, splay: -0.08 },
      { ox: 0.012, oz: -0.025, len: 0.21, tilt: 0.22, splay: 0.1 },
      { ox: 0.032, oz: -0.012, len: 0.17, tilt: 0.28, splay: 0.28 },
    ];
    for (let c = 0; c < clawSpecs.length; c += 1) {
      const sp = clawSpecs[c];
      const claw = world
        .addCone(
          sp.ox,
          -0.63 - sp.len * 0.42,
          sp.oz,
          0.013,
          sp.len,
          'stalker_skin',
          null,
          5,
        )
        .setRotation(Math.PI + sp.tilt, 0, sp.splay)
        .setTint(0x989490);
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
   * Lateral limp sway stays inside #pelvisPivot so collision coordinates remain untouched.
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
      this.#torsoPivot.setRotation(-0.2 + jitter * 0.07, 0, violent * 0.06);
      this.#neckPivot.setRotation(-0.14, violent * 0.14, 0);
      this.#headPivot.setRotation(0.08 + jitter * 0.12, 0, violent * 0.24);
      this.#jawPivot.setRotation(-0.96 + violent * 0.12, 0, 0);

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
      const headJitter = twitchA > 0.72 ? twitchA * 0.38 : 0;
      const swayX = Math.cos(animPhase) * 0.045;
      const bobY = Math.abs(Math.sin(animPhase)) * 0.065;
      this.#pelvisPivot.setPosition(swayX, 0.99 + bobY, 0);
      this.#pelvisPivot.setRotation(0, 0, Math.sin(animPhase) * 0.09);
      this.#torsoPivot.setRotation(-0.46, 0, -Math.sin(animPhase) * 0.06);
      this.#neckPivot.setRotation(0.24, headJitter * 0.4, 0);
      this.#headPivot.setRotation(0.14 + twitchB * 0.06, 0, headJitter);
      this.#jawPivot.setRotation(-0.7 - Math.abs(twitchB) * 0.16, 0, 0);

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
      const tiltDir = state === 'STALK' ? 0.64 : 0.46;
      this.#pelvisPivot.setPosition(
        0,
        1.0 + Math.sin(timeMs * 0.004) * 0.015,
        0,
      );
      this.#pelvisPivot.setRotation(0, 0, 0.04);
      this.#torsoPivot.setRotation(-0.36, twitchSnap * 0.2, 0.08);
      this.#neckPivot.setRotation(0.14, twitchSnap * 0.35, tiltDir * 0.35);
      this.#headPivot.setRotation(0.08, 0, tiltDir + twitchSnap * 0.5);
      this.#jawPivot.setRotation(-0.34 - Math.abs(twitchB) * 0.1, 0, 0);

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

    // PATROL / INVESTIGATE: asymmetrical dragging limp & hunched spine (sway inside pelvisPivot)
    const limpBias = moving ? Math.max(0, Math.sin(animPhase)) * 0.06 : 0;
    const swayX = moving ? Math.sin(animPhase) * 0.055 : 0;
    this.#pelvisPivot.setPosition(swayX, 1.02 - limpBias, 0);
    this.#pelvisPivot.setRotation(0, 0, moving ? 0.06 + stride * 0.07 : 0.03);
    this.#torsoPivot.setRotation(-0.32, 0, moving ? -stride * 0.05 : 0);
    this.#neckPivot.setRotation(0.12, twitchB * 0.06, 0.08);
    this.#headPivot.setRotation(0.05, 0, 0.14 + (twitchA > 0.85 ? 0.18 : 0));
    this.#jawPivot.setRotation(-0.18, 0, 0);

    // Out-of-phase hanging long arms
    this.#leftShoulder.setRotation(0.18 + stride * 0.32, 0, 0.06);
    this.#leftElbow.setRotation(0.3, 0, 0);
    this.#rightShoulder.setRotation(0.24 - asymStride * 0.24, 0, -0.07);
    this.#rightElbow.setRotation(0.38, 0, 0);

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
