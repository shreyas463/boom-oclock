import {
  criticalMass,
  idx,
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
  const teamOf = new Map<string, TeamId>();

  for (const p of placements) {
    const s = (stats[p.playerId] ??= { chargesPlaced: 0, tilesHelped: 0, longestChain: 0 });
    s.chargesPlaced += 1;
    influence[idx(p.x, p.y, size)].add(p.playerId);
    if (!teamOf.has(p.playerId)) teamOf.set(p.playerId, p.team);
  }

  const count = size * size;
  const team = start.map((c) => c.team);
  const charge = Int16Array.from(start.map((c) => c.charge));
  const startTeam = start.map((c) => c.team);
  const chain: Record<string, number> = {};
  const crit = new Int8Array(count);
  const neigh: number[][] = Array.from({ length: count }, () => []);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = idx(x, y, size);
      crit[i] = criticalMass(x, y, size);
      neigh[i] = neighbors(x, y, size).map((n) => idx(n.x, n.y, size));
    }
  }

  let guard = 0;
  const seen = new Set<number>([flatHash(team, charge)]);
  while (guard++ < 800) {
    const blasts: number[] = [];
    for (let i = 0; i < count; i++) {
      if (team[i] && charge[i] >= crit[i] && charge[i] > 0) blasts.push(i);
    }
    if (blasts.length === 0) break;

    const incoming = new Map<number, Map<TeamId, number>>();
    const incomingPlayers = new Map<number, Set<string>>();

    for (const i of blasts) {
      const blastTeam = team[i]!;
      for (const playerId of influence[i]) {
        chain[playerId] = (chain[playerId] ?? 0) + 1;
      }
      charge[i] -= crit[i];
      if (charge[i] <= 0) {
        charge[i] = 0;
        team[i] = null;
      }
      for (const ni of neigh[i]) {
        let bag = incoming.get(ni);
        if (!bag) {
          bag = new Map();
          incoming.set(ni, bag);
        }
        bag.set(blastTeam, (bag.get(blastTeam) ?? 0) + 1);
        let set = incomingPlayers.get(ni);
        if (!set) {
          set = new Set();
          incomingPlayers.set(ni, set);
        }
        for (const playerId of influence[i]) set.add(playerId);
      }
    }

    for (const [ni, bag] of incoming) {
      let add = 0;
      for (const n of bag.values()) add += n;
      charge[ni] += add;
      team[ni] = ownerAfter(team[ni], bag);
      const set = incomingPlayers.get(ni);
      if (set) for (const playerId of set) influence[ni].add(playerId);
    }

    const key = flatHash(team, charge);
    if (seen.has(key) || guard >= 800) {
      for (let i = 0; i < count; i++) {
        if (team[i] && charge[i] >= crit[i] && charge[i] > 0) charge[i] = Math.max(0, crit[i] - 1);
      }
      break;
    }
    seen.add(key);
  }

  for (const [playerId, s] of Object.entries(stats)) {
    const playerTeam = teamOf.get(playerId);
    let helped = 0;
    for (let i = 0; i < count; i++) {
      if (playerTeam && team[i] === playerTeam && startTeam[i] !== playerTeam && influence[i].has(playerId)) {
        helped++;
      }
    }
    s.tilesHelped = helped;
    s.longestChain = chain[playerId] ?? 0;
  }
  return stats;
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

function ownerAfter(current: TeamId | null, incoming: Map<TeamId, number>): TeamId | null {
  if (incoming.size === 0) return current;
  let best = 0;
  for (const n of incoming.values()) best = Math.max(best, n);
  const leaders = [...incoming.entries()].filter(([, n]) => n === best).map(([t]) => t);
  if (leaders.length === 1) return leaders[0];
  if (current && leaders.includes(current)) return current;
  return leaders.sort()[0] ?? current;
}
