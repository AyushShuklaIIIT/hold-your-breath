export const CELL_SIZE = 2.0;
export const WALL_HEIGHT = 3.2;

/**
 * 15x15 abandoned-facility grid:
 * '#' = concrete wall, 'M' = dark metal alcove wall, 'A' = hiding alcove floor,
 * '.' = walkable corridor/chamber, 'P' = player spawn, 'S' = stalker spawn.
 */
export const FACILITY_GRID = [
  '###############',
  '#.....MAM.....#',
  '#..S..M.M.....#',
  '#.............#',
  '#.#..#...#..#.#',
  '#.#.........#.#',
  '#M...........M#',
  '#A...........A#',
  '#M...........M#',
  '#.#.........#.#',
  '#.#..#...#..#.#',
  '#.............#',
  '#..#.......#..#',
  '#......P......#',
  '###############',
];

export const GRID_ROWS = FACILITY_GRID.length;
export const GRID_COLS = FACILITY_GRID[0].length;
export const WORLD_WIDTH = GRID_COLS * CELL_SIZE;
export const WORLD_DEPTH = GRID_ROWS * CELL_SIZE;

const HALF_COL = (GRID_COLS - 1) * 0.5;
const HALF_ROW = (GRID_ROWS - 1) * 0.5;
const TOTAL_CELLS = GRID_ROWS * GRID_COLS;

// Pre-allocated BFS buffers so Stalker pathfinding allocates zero objects per frame.
const bfsQueue = new Int16Array(TOTAL_CELLS);
const bfsParent = new Int16Array(TOTAL_CELLS);
const bfsVisited = new Uint8Array(TOTAL_CELLS);
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function cellToWorldX(col) {
  return (col - HALF_COL) * CELL_SIZE;
}

export function cellToWorldZ(row) {
  return (row - HALF_ROW) * CELL_SIZE;
}

export function worldToCol(x) {
  return Math.round(x / CELL_SIZE + HALF_COL);
}

export function worldToRow(z) {
  return Math.round(z / CELL_SIZE + HALF_ROW);
}

export function getCellChar(col, row) {
  if (row < 0 || row >= GRID_ROWS || col < 0 || col >= GRID_COLS) {
    return '#';
  }
  return FACILITY_GRID[row][col];
}

export function isSolidCell(col, row) {
  const ch = getCellChar(col, row);
  return ch === '#' || ch === 'M';
}

export function isAlcoveWorldPosition(x, z) {
  return getCellChar(worldToCol(x), worldToRow(z)) === 'A';
}

export function findSpawnPoint(marker) {
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      if (FACILITY_GRID[row][col] === marker) {
        return { x: cellToWorldX(col), z: cellToWorldZ(row), col, row };
      }
    }
  }
  return { x: 0, z: 0, col: 7, row: 7 };
}

export function createPatrolWaypoints() {
  return [
    { x: cellToWorldX(3), z: cellToWorldZ(3) },
    { x: cellToWorldX(11), z: cellToWorldZ(3) },
    { x: cellToWorldX(11), z: cellToWorldZ(11) },
    { x: cellToWorldX(3), z: cellToWorldZ(11) },
  ];
}

export function createCorridorLightCoords() {
  return [
    { x: cellToWorldX(3), z: cellToWorldZ(3), color: 0x883322 },
    { x: cellToWorldX(11), z: cellToWorldZ(3), color: 0x557788 },
    { x: cellToWorldX(3), z: cellToWorldZ(11), color: 0x557788 },
    { x: cellToWorldX(11), z: cellToWorldZ(11), color: 0x883322 },
  ];
}

/**
 * Resolves a horizontal circle against surrounding solid grid cell AABBs.
 * Mutates and returns `out` to avoid per-frame allocations.
 */
export function resolveCircleGridCollision(x, z, radius, out) {
  let rx = x;
  let rz = z;
  const centerCol = worldToCol(rx);
  const centerRow = worldToRow(rz);
  const halfCell = CELL_SIZE * 0.5;

  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      const col = centerCol + dc;
      const row = centerRow + dr;
      if (!isSolidCell(col, row)) continue;

      const cx = cellToWorldX(col);
      const cz = cellToWorldZ(row);
      const minX = cx - halfCell;
      const maxX = cx + halfCell;
      const minZ = cz - halfCell;
      const maxZ = cz + halfCell;

      const closestX = rx < minX ? minX : rx > maxX ? maxX : rx;
      const closestZ = rz < minZ ? minZ : rz > maxZ ? maxZ : rz;
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          rx += (dx / dist) * overlap;
          rz += (dz / dist) * overlap;
        } else {
          // Circle center fell inside cell: push out along nearest edge.
          const pushLeft = rx - minX;
          const pushRight = maxX - rx;
          const pushTop = rz - minZ;
          const pushBottom = maxZ - rz;
          const minPush = Math.min(pushLeft, pushRight, pushTop, pushBottom);
          if (minPush === pushLeft) rx = minX - radius;
          else if (minPush === pushRight) rx = maxX + radius;
          else if (minPush === pushTop) rz = minZ - radius;
          else rz = maxZ + radius;
        }
      }
    }
  }

  out.x = rx;
  out.z = rz;
  return out;
}

/**
 * Checks whether the straight 2D line segment between two world positions is unobstructed by walls.
 */
export function hasLineOfSight(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.sqrt(dx * dx + dz * dz);
  if (dist < 0.05) return true;

  const steps = Math.ceil(dist / (CELL_SIZE * 0.25));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const sx = ax + dx * t;
    const sz = az + dz * t;
    if (isSolidCell(worldToCol(sx), worldToRow(sz))) {
      return false;
    }
  }
  return true;
}

/**
 * Zero-allocation BFS over the 15x15 facility grid. Writes the next target cell center
 * along the shortest walkable path from (fromX, fromZ) toward (toX, toZ) into `out`.
 */
export function findNextStepToward(fromX, fromZ, toX, toZ, out) {
  const startCol = worldToCol(fromX);
  const startRow = worldToRow(fromZ);
  const goalCol = worldToCol(toX);
  const goalRow = worldToRow(toZ);

  if (startCol === goalCol && startRow === goalRow) {
    out.x = toX;
    out.z = toZ;
    return out;
  }

  if (isSolidCell(goalCol, goalRow) || isSolidCell(startCol, startRow)) {
    out.x = toX;
    out.z = toZ;
    return out;
  }

  bfsVisited.fill(0);
  const startIdx = startRow * GRID_COLS + startCol;
  const goalIdx = goalRow * GRID_COLS + goalCol;

  let head = 0;
  let tail = 0;
  bfsQueue[tail] = startIdx;
  bfsParent[startIdx] = -1;
  bfsVisited[startIdx] = 1;
  tail += 1;

  let found = false;
  while (head < tail) {
    const curr = bfsQueue[head];
    head += 1;
    if (curr === goalIdx) {
      found = true;
      break;
    }

    const cr = (curr / GRID_COLS) | 0;
    const cc = curr % GRID_COLS;

    for (let i = 0; i < 4; i += 1) {
      const nc = cc + DIRS[i][0];
      const nr = cr + DIRS[i][1];
      if (isSolidCell(nc, nr)) continue;

      const nextIdx = nr * GRID_COLS + nc;
      if (bfsVisited[nextIdx] !== 0) continue;

      bfsVisited[nextIdx] = 1;
      bfsParent[nextIdx] = curr;
      bfsQueue[tail] = nextIdx;
      tail += 1;
    }
  }

  if (!found) {
    out.x = toX;
    out.z = toZ;
    return out;
  }

  // Walk back from goal to find the immediate neighbor of startIdx.
  let stepIdx = goalIdx;
  while (bfsParent[stepIdx] !== -1 && bfsParent[stepIdx] !== startIdx) {
    stepIdx = bfsParent[stepIdx];
  }

  const stepRow = (stepIdx / GRID_COLS) | 0;
  const stepCol = stepIdx % GRID_COLS;
  out.x = cellToWorldX(stepCol);
  out.z = cellToWorldZ(stepRow);
  return out;
}
