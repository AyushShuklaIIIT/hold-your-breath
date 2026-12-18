export function ensurePropGeometries(world) {
  if (!world.geometries.prop_barrel_lathe) {
    world.createLathe(
      'prop_barrel_lathe',
      [
        0, 0.92, 0.25, 0.92, 0.27, 0.87, 0.25, 0.63, 0.275, 0.6, 0.25, 0.57,
        0.25, 0.36, 0.275, 0.33, 0.25, 0.3, 0.27, 0.06, 0.25, 0.0, 0, 0.0,
      ],
      8,
      false,
    );
  }

  if (!world.geometries.prop_valve_lathe) {
    world.createLathe(
      'prop_valve_lathe',
      [0, 0.05, 0.14, 0.045, 0.14, 0.02, 0.08, 0.02, 0.08, 0, 0, 0],
      8,
      false,
    );
  }
}

/**
 * Low-poly PS1 ribbed oil/chemical barrel cluster placed inside `parent` container.
 */
export function buildRustBarrel(world, parent, x, z, variant = 0) {
  const tints = [0x8b5a47, 0x62705b, 0x736355];
  const primary = world
    .addMesh(x, 0, z, 'prop_barrel_lathe', 'rust_metal')
    .setRotation(0, variant * 0.7, 0)
    .setTextureRepeat(2, 1.5)
    .setTint(tints[variant % tints.length]);

  const topBung = world
    .addCylinder(x + 0.08, 0.935, z - 0.06, 0.032, 0.03, 'rust_metal', null, 6)
    .setTint(0x475569);

  parent.add([primary, topBung]);
}

/**
 * Low-poly stacked reinforced metal crates with dark trim bands.
 */
export function buildMetalCrateCluster(world, parent, x, z, rotY = 0.2) {
  const baseBox = world
    .addBox(x, 0.24, z, 0.54, 0.48, 0.54, 'rust_metal')
    .setRotation(0, rotY, 0)
    .setTextureRepeat(1, 1)
    .setTint(0x7c8694);

  const trimBand = world
    .addBox(x, 0.45, z, 0.56, 0.06, 0.56, 'concrete_dirty')
    .setRotation(0, rotY, 0)
    .setTint(0x3f4956);

  const topCrate = world
    .addBox(x + 0.02, 0.63, z - 0.02, 0.34, 0.3, 0.34, 'rust_metal')
    .setRotation(0, rotY + 0.38, 0)
    .setTint(0x947963);

  parent.add([baseBox, trimBand, topCrate]);
}

/**
 * Wall-mounted industrial pipe & valve manifold flush against a solid '#' wall.
 */
export function buildWallValveManifold(world, parent, x, z, wallDx, wallDz) {
  const wallX = x + wallDx * 0.91;
  const wallZ = z + wallDz * 0.91;
  const mountedXAxis = wallDx !== 0;

  const pipe = world
    .addCylinder(wallX, 1.62, wallZ, 0.055, 2.24, 'rust_metal', null, 8)
    .setTextureRepeat(1, 4)
    .setTint(0x78828e);

  const junctionBox = world
    .addBox(
      wallX - wallDx * 0.02,
      1.42,
      wallZ - wallDz * 0.02,
      mountedXAxis ? 0.14 : 0.3,
      0.34,
      mountedXAxis ? 0.3 : 0.14,
      'concrete_dirty',
    )
    .setTint(0x525e6e);

  // Handwheel sits proud of the junction face toward the walkable corridor.
  const wheelX = wallX - wallDx * 0.11;
  const wheelZ = wallZ - wallDz * 0.11;
  const valveWheel = world
    .addMesh(wheelX, 1.42, wheelZ, 'prop_valve_lathe', 'rust_metal')
    .setTint(0xa85546);

  if (wallDx > 0) {
    valveWheel.setRotation(0, 0, Math.PI * 0.5);
  } else if (wallDx < 0) {
    valveWheel.setRotation(0, 0, -Math.PI * 0.5);
  } else if (wallDz > 0) {
    valveWheel.setRotation(-Math.PI * 0.5, 0, 0);
  } else {
    valveWheel.setRotation(Math.PI * 0.5, 0, 0);
  }

  parent.add([pipe, junctionBox, valveWheel]);
}

/**
 * Interactive thin-slab rust_metal hiding locker with a hinged ventilation-slit front door.
 * Built from thin wall slabs so interior faces never backface-cull when hiding inside.
 */
export function buildHidingLocker(world, parent, cfg) {
  const root = world.addContainer(cfg.x, 0, cfg.z);
  root.setRotation(0, cfg.facingYaw, 0);

  // Outer & interior thin slabs (depth 0.92m, width 0.94m, height 2.32m; local -Z is front).
  const backWall = world
    .addBox(0, 1.16, 0.43, 0.94, 2.32, 0.06, 'rust_metal')
    .setTextureRepeat(1, 2)
    .setTint(0x2a3038);
  const leftWall = world
    .addBox(-0.44, 1.16, 0, 0.06, 2.32, 0.92, 'rust_metal')
    .setTextureRepeat(1, 2)
    .setTint(0x545f6c);
  const rightWall = world
    .addBox(0.44, 1.16, 0, 0.06, 2.32, 0.92, 'rust_metal')
    .setTextureRepeat(1, 2)
    .setTint(0x545f6c);
  const topRoof = world
    .addBox(0, 2.29, 0, 0.94, 0.06, 0.92, 'rust_metal')
    .setTint(0x46505c);
  const floorPlate = world
    .addBox(0, 0.03, 0, 0.94, 0.06, 0.92, 'rust_metal')
    .setTint(0x242a32);

  // Subtle dark-rust exterior frame trim offset cleanly proud of the jambs to avoid coplanar z-fighting.
  const leftJamb = world
    .addBox(-0.445, 1.12, -0.475, 0.068, 2.22, 0.03, 'rust_metal')
    .setTint(0x6e473b);
  const rightJamb = world
    .addBox(0.445, 1.12, -0.475, 0.068, 2.22, 0.03, 'rust_metal')
    .setTint(0x6e473b);
  const topHeader = world
    .addBox(0, 2.275, -0.475, 0.955, 0.085, 0.035, 'rust_metal')
    .setTint(0x6e473b);

  // Hinged door pivot at front-left jamb: positive rotationY swings outward into -Z corridor.
  const doorPivot = world.addContainer(-0.41, 0, -0.43);
  const doorLower = world
    .addBox(0.41, 0.72, 0, 0.82, 1.32, 0.045, 'rust_metal')
    .setTextureRepeat(1, 1.2)
    .setTint(0x67727f);
  const doorUpper = world
    .addBox(0.41, 2.05, 0, 0.82, 0.42, 0.045, 'rust_metal')
    .setTint(0x67727f);
  const stileLeft = world
    .addBox(0.055, 1.61, 0, 0.11, 0.46, 0.045, 'rust_metal')
    .setTint(0x5c6672);
  const stileRight = world
    .addBox(0.765, 1.61, 0, 0.11, 0.46, 0.045, 'rust_metal')
    .setTint(0x5c6672);
  const handle = world
    .addBox(0.73, 1.18, -0.038, 0.035, 0.18, 0.04, 'rust_metal')
    .setTint(0xa0aab6);

  // 4 horizontal ventilation slit louvres framing eye level (y ~ 1.65m).
  const slitYs = [1.43, 1.52, 1.73, 1.81];
  const slitMeshes = slitYs.map((sy) =>
    world.addBox(0.41, sy, 0, 0.6, 0.022, 0.03, 'rust_metal').setTint(0x3a424c),
  );

  doorPivot.add([
    doorLower,
    doorUpper,
    stileLeft,
    stileRight,
    handle,
    ...slitMeshes,
  ]);
  root.add([
    backWall,
    leftWall,
    rightWall,
    topRoof,
    floorPlate,
    leftJamb,
    rightJamb,
    topHeader,
    doorPivot,
  ]);
  parent.add(root);

  return { root, doorPivot };
}

/**
 * Wall-mounted Central Security Override Terminal console with CRT glow screen and 1 status light.
 */
export function buildOverrideTerminal(world, parent, cfg) {
  const outDx = -cfg.wallDx;
  const outDz = -cfg.wallDz;
  const facingYaw = Math.atan2(-outDx, -outDz);
  const mountX = cfg.x + cfg.wallDx * 0.64;
  const mountZ = cfg.z + cfg.wallDz * 0.64;

  const root = world.addContainer(mountX, 0, mountZ);
  root.setRotation(0, facingYaw, 0);

  const cabinet = world
    .addBox(0, 0.98, 0.05, 1.04, 1.96, 0.56, 'concrete_dirty')
    .setTextureRepeat(1, 1.5)
    .setTint(0x47525e);
  const desk = world
    .addBox(0, 0.92, -0.26, 0.96, 0.14, 0.34, 'rust_metal')
    .setTint(0x7c8694);
  const screenBezel = world
    .addBox(0, 1.46, -0.24, 0.72, 0.48, 0.08, 'rust_metal')
    .setTint(0x28303a);
  const screenMesh = world
    .addBox(0, 1.46, -0.285, 0.58, 0.34, 0.025)
    .setTint(0x475569)
    .setLighting(false)
    .setGlow(0.2);
  const conduit = world
    .addCylinder(0.28, 2.55, 0.12, 0.05, 1.25, 'rust_metal', null, 8)
    .setTint(0x7c8694);

  root.add([cabinet, desk, screenBezel, screenMesh, conduit]);
  parent.add(root);

  const light = world.addLight(
    cfg.x - cfg.wallDx * 0.15,
    1.55,
    cfg.z - cfg.wallDz * 0.15,
    5.2,
    0x475569,
    0.5,
  );

  return { root, screenMesh, light };
}
