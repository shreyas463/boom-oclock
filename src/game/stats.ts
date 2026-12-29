import {
  cloneBoard,
  criticalMass,
  idx,
  isArmed,
  neighbors,
  type Board,
  type TeamId,
} from "./engine";
import { BOARD_SIZE } from "./constants";

export type PlacementRecord = {
  playerId: string;
  team: TeamId;
  x: number;
  y: number;
};

export type PersonalStats = {
  chargesPlaced: number;
  tilesHelped: number;
  longestChain: number;
};

/**
 * Replay the same simultaneous waves as the resolver, tracking which players
 * placed charge that later rode along with a blast.
 */
export function scorePlayers(
  start: Board,
  placements: PlacementRecord[],
  size = BOARD_SIZE,
): Record<string, PersonalStats> {
  const stats: Record<string, PersonalStats> = {};
  const influence: Array<Set<string>> = Array.from({ length: start.length }, () => new Set());

  for (const p of placements) {
    const s = (stats[p.playerId] ??= { chargesPlaced: 0, tilesHelped: 0, longestChain: 0 });
    s.chargesPlaced += 1;
    influence[idx(p.x, p.y, size)].add(p.playerId);
  }

  let board = cloneBoard(start);
  const chain: Record<string, number> = {};
  let guard = 0;
  const seen = new Set<string>([boardKey(board)]);
  while (guard++ < 800) {
    const blasts: Array<{ x: number; y: number; team: TeamId; i: number }> = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = idx(x, y, size);
        const cell = board[i];
        if (cell.team && isArmed(cell, x, y, size)) blasts.push({ x, y, team: cell.team, i });
      }
    }
    if (blasts.length === 0) break;

    const next = cloneBoard(board);
    const incoming = new Map<number, Map<TeamId, number>>();
    const incomingPlayers = new Map<number, Set<string>>();

    for (const blast of blasts) {
      for (const playerId of influence[blast.i]) {
        chain[playerId] = (chain[playerId] ?? 0) + 1;
      }
      const crit = criticalMass(blast.x, blast.y, size);
      next[blast.i].charge -= crit;
      if (next[blast.i].charge <= 0) {
        next[blast.i].charge = 0;
        next[blast.i].team = null;
      }
      for (const n of neighbors(blast.x, blast.y, size)) {
        const ni = idx(n.x, n.y, size);
        let bag = incoming.get(ni);
        if (!bag) {
          bag = new Map();
          incoming.set(ni, bag);
        }
        bag.set(blast.team, (bag.get(blast.team) ?? 0) + 1);
        let set = incomingPlayers.get(ni);
        if (!set) {
          set = new Set();
          incomingPlayers.set(ni, set);
        }
        for (const playerId of influence[blast.i]) set.add(playerId);
      }
    }

    for (const [ni, bag] of incoming) {
      let add = 0;
      for (const n of bag.values()) add += n;
      next[ni].charge += add;
      next[ni].team = ownerAfter(next[ni].team, bag);
      const set = incomingPlayers.get(ni);
      if (set) for (const playerId of set) influence[ni].add(playerId);
    }
    board = next;
    const key = boardKey(board);
    if (seen.has(key) || guard >= 800) {
      board = settleArmed(board, size);
      break;
    }
    seen.add(key);
  }

  for (const [playerId, s] of Object.entries(stats)) {
    const team = placements.find((p) => p.playerId === playerId)?.team;
    let helped = 0;
    for (let i = 0; i < board.length; i++) {
      if (team && board[i].team === team && start[i].team !== team && influence[i].has(playerId)) {
        helped++;
      }
    }
    s.tilesHelped = helped;
    s.longestChain = chain[playerId] ?? 0;
  }
  return stats;
}

function boardKey(board: Board): string {
  let key = "";
  for (const cell of board) key += `${cell.team ?? ""}:${cell.charge};`;
  return key;
}

function settleArmed(board: Board, size: number): Board {
  const next = cloneBoard(board);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = idx(x, y, size);
      const cell = next[i];
      if (cell.team && isArmed(cell, x, y, size)) cell.charge = Math.max(0, criticalMass(x, y, size) - 1);
    }
  }
  return next;
}

function ownerAfter(current: TeamId | null, incoming: Map<TeamId, number>): TeamId | null {
  if (incoming.size === 0) return current;
  let best = 0;
  for (const n of incoming.values()) best = Math.max(best, n);
  const leaders = [...incoming.entries()].filter(([, n]) => n === best).map(([t]) => t);
  if (leaders.length === 1) return leaders[0];
  if (current && leaders.includes(current)) return current;
  return leaders.sort()[0] ?? current;
}
