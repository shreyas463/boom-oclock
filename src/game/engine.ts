import { BOARD_COLS, BOARD_ROWS, CELL_COUNT } from "./constants";

export type TeamId = string;

export type Cell = {
  team: TeamId | null;
  charge: number;
};

export type Board = Cell[];

export type Blast = {
  x: number;
  y: number;
  team: TeamId;
};

export type Wave = {
  index: number;
  blasts: Blast[];
  /** Board snapshot after this wave resolves. */
  board: Board;
};

export type DetonationResult = {
  waves: Wave[];
  board: Board;
  tilesFlipped: number;
  biggestChain: number;
  chainBySeed: Record<string, number>;
};

export function idx(x: number, y: number, cols = BOARD_COLS): number {
  return y * cols + x;
}

export function coords(i: number, cols = BOARD_COLS): { x: number; y: number } {
  return { x: i % cols, y: Math.floor(i / cols) };
}

export function neighbors(
  x: number,
  y: number,
  cols = BOARD_COLS,
  rows = cols === BOARD_COLS ? BOARD_ROWS : cols,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  if (x > 0) out.push({ x: x - 1, y });
  if (x < cols - 1) out.push({ x: x + 1, y });
  if (y > 0) out.push({ x, y: y - 1 });
  if (y < rows - 1) out.push({ x, y: y + 1 });
  return out;
}

export function criticalMass(x: number, y: number, cols = BOARD_COLS, rows = cols === BOARD_COLS ? BOARD_ROWS : cols): number {
  return neighbors(x, y, cols, rows).length;
}

export function emptyBoard(cols = BOARD_COLS, rows = cols === BOARD_COLS ? BOARD_ROWS : cols): Board {
  return Array.from({ length: cols * rows }, () => ({ team: null, charge: 0 }));
}

export function cloneBoard(board: Board): Board {
  return board.map((c) => ({ team: c.team, charge: c.charge }));
}

export function isArmed(cell: Cell, x: number, y: number, cols = BOARD_COLS, rows = cols === BOARD_COLS ? BOARD_ROWS : cols): boolean {
  return cell.charge > 0 && cell.charge >= criticalMass(x, y, cols, rows);
}

export function canPlace(
  board: Board,
  x: number,
  y: number,
  team: TeamId,
  cols = BOARD_COLS,
  rows = cols === BOARD_COLS ? BOARD_ROWS : cols,
): boolean {
  if (x < 0 || y < 0 || x >= cols || y >= rows) return false;
  const cell = board[idx(x, y, cols)];
  return cell.team === null || cell.team === team;
}

export function placeCharge(board: Board, x: number, y: number, team: TeamId, cols = BOARD_COLS, rows = cols === BOARD_COLS ? BOARD_ROWS : cols): Board {
  if (!canPlace(board, x, y, team, cols, rows)) {
    throw new Error("illegal placement");
  }
  const next = cloneBoard(board);
  const cell = next[idx(x, y, cols)];
  cell.team = team;
  cell.charge += 1;
  return next;
}

export function placeChargeInPlace(board: Board, x: number, y: number, team: TeamId, cols = BOARD_COLS, rows = cols === BOARD_COLS ? BOARD_ROWS : cols): void {
  if (!canPlace(board, x, y, team, cols, rows)) {
    throw new Error("illegal placement");
  }
  const cell = board[idx(x, y, cols)];
  cell.team = team;
  cell.charge += 1;
}

/** Place one orb, then explode immediately if that tile reached critical mass. */
export function applyMove(
  board: Board,
  x: number,
  y: number,
  team: TeamId,
  cols = BOARD_COLS,
  rows = cols === BOARD_COLS ? BOARD_ROWS : cols,
): DetonationResult & { placed: Board } {
  const placed = placeCharge(board, x, y, team, cols, rows);
  const result = resolveDetonation(placed, cols, rows);
  return { ...result, placed };
}

function ownerAfterWave(
  current: TeamId | null,
  incoming: Map<TeamId, number>,
): TeamId | null {
  if (incoming.size === 0) return current;
  let best = 0;
  for (const n of incoming.values()) best = Math.max(best, n);
  const leaders = [...incoming.entries()].filter(([, n]) => n === best).map(([t]) => t);
  if (leaders.length === 1) return leaders[0];
  if (current && leaders.includes(current)) return current;
  return leaders.sort()[0] ?? current;
}

/**
 * Resolve Chain Reaction until the board is stable.
 * Waves are simultaneous: every armed cell blasts in the same wave.
 * A blast spends `criticalMass` charge, keeps any remainder, and sends one
 * orb to each neighbor, converting that neighbor.
 * If several teams hit the same cell in one wave, the team that sent the most
 * orbs takes it. Ties keep the current owner when that owner is tied, otherwise
 * the lexicographically smallest team id wins. That rule is deterministic.
 */
export function resolveDetonation(
  input: Board,
  cols = BOARD_COLS,
  rows = cols === BOARD_COLS ? BOARD_ROWS : cols,
  recordWaves = true,
  seeds?: Array<TeamId | null>,
): DetonationResult {
  const count = cols * rows;
  const team = input.map((c) => c.team);
  const charge = Int16Array.from(input.map((c) => c.charge));
  const waves: Wave[] = [];
  const seedOwner = seeds ? seeds.slice() : team.slice();
  const chainBySeed: Record<string, number> = {};
  let biggestChain = 0;
  let guard = 0;
  const seen = new Set<number>([flatHash(team, charge)]);
  const crit = new Int8Array(count);
  const neigh: number[][] = Array.from({ length: count }, () => []);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = idx(x, y, cols);
      crit[i] = criticalMass(x, y, cols, rows);
      neigh[i] = neighbors(x, y, cols, rows).map((n) => idx(n.x, n.y, cols));
    }
  }

  while (guard++ < 800) {
    const blasts: Blast[] = [];
    for (let i = 0; i < count; i++) {
      if (team[i] && charge[i] >= crit[i] && charge[i] > 0) {
        blasts.push({ x: i % cols, y: Math.floor(i / cols), team: team[i]! });
      }
    }
    if (blasts.length === 0) break;

    const incoming = new Map<number, Map<TeamId, number>>();
    const seedHits = new Map<number, Set<string>>();

    for (const blast of blasts) {
      const i = idx(blast.x, blast.y, cols);
      charge[i] -= crit[i];
      if (charge[i] <= 0) {
        charge[i] = 0;
        team[i] = null;
      }
      const lineage = seedOwner[i] ?? blast.team;
      chainBySeed[lineage] = (chainBySeed[lineage] ?? 0) + 1;
      biggestChain = Math.max(biggestChain, chainBySeed[lineage]);

      for (const ni of neigh[i]) {
        let bag = incoming.get(ni);
        if (!bag) {
          bag = new Map();
          incoming.set(ni, bag);
        }
        bag.set(blast.team, (bag.get(blast.team) ?? 0) + 1);
        let seedsHit = seedHits.get(ni);
        if (!seedsHit) {
          seedsHit = new Set();
          seedHits.set(ni, seedsHit);
        }
        seedsHit.add(lineage);
      }
    }

    for (const [ni, bag] of incoming) {
      let gained = 0;
      for (const n of bag.values()) gained += n;
      charge[ni] += gained;
      team[ni] = ownerAfterWave(team[ni], bag);
      const hits = seedHits.get(ni);
      if (hits && hits.size > 0) seedOwner[ni] = [...hits].sort()[0];
    }

    if (recordWaves) waves.push({ index: waves.length, blasts, board: materialize(team, charge) });
    const key = flatHash(team, charge);
    if (seen.has(key) || guard >= 800) {
      for (let i = 0; i < count; i++) {
        if (team[i] && charge[i] >= crit[i] && charge[i] > 0) charge[i] = Math.max(0, crit[i] - 1);
      }
      if (recordWaves) waves.push({ index: waves.length, blasts: [], board: materialize(team, charge) });
      break;
    }
    seen.add(key);
  }

  const board = materialize(team, charge);
  let tilesFlipped = 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i].team && board[i].team !== input[i].team) tilesFlipped++;
  }

  return { waves, board, tilesFlipped, biggestChain, chainBySeed };
}

function materialize(team: Array<TeamId | null>, charge: Int16Array): Board {
  const board: Board = new Array(team.length);
  for (let i = 0; i < team.length; i++) board[i] = { team: team[i], charge: charge[i] };
  return board;
}

function flatHash(team: Array<TeamId | null>, charge: Int16Array): number {
  let hash = 2166136261;
  for (let i = 0; i < team.length; i++) {
    const code = team[i] ?? "";
    for (let c = 0; c < code.length; c++) hash = Math.imul(hash ^ code.charCodeAt(c), 16777619);
    hash = Math.imul(hash ^ (charge[i] + 1), 16777619);
  }
  return hash >>> 0;
}

/** A saturated board can cycle forever. Drop armed tiles below critical mass so the round can finish. */
export function countTiles(board: Board): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const cell of board) {
    if (!cell.team) continue;
    counts[cell.team] = (counts[cell.team] ?? 0) + 1;
  }
  return counts;
}

export function encodeBoard(board: Board, teamIndex: Map<TeamId, number>): Uint8Array {
  const out = new Uint8Array(board.length * 2);
  for (let i = 0; i < board.length; i++) {
    const team = board[i].team;
    out[i * 2] = team ? (teamIndex.get(team) ?? 0) : 0;
    out[i * 2 + 1] = Math.min(255, board[i].charge);
  }
  return out;
}

export function decodeBoard(bytes: Uint8Array, teams: TeamId[]): Board {
  const board: Board = [];
  for (let i = 0; i < bytes.length; i += 2) {
    const t = bytes[i];
    board.push({
      team: t === 0 ? null : (teams[t] ?? null),
      charge: bytes[i + 1],
    });
  }
  return board;
}

export function diffBoard(prev: Board, next: Board): number[] {
  const diff: number[] = [];
  for (let i = 0; i < next.length; i++) {
    if (prev[i].team !== next[i].team || prev[i].charge !== next[i].charge) {
      diff.push(i);
    }
  }
  return diff;
}

export { CELL_COUNT };
