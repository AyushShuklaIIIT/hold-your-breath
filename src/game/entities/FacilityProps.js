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
