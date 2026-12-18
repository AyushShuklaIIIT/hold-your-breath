export const CELL_SIZE = 2.0;
export const WALL_HEIGHT = 3.2;

const SECTOR_BLUEPRINTS = [
  {
    code: 'SECTOR A-04',
    grid: [
      '##################',
      '#....MAM.X...MAM.#',
      '#..#.............#',
      '#..#....###......#',
      '#b...............#',
      '#....#......#...b#',
      '#....#......#....#',
      '#M..............M#',
      '#A......##......A#',
      '#M......##......M#',
      '#....#......#....#',
      '#....#......#....#',
      '#b...............#',
      '#......####.....b#',
      '#..#..........#..#',
      '#..b....P.....b..#',
      '#....MAM..MAM....#',
      '##################',
    ],
  },
  {
    code: 'SECTOR B-09',
    grid: [
      '##################',
      '#b..MAM..X..MAM.b#',
      '#................#',
      '#..###......###..#',
      '#..#..........#..#',
      '#M......##......M#',
      '#A......##......A#',
      '#M..............M#',
      '#....#......#....#',
      '#b...#......#...b#',
      '#....#......#....#',
      '#M..............M#',
      '#A......##......A#',
      '#M..#........#..M#',
      '#..b#........#b..#',
      '#.......P........#',
      '#................#',
      '##################',
    ],
  },
  {
    code: 'SECTOR C-12',
    grid: [
      '##################',
      '#b...MAM...X.MAM.#',
      '#................#',
      '#..####....####..#',
      '#.............b..#',
      '#M...#...........#',
      '#A...#....####..M#',
      '#M...#..........A#',
      '#.......##......M#',
      '#b......##.......#',
      '#M...........#...#',
      '#A...####....#..b#',
      '#M...........#...#',
      '#......#.........#',
      '#..###.#...###...#',
      '#..b....P....b...#',
      '#....MAM..MAM....#',
      '##################',
    ],
  },
  {
    code: 'SECTOR D-07',
    grid: [
      '##################',
      '#..MAM...X..MAM.b#',
      '#b...............#',
      '#...###....###...#',
      '#...#.#....#.#...#',
      '#M..#.#....#.#..M#',
      '#A..............A#',
      '#M......##......M#',
      '#...#........#...#',
      '#b..#........#..b#',
      '#...#........#...#',
      '#M......##......M#',
      '#A..............A#',
      '#M..#.#....#.#..M#',
      '#...#.#....#.#...#',
      '#b......P.......b#',
      '#................#',
      '##################',
    ],
  },
];

export const GRID_ROWS = SECTOR_BLUEPRINTS[0].grid.length;
export const GRID_COLS = SECTOR_BLUEPRINTS[0].grid[0].length;
export const WORLD_WIDTH = GRID_COLS * CELL_SIZE;
export const WORLD_DEPTH = GRID_ROWS * CELL_SIZE;
export const TOTAL_CELLS = GRID_ROWS * GRID_COLS;

const HALF_COL = (GRID_COLS - 1) * 0.5;
const HALF_ROW = (GRID_ROWS - 1) * 0.5;

// Pre-allocated BFS buffers so Stalker pathfinding allocates zero objects per frame.
const bfsQueue = new Int16Array(TOTAL_CELLS);
const bfsParent = new Int16Array(TOTAL_CELLS);
const bfsVisited = new Uint8Array(TOTAL_CELLS);
const bfsReverse = new Int16Array(TOTAL_CELLS);
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

let activeGrid = SECTOR_BLUEPRINTS[0].grid.map((row) => row.split(''));
let activeSectorCode = 'SECTOR A-04';
let activeOverrideConfig = null;
let lastBlueprintIdx = -1;
let lastMirror = false;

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

export function getActiveSectorCode() {
  return activeSectorCode;
}

export function getCellChar(col, row) {
  if (row < 0 || row >= GRID_ROWS || col < 0 || col >= GRID_COLS) {
    return '#';
  }
  return activeGrid[row][col];
}

export function isSolidCell(col, row) {
  const ch = getCellChar(col, row);
  return ch === '#' || ch === 'M';
}

export function isAlcoveWorldPosition(x, z) {
  return getCellChar(worldToCol(x), worldToRow(z)) === 'A';
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function hasAdjacentWall(grid, col, row) {
  for (let i = 0; i < DIRS.length; i += 1) {
    const nc = col + DIRS[i][0];
    const nr = row + DIRS[i][1];
    if (nr < 0 || nr >= GRID_ROWS || nc < 0 || nc >= GRID_COLS) continue;
    const ch = grid[nr][nc];
    if (ch === '#' || ch === 'M') return true;
  }
  return false;
}

function isReachable(startCol, startRow, goalCol, goalRow) {
  if (startCol === goalCol && startRow === goalRow) return true;
  if (isSolidCell(startCol, startRow) || isSolidCell(goalCol, goalRow)) {
    return false;
  }
  bfsVisited.fill(0);
  const startIdx = startRow * GRID_COLS + startCol;
  const goalIdx = goalRow * GRID_COLS + goalCol;

  let head = 0;
  let tail = 0;
  bfsQueue[tail] = startIdx;
  bfsVisited[startIdx] = 1;
  tail += 1;

  while (head < tail) {
    const curr = bfsQueue[head];
    head += 1;
    if (curr === goalIdx) return true;

    const cr = (curr / GRID_COLS) | 0;
    const cc = curr % GRID_COLS;
    for (let i = 0; i < 4; i += 1) {
      const nc = cc + DIRS[i][0];
      const nr = cr + DIRS[i][1];
      if (isSolidCell(nc, nr)) continue;
      const nextIdx = nr * GRID_COLS + nc;
      if (bfsVisited[nextIdx] !== 0) continue;
      bfsVisited[nextIdx] = 1;
      bfsQueue[tail] = nextIdx;
      tail += 1;
    }
  }
  return false;
}

function buildSectorFromBlueprint(blueprintIdx, mirror) {
  const blueprint = SECTOR_BLUEPRINTS[blueprintIdx];
  const grid = blueprint.grid.map((row) => {
    const chars = row.split('');
    if (mirror) chars.reverse();
    return chars;
  });

  const breakerCandidates = [];
  let playerCell = null;
  let exitCell = null;

  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      const ch = grid[row][col];
      if (ch === 'b') {
        if (hasAdjacentWall(grid, col, row)) {
          breakerCandidates.push({ col, row });
        }
        grid[row][col] = '.';
      } else if (ch === 'P') {
        playerCell = { col, row };
      } else if (ch === 'X') {
        exitCell = { col, row };
      }
    }
  }

  shuffleInPlace(breakerCandidates);
  let chosenBreakers = [];
  const minCellSpacings = [8, 6, 4, 0];
  for (let s = 0; s < minCellSpacings.length; s += 1) {
    const minSpacing = minCellSpacings[s];
    chosenBreakers = [];
    for (let i = 0; i < breakerCandidates.length; i += 1) {
      const cand = breakerCandidates[i];
      let farEnough = true;
      for (let j = 0; j < chosenBreakers.length; j += 1) {
        const picked = chosenBreakers[j];
        const manhattan =
          Math.abs(cand.col - picked.col) + Math.abs(cand.row - picked.row);
        if (manhattan < minSpacing) {
          farEnough = false;
          break;
        }
      }
      if (farEnough) {
        chosenBreakers.push(cand);
        if (chosenBreakers.length === 3) break;
      }
    }
    if (chosenBreakers.length === 3) break;
  }

  for (let i = 0; i < chosenBreakers.length; i += 1) {
    const b = chosenBreakers[i];
    grid[b.row][b.col] = 'B';
  }

  // Commit grid temporarily so isSolidCell / hasLineOfSight / isReachable operate on it.
  activeGrid = grid;
  const suffix = mirror ? 'M' : '';
  activeSectorCode = `${blueprint.code}${suffix}`;

  if (!playerCell || !exitCell || chosenBreakers.length < 3) {
    return false;
  }

  // Pick randomized out-of-LOS Stalker spawn >= 10 units from player (preferring 11..16u).
  const px = cellToWorldX(playerCell.col);
  const pz = cellToWorldZ(playerCell.row);
  const preferredSpawns = [];
  const fallbackSpawns = [];
  for (let row = 1; row < GRID_ROWS - 1; row += 1) {
    for (let col = 1; col < GRID_COLS - 1; col += 1) {
      if (grid[row][col] !== '.') continue;
      const sx = cellToWorldX(col);
      const sz = cellToWorldZ(row);
      const dist = Math.hypot(sx - px, sz - pz);
      if (dist < 10.0) continue;
      if (hasLineOfSight(px, pz, sx, sz)) continue;
      if (!isReachable(playerCell.col, playerCell.row, col, row)) continue;
      if (dist <= 16.5) {
        preferredSpawns.push({ col, row });
      } else {
        fallbackSpawns.push({ col, row });
      }
    }
  }

  const spawnPool =
    preferredSpawns.length > 0 ? preferredSpawns : fallbackSpawns;
  if (spawnPool.length > 0) {
    const picked = spawnPool[Math.floor(Math.random() * spawnPool.length)];
    grid[picked.row][picked.col] = 'S';
  } else {
    grid[2][2] = 'S';
  }

  // Pick a central hub wall-mounted Security Override Terminal cell.
  let chosenOverride = null;
  let bestOverrideScore = Infinity;
  const breakerKeySet = new Set(
    chosenBreakers.map((b) => b.row * GRID_COLS + b.col),
  );
  for (let row = 3; row < GRID_ROWS - 3; row += 1) {
    for (let col = 3; col < GRID_COLS - 3; col += 1) {
      if (grid[row][col] !== '.') continue;
      if (breakerKeySet.has(row * GRID_COLS + col)) continue;
      if (playerCell && col === playerCell.col && row === playerCell.row) {
        continue;
      }
      if (exitCell && col === exitCell.col && row === exitCell.row) {
        continue;
      }

      let wallDx = 0;
      let wallDz = 0;
      let walkableNeighbors = 0;
      for (let i = 0; i < DIRS.length; i += 1) {
        const dc = DIRS[i][0];
        const dr = DIRS[i][1];
        const nch = grid[row + dr]?.[col + dc];
        if (nch === '#' && wallDx === 0 && wallDz === 0) {
          wallDx = dc;
          wallDz = dr;
        }
        if (nch !== '#' && nch !== 'M') {
          walkableNeighbors += 1;
        }
      }
      if ((wallDx === 0 && wallDz === 0) || walkableNeighbors < 2) continue;

      const centerDist = Math.hypot(col - 8.5, row - 8.5);
      const opennessBonus = walkableNeighbors >= 3 ? -1.4 : 0;
      const score = centerDist + opennessBonus;
      if (score < bestOverrideScore) {
        bestOverrideScore = score;
        chosenOverride = { col, row, wallDx, wallDz };
      }
    }
  }

  activeOverrideConfig = chosenOverride
    ? {
        col: chosenOverride.col,
        row: chosenOverride.row,
        x: cellToWorldX(chosenOverride.col),
        z: cellToWorldZ(chosenOverride.row),
        wallDx: chosenOverride.wallDx,
        wallDz: chosenOverride.wallDz,
      }
    : null;

  // Verify connectivity: Player -> all 3 Breakers, Override Terminal, and Exit Airlock.
  if (
    !activeOverrideConfig ||
    !isReachable(
      playerCell.col,
      playerCell.row,
      activeOverrideConfig.col,
      activeOverrideConfig.row,
    )
  ) {
    return false;
  }
  if (
    !isReachable(playerCell.col, playerCell.row, exitCell.col, exitCell.row)
  ) {
    return false;
  }
  for (let i = 0; i < chosenBreakers.length; i += 1) {
    const b = chosenBreakers[i];
    if (!isReachable(playerCell.col, playerCell.row, b.col, b.row)) {
      return false;
    }
  }
  return true;
}

/**
 * Generates a fresh, BFS-verified shuffled sector layout (avoiding back-to-back repeats).
 */
export function generateShuffledSector() {
  const candidates = [];
  for (let idx = 0; idx < SECTOR_BLUEPRINTS.length; idx += 1) {
    for (let m = 0; m <= 1; m += 1) {
      const mirror = m === 1;
      if (idx === lastBlueprintIdx && mirror === lastMirror) continue;
      candidates.push({ idx, mirror });
    }
  }
  shuffleInPlace(candidates);

  for (let i = 0; i < candidates.length; i += 1) {
    const { idx, mirror } = candidates[i];
    if (buildSectorFromBlueprint(idx, mirror)) {
      lastBlueprintIdx = idx;
      lastMirror = mirror;
      return activeSectorCode;
    }
  }

  buildSectorFromBlueprint(0, false);
  lastBlueprintIdx = 0;
  lastMirror = false;
  return activeSectorCode;
}

export function findSpawnPoint(marker) {
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      if (activeGrid[row][col] === marker) {
        return { x: cellToWorldX(col), z: cellToWorldZ(row), col, row };
      }
    }
  }
  return { x: 0, z: 0, col: 8, row: 8 };
}

/**
 * Finds all 3 Circuit Breaker cells ('B') and the wall face each box mounts onto.
 */
export function createBreakerConfigs() {
  const list = [];
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      if (activeGrid[row][col] !== 'B') continue;

      let wallDx = 0;
      let wallDz = -1;
      for (let i = 0; i < DIRS.length; i += 1) {
        const dc = DIRS[i][0];
        const dr = DIRS[i][1];
        if (isSolidCell(col + dc, row + dr)) {
          wallDx = dc;
          wallDz = dr;
          break;
        }
      }

      list.push({
        id: list.length + 1,
        col,
        row,
        x: cellToWorldX(col),
        z: cellToWorldZ(row),
        wallDx,
        wallDz,
      });
    }
  }
  return list;
}

export function findExitDoorConfig() {
  const spawn = findSpawnPoint('X');
  let wallDx = 0;
  let wallDz = -1;
  for (let i = 0; i < DIRS.length; i += 1) {
    const dc = DIRS[i][0];
    const dr = DIRS[i][1];
    if (isSolidCell(spawn.col + dc, spawn.row + dr)) {
      wallDx = dc;
      wallDz = dr;
      break;
    }
  }
  return { ...spawn, wallDx, wallDz };
}

/**
 * Returns the central hub Security Override Terminal placement for the active sector.
 */
export function createOverrideTerminalConfig() {
  if (activeOverrideConfig) {
    return { ...activeOverrideConfig };
  }
  const fallback = findNearestWalkableCell(8, 8);
  return {
    col: fallback.col,
    row: fallback.row,
    x: cellToWorldX(fallback.col),
    z: cellToWorldZ(fallback.row),
    wallDx: 0,
    wallDz: -1,
  };
}

/**
 * Places 3-4 wall-flush hiding lockers along open corridor/alcove walls without
 * blocking narrow 1-tile doorways, breakers, exit airlock, override terminal, or hazards.
 */
export function createLockerPlacements(hazards = []) {
  const player = findSpawnPoint('P');
  const exit = findSpawnPoint('X');
  const blockedKeys = new Set(hazards.map((h) => h.row * GRID_COLS + h.col));
  blockedKeys.add(player.row * GRID_COLS + player.col);
  blockedKeys.add(exit.row * GRID_COLS + exit.col);
  if (activeOverrideConfig) {
    blockedKeys.add(
      activeOverrideConfig.row * GRID_COLS + activeOverrideConfig.col,
    );
  }
  const breakerCoords = [];
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      const ch = activeGrid[row][col];
      if (ch === 'B' || ch === 'S' || ch === 'A') {
        blockedKeys.add(row * GRID_COLS + col);
      }
      if (ch === 'B') {
        breakerCoords.push({ x: cellToWorldX(col), z: cellToWorldZ(row) });
      }
    }
  }

  const candidates = [];
  for (let row = 2; row < GRID_ROWS - 2; row += 1) {
    for (let col = 2; col < GRID_COLS - 2; col += 1) {
      if (activeGrid[row][col] !== '.') continue;
      if (blockedKeys.has(row * GRID_COLS + col)) continue;

      const wx = cellToWorldX(col);
      const wz = cellToWorldZ(row);
      if (Math.hypot(wx - player.x, wz - player.z) < 3.0) continue;
      if (
        activeOverrideConfig &&
        Math.hypot(wx - activeOverrideConfig.x, wz - activeOverrideConfig.z) <
          3.0
      ) {
        continue;
      }
      let nearBreaker = false;
      for (let b = 0; b < breakerCoords.length; b += 1) {
        if (
          Math.hypot(wx - breakerCoords[b].x, wz - breakerCoords[b].z) < 2.8
        ) {
          nearBreaker = true;
          break;
        }
      }
      if (nearBreaker) continue;

      let walkableNeighbors = 0;
      for (let i = 0; i < 4; i += 1) {
        if (!isSolidCell(col + DIRS[i][0], row + DIRS[i][1])) {
          walkableNeighbors += 1;
        }
      }
      // Require >= 3 walkable neighbors so a locker never narrows a 1-tile bottleneck.
      if (walkableNeighbors < 3) continue;

      for (let i = 0; i < 4; i += 1) {
        const wdx = DIRS[i][0];
        const wdz = DIRS[i][1];
        if (getCellChar(col + wdx, row + wdz) !== '#') continue;
        const frontCh = getCellChar(col - wdx, row - wdz);
        if (frontCh === '#' || frontCh === 'M' || frontCh === 'A') continue;
        candidates.push({ col, row, wallDx: wdx, wallDz: wdz });
        break;
      }
    }
  }

  shuffleInPlace(candidates);
  const targetCount = 3 + Math.floor(Math.random() * 2); // 3..4 lockers
  const chosen = [];
  const spacings = [6.0, 4.6];

  for (let s = 0; s < spacings.length && chosen.length < targetCount; s += 1) {
    const minDist = spacings[s];
    for (
      let i = 0;
      i < candidates.length && chosen.length < targetCount;
      i += 1
    ) {
      const c = candidates[i];
      if (chosen.some((p) => p.col === c.col && p.row === c.row)) continue;

      const cx = cellToWorldX(c.col);
      const cz = cellToWorldZ(c.row);
      let tooClose = false;
      for (let j = 0; j < chosen.length; j += 1) {
        if (Math.hypot(cx - chosen[j].cellX, cz - chosen[j].cellZ) < minDist) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const outDx = -c.wallDx;
      const outDz = -c.wallDz;
      const lx = cx + c.wallDx * 0.54;
      const lz = cz + c.wallDz * 0.54;
      const insideX = lx - outDx * 0.06;
      const insideZ = lz - outDz * 0.06;
      const frontX = lx + outDx * 1.05;
      const frontZ = lz + outDz * 1.05;
      const facingYaw = Math.atan2(-outDx, -outDz);

      chosen.push({
        id: chosen.length + 1,
        col: c.col,
        row: c.row,
        cellX: cx,
        cellZ: cz,
        x: lx,
        z: lz,
        wallDx: c.wallDx,
        wallDz: c.wallDz,
        outDx,
        outDz,
        insideX,
        insideZ,
        frontX,
        frontZ,
        facingYaw,
        radius: 0.48,
      });
    }
  }

  return chosen;
}

export function createAlcoveLightCoords() {
  const alcoves = [];
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      if (activeGrid[row][col] !== 'A') continue;
      let doorDx = 0;
      let doorDz = 0;
      for (let i = 0; i < DIRS.length; i += 1) {
        const dc = DIRS[i][0];
        const dr = DIRS[i][1];
        if (!isSolidCell(col + dc, row + dr)) {
          doorDx = dc;
          doorDz = dr;
          break;
        }
      }
      alcoves.push({
        col,
        row,
        x: cellToWorldX(col),
        z: cellToWorldZ(row),
        doorX: cellToWorldX(col + doorDx),
        doorZ: cellToWorldZ(row + doorDz),
        doorHorizontal: doorDx !== 0,
      });
    }
  }
  return alcoves;
}

function findNearestWalkableCell(targetCol, targetRow) {
  let best = null;
  let bestDist = Infinity;
  for (let row = 1; row < GRID_ROWS - 1; row += 1) {
    for (let col = 1; col < GRID_COLS - 1; col += 1) {
      if (isSolidCell(col, row) || activeGrid[row][col] === 'A') continue;
      const d = Math.hypot(col - targetCol, row - targetRow);
      if (d < bestDist) {
        bestDist = d;
        best = { col, row };
      }
    }
  }
  return best || { col: 8, row: 8 };
}

export function createCorridorLightCoords() {
  const anchors = [
    { col: 4, row: 5, color: 0x883322 },
    { col: 13, row: 5, color: 0x557788 },
    { col: 8, row: 8, color: 0x557788 },
    { col: 4, row: 11, color: 0x557788 },
    { col: 13, row: 11, color: 0x883322 },
  ];
  const result = [];
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i];
    const cell = findNearestWalkableCell(a.col, a.row);
    result.push({
      col: cell.col,
      row: cell.row,
      x: cellToWorldX(cell.col),
      z: cellToWorldZ(cell.row),
      color: a.color,
    });
  }
  return result;
}

export function createRoamNodes() {
  const targets = [
    [2, 2],
    [8, 2],
    [15, 2],
    [4, 5],
    [13, 5],
    [8, 7],
    [4, 11],
    [13, 11],
    [3, 14],
    [14, 14],
  ];
  const nodes = [];
  const seen = new Set();
  for (let i = 0; i < targets.length; i += 1) {
    const cell = findNearestWalkableCell(targets[i][0], targets[i][1]);
    const key = cell.row * GRID_COLS + cell.col;
    if (seen.has(key)) continue;
    seen.add(key);
    nodes.push({
      col: cell.col,
      row: cell.row,
      x: cellToWorldX(cell.col),
      z: cellToWorldZ(cell.row),
    });
  }
  return nodes;
}

/**
 * Picks 4-6 floor hazard patches ('GLASS' / 'WATER') on shortcut corridors/junctions,
 * keeping clear spacing from player spawn and keeping adjacent/alternate lanes open.
 */
export function createHazardPlacements() {
  const player = findSpawnPoint('P');
  const candidates = [];

  for (let row = 2; row < GRID_ROWS - 2; row += 1) {
    for (let col = 2; col < GRID_COLS - 2; col += 1) {
      if (activeGrid[row][col] !== '.') continue;
      const wx = cellToWorldX(col);
      const wz = cellToWorldZ(row);
      const dPlayer = Math.hypot(wx - player.x, wz - player.z);
      if (dPlayer < 5.0) continue;

      let walkableNeighbors = 0;
      for (let i = 0; i < 4; i += 1) {
        if (!isSolidCell(col + DIRS[i][0], row + DIRS[i][1])) {
          walkableNeighbors += 1;
        }
      }
      // Prefer open junctions / multi-lane corridors so players can route around or freeze cleanly.
      if (walkableNeighbors < 3) continue;
      candidates.push({ col, row, x: wx, z: wz });
    }
  }

  shuffleInPlace(candidates);
  const targetCount = 4 + Math.floor(Math.random() * 3); // 4..6 patches
  const chosen = [];

  for (
    let i = 0;
    i < candidates.length && chosen.length < targetCount;
    i += 1
  ) {
    const c = candidates[i];
    let wellSpaced = true;
    for (let j = 0; j < chosen.length; j += 1) {
      if (Math.hypot(c.x - chosen[j].x, c.z - chosen[j].z) < 4.5) {
        wellSpaced = false;
        break;
      }
    }
    if (!wellSpaced) continue;

    chosen.push({
      type: chosen.length % 2 === 0 ? 'GLASS' : 'WATER',
      col: c.col,
      row: c.row,
      x: c.x,
      z: c.z,
      radius: 0.92,
      rot: Math.random() * Math.PI * 2,
    });
  }

  return chosen;
}

/**
 * Picks snag-free corner locations for barrels/crates plus flush wall valve manifolds.
 */
export function createPropPlacements(hazards = [], lockers = []) {
  const hazardKeys = new Set(hazards.map((h) => h.row * GRID_COLS + h.col));
  for (let i = 0; i < lockers.length; i += 1) {
    hazardKeys.add(lockers[i].row * GRID_COLS + lockers[i].col);
  }
  if (activeOverrideConfig) {
    hazardKeys.add(
      activeOverrideConfig.row * GRID_COLS + activeOverrideConfig.col,
    );
  }
  const cornerProps = [];
  const wallValves = [];
  const usedCornerCells = new Set();

  const cornerChecks = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  const cornerCandidates = [];
  const valveCandidates = [];

  for (let row = 1; row < GRID_ROWS - 1; row += 1) {
    for (let col = 1; col < GRID_COLS - 1; col += 1) {
      if (activeGrid[row][col] !== '.') continue;
      if (hazardKeys.has(row * GRID_COLS + col)) continue;

      let walkableNeighbors = 0;
      for (let i = 0; i < 4; i += 1) {
        if (!isSolidCell(col + DIRS[i][0], row + DIRS[i][1])) {
          walkableNeighbors += 1;
        }
      }

      // Corner props: only tuck into inside walls where two orthogonal '#' sides meet.
      if (walkableNeighbors >= 2) {
        for (let k = 0; k < cornerChecks.length; k += 1) {
          const dx = cornerChecks[k][0];
          const dz = cornerChecks[k][1];
          const chX = getCellChar(col + dx, row);
          const chZ = getCellChar(col, row + dz);
          if (chX === '#' && chZ === '#') {
            cornerCandidates.push({ col, row, dx, dz });
            break;
          }
        }
      }

      // Wall valves: mount flush on straight concrete walls away from corners.
      if (walkableNeighbors >= 2) {
        for (let i = 0; i < 4; i += 1) {
          const wdx = DIRS[i][0];
          const wdz = DIRS[i][1];
          if (getCellChar(col + wdx, row + wdz) === '#') {
            valveCandidates.push({ col, row, wallDx: wdx, wallDz: wdz });
            break;
          }
        }
      }
    }
  }

  shuffleInPlace(cornerCandidates);
  for (
    let i = 0;
    i < cornerCandidates.length && cornerProps.length < 7;
    i += 1
  ) {
    const cc = cornerCandidates[i];
    const key = cc.row * GRID_COLS + cc.col;
    if (usedCornerCells.has(key)) continue;

    let tooClose = false;
    const cx = cellToWorldX(cc.col);
    const cz = cellToWorldZ(cc.row);
    for (let j = 0; j < cornerProps.length; j += 1) {
      if (
        Math.hypot(cx - cornerProps[j].cellX, cz - cornerProps[j].cellZ) < 4.5
      ) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    usedCornerCells.add(key);
    const isCrate = cornerProps.length % 3 === 1;
    cornerProps.push({
      kind: isCrate ? 'CRATE' : 'BARREL',
      cellX: cx,
      cellZ: cz,
      x: cx + cc.dx * 0.58,
      z: cz + cc.dz * 0.58,
      dx: cc.dx,
      dz: cc.dz,
      radius: isCrate ? 0.34 : 0.28,
      rotY: Math.random() * 0.45,
    });
  }

  shuffleInPlace(valveCandidates);
  for (let i = 0; i < valveCandidates.length && wallValves.length < 5; i += 1) {
    const vc = valveCandidates[i];
    const key = vc.row * GRID_COLS + vc.col;
    if (usedCornerCells.has(key)) continue;
    const vx = cellToWorldX(vc.col);
    const vz = cellToWorldZ(vc.row);
    let tooClose = false;
    for (let j = 0; j < wallValves.length; j += 1) {
      if (Math.hypot(vx - wallValves[j].x, vz - wallValves[j].z) < 5.0) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    wallValves.push({
      x: vx,
      z: vz,
      wallDx: vc.wallDx,
      wallDz: vc.wallDz,
    });
  }

  return { cornerProps, wallValves };
}

/**
 * Picks a dynamic roam node index, avoiding `lastIdx` and biasing toward
 * the player's half of the facility so tailing the Stalker forever is risky.
 */
export function pickRoamTargetIndex(
  nodes,
  stalkerX,
  stalkerZ,
  playerX,
  playerZ,
  lastIdx,
) {
  let bestIdx = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < nodes.length; i += 1) {
    if (i === lastIdx) continue;
    const node = nodes[i];
    const dStalker = Math.hypot(node.x - stalkerX, node.z - stalkerZ);
    if (dStalker < 5.0) continue;

    const dPlayer = Math.hypot(node.x - playerX, node.z - playerZ);
    // Soft bias toward nodes in the player's general half (4m..18m from player) plus random jitter.
    const playerBias = Math.max(0, 18 - Math.abs(dPlayer - 9)) * 0.45;
    const score = playerBias + Math.random() * 7.5;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/**
 * Pre-allocates a reusable path buffer for zero-allocation BFS calls in update().
 */
export function createPathBuffer() {
  const cells = Array.from({ length: TOTAL_CELLS }, () => ({
    col: 0,
    row: 0,
    x: 0,
    z: 0,
  }));
  return { cells, length: 0 };
}

/**
 * Zero-allocation grid BFS pathfinder. Writes sequential walkable cells from
 * (startCol, startRow) to (goalCol, goalRow) into `outPath` and returns path length.
 */
export function findPath(startCol, startRow, goalCol, goalRow, outPath) {
  outPath.length = 0;

  if (startCol === goalCol && startRow === goalRow) {
    return 0;
  }
  if (isSolidCell(startCol, startRow) || isSolidCell(goalCol, goalRow)) {
    return 0;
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
    return 0;
  }

  let revLen = 0;
  let stepIdx = goalIdx;
  while (stepIdx !== -1 && stepIdx !== startIdx) {
    bfsReverse[revLen] = stepIdx;
    revLen += 1;
    stepIdx = bfsParent[stepIdx];
  }

  for (let i = 0; i < revLen; i += 1) {
    const cellIdx = bfsReverse[revLen - 1 - i];
    const row = (cellIdx / GRID_COLS) | 0;
    const col = cellIdx % GRID_COLS;
    const slot = outPath.cells[i];
    slot.col = col;
    slot.row = row;
    slot.x = cellToWorldX(col);
    slot.z = cellToWorldZ(row);
  }
  outPath.length = revLen;
  return revLen;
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
