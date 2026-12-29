import {
  BOARD_SIZE,
  BOT_PLAYER_THRESHOLD,
  BOT_TEAMS,
  CHARGE_REGEN_MS,
  DEFAULT_ROUND_MS,
  MAX_CHARGES,
  PUBLIC_BOARD_ID,
  RESULTS_MS,
} from "../game/constants";
import { countryByCode, TEAM_PALETTE } from "../game/countries";
import {
  canPlace,
  cloneBoard,
  countTiles,
  emptyBoard,
  idx,
  placeChargeInPlace,
  resolveDetonation,
  type Board,
} from "../game/engine";
import { scorePlayers, type PersonalStats } from "../game/stats";
import { sql } from "../lib/db";

export type Phase = "countdown" | "detonating" | "results";

export type TeamInfo = {
  code: string;
  name: string;
  flag: string;
  color: string;
  bot?: boolean;
};

export type RecentPlacement = {
  x: number;
  y: number;
  team: string;
  at: number;
};

export type RoundSummary = {
  id: string;
  roundNumber: number;
  winner: string | null;
  standings: Array<{ team: string; tiles: number }>;
  tilesFlipped: number;
  biggestChain: number;
  createdAt: string;
};

type PlayerRow = {
  id: string;
  country: string;
  charges: number;
  chargeAt: number;
  lastSeen: number;
};

type LiveBoard = {
  id: string;
  kind: "public" | "private";
  inviteCode: string | null;
  roundMs: number;
  roundNumber: number;
  phase: Phase;
  phaseEndsAt: number;
  version: number;
  board: Board;
  startBoard: Board | null;
  teams: TeamInfo[];
  recent: RecentPlacement[];
  placements: Array<{ playerId: string; team: string; x: number; y: number }>;
  placedTeams: Set<string>;
  tilesFlipped: number;
  biggestChain: number;
  playerStats: Record<string, PersonalStats>;
  blastId: number;
  blastAt: number;
  finishing: boolean;
  lastResult: null | {
    id: string;
    winner: string | null;
    standings: Array<{ team: string; tiles: number }>;
    tilesFlipped: number;
    biggestChain: number;
    playerStats: Record<string, PersonalStats>;
    finalBoard: Board;
  };
  players: Map<string, PlayerRow>;
  botCursor: number;
  lastBotAt: number;
  dirty: boolean;
  persistTimer: ReturnType<typeof setTimeout> | null;
  pendingPlayers: Map<string, PlayerRow>;
  pendingPlacements: Array<{ playerId: string; team: string; x: number; y: number; at: number; roundNumber: number }>;
  flushTimer: ReturnType<typeof setTimeout> | null;
  pendingBroadcast: boolean;
  sharedJson: string | null;
  sharedJsonVersion: number;
  knownPlayers: Set<string>;
};

type Hub = {
  boards: Map<string, LiveBoard>;
  listeners: Map<string, Set<(payload: unknown) => void>>;
  rates: Map<string, number[]>;
  loaded: Promise<void> | null;
  ticker: ReturnType<typeof setInterval> | null;
};

const hub = globalThis as unknown as { __boom?: Hub };

const readCache = {
  history: new Map<string, { at: number; value: RoundSummary[] }>(),
  leaderboard: null as null | { at: number; value: Array<{ team: string; wins: number; tiles: number }> },
  rounds: new Map<string, unknown>(),
};

function getHub(): Hub {
  if (!hub.__boom) {
    hub.__boom = {
      boards: new Map(),
      listeners: new Map(),
      rates: new Map(),
      loaded: null,
      ticker: null,
    };
  }
  return hub.__boom;
}

export function roundLengthMs(kind: "public" | "private", custom?: number): number {
  const dev = Number(process.env.BOOM_ROUND_MS ?? "");
  if (kind === "public" && Number.isFinite(dev) && dev >= 8_000) return dev;
  if (kind === "private" && custom) return custom;
  return DEFAULT_ROUND_MS;
}

function now(): number {
  return Date.now();
}

function teamInfo(code: string): TeamInfo {
  const bot = BOT_TEAMS.find((b) => b.code === code);
  if (bot) return { ...bot, bot: true };
  const c = countryByCode(code);
  if (c) return { code: c.code, name: c.name, flag: c.flag, color: c.color };
  return { code, name: code, flag: "🏳️", color: "#cccccc" };
}

function uniqueColor(live: LiveBoard, preferred: string): string {
  const used = new Set(live.teams.map((team) => team.color.toLowerCase()));
  if (!used.has(preferred.toLowerCase())) return preferred;
  for (const color of TEAM_PALETTE) {
    if (!used.has(color.toLowerCase())) return color;
  }
  const hue = (live.teams.length * 47) % 360;
  return `hsl(${hue} 85% 58%)`;
}

function ensureTeam(live: LiveBoard, code: string): void {
  if (live.teams.some((t) => t.code === code)) return;
  const info = teamInfo(code);
  info.color = uniqueColor(live, info.color);
  live.teams.push(info);
}

function regen(player: PlayerRow, t: number): void {
  if (player.charges >= MAX_CHARGES) {
    player.charges = MAX_CHARGES;
    player.chargeAt = t;
    return;
  }
  const gained = Math.floor((t - player.chargeAt) / CHARGE_REGEN_MS);
  if (gained <= 0) return;
  player.charges = Math.min(MAX_CHARGES, player.charges + gained);
  player.chargeAt += gained * CHARGE_REGEN_MS;
  if (player.charges >= MAX_CHARGES) player.chargeAt = t;
}

function nextChargeAt(player: PlayerRow, t: number): number {
  regen(player, t);
  if (player.charges >= MAX_CHARGES) return t;
  return player.chargeAt + CHARGE_REGEN_MS;
}

function allow(key: string, limit: number, windowMs: number): boolean {
  const t = now();
  const h = getHub();
  const arr = (h.rates.get(key) ?? []).filter((x) => t - x < windowMs);
  if (arr.length >= limit) {
    h.rates.set(key, arr);
    return false;
  }
  arr.push(t);
  h.rates.set(key, arr);
  return true;
}

function humansOnline(live: LiveBoard, t: number): number {
  let n = 0;
  for (const p of live.players.values()) {
    if (t - p.lastSeen < 25_000 && !p.id.startsWith("bot:")) n++;
  }
  return n;
}

function standingsOf(board: Board): Array<{ team: string; tiles: number }> {
  return Object.entries(countTiles(board))
    .map(([team, tiles]) => ({ team, tiles }))
    .sort((a, b) => {
      const aBot = a.team.startsWith("BOT-") ? 1 : 0;
      const bBot = b.team.startsWith("BOT-") ? 1 : 0;
      if (aBot !== bBot) return aBot - bBot;
      return b.tiles - a.tiles || a.team.localeCompare(b.team);
    });
}

function winnerOf(standings: Array<{ team: string; tiles: number }>): string | null {
  const humans = standings.filter((row) => !row.team.startsWith("BOT-") && row.tiles > 0);
  if (humans.length > 0) return humans[0]?.team ?? null;
  return standings[0]?.team ?? null;
}

function compact(board: Board, teams: TeamInfo[]): number[] {
  const index = new Map(teams.map((t, i) => [t.code, i + 1]));
  const out: number[] = [];
  for (const cell of board) {
    out.push(cell.team ? (index.get(cell.team) ?? 0) : 0, cell.charge);
  }
  return out;
}

function expand(cells: number[], teams: TeamInfo[]): Board {
  const board = emptyBoard();
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
    const teamIdx = cells[i * 2] ?? 0;
    board[i] = {
      team: teamIdx === 0 ? null : (teams[teamIdx - 1]?.code ?? null),
      charge: cells[i * 2 + 1] ?? 0,
    };
  }
  return board;
}

async function persist(live: LiveBoard): Promise<void> {
  await sql(
    `insert into boards (id, kind, invite_code, round_ms)
     values ($1, $2, $3, $4)
     on conflict (id) do update set round_ms = excluded.round_ms`,
    [live.id, live.kind, live.inviteCode, live.roundMs],
  );
  await sql(
    `insert into board_state (board_id, round_number, phase, phase_ends_at, version, teams, cells, start_cells, detonation, updated_at)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb, now())
     on conflict (board_id) do update set
       round_number = excluded.round_number,
       phase = excluded.phase,
       phase_ends_at = excluded.phase_ends_at,
       version = excluded.version,
       teams = excluded.teams,
       cells = excluded.cells,
       start_cells = excluded.start_cells,
       detonation = excluded.detonation,
       updated_at = now()`,
    [
      live.id,
      live.roundNumber,
      live.phase,
      live.phaseEndsAt,
      live.version,
      JSON.stringify(live.teams),
      JSON.stringify(compact(live.board, live.teams)),
      live.startBoard ? JSON.stringify(compact(live.startBoard, live.teams)) : null,
      live.lastResult ? JSON.stringify({ id: live.lastResult.id, winner: live.lastResult.winner }) : null,
    ],
  );
  live.dirty = false;
}

async function savePlayer(live: LiveBoard, p: PlayerRow): Promise<void> {
  await sql(
    `insert into players (id, board_id, country, charges, charge_at, last_seen)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (id, board_id) do update set
       country = excluded.country,
       charges = excluded.charges,
       charge_at = excluded.charge_at,
       last_seen = excluded.last_seen`,
    [p.id, live.id, p.country, p.charges, p.chargeAt, p.lastSeen],
  );
}

function queuePlayer(live: LiveBoard, player: PlayerRow): void {
  live.pendingPlayers.set(player.id, player);
  scheduleFlush(live);
}

function queuePlacement(
  live: LiveBoard,
  row: { playerId: string; team: string; x: number; y: number; at: number; roundNumber: number },
): void {
  live.pendingPlacements.push(row);
  scheduleFlush(live);
}

function scheduleFlush(live: LiveBoard): void {
  if (live.flushTimer) return;
  live.flushTimer = setTimeout(() => {
    live.flushTimer = null;
    void flushWrites(live).catch((err) => console.error("flush failed", err));
  }, 200);
}

async function flushWrites(live: LiveBoard): Promise<void> {
  const players = [...live.pendingPlayers.values()];
  live.pendingPlayers.clear();
  const placements = live.pendingPlacements;
  live.pendingPlacements = [];
  try {
    for (const player of players) await savePlayer(live, player);
    if (placements.length === 0) return;
    const values: unknown[] = [];
    const rows: string[] = [];
    placements.forEach((row, i) => {
      const o = i * 7;
      rows.push(`($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7})`);
      values.push(live.id, row.roundNumber, row.playerId, row.team, row.x, row.y, row.at);
    });
    await sql(
      `insert into placements (board_id, round_number, player_id, team, x, y, at) values ${rows.join(",")}`,
      values,
    );
  } catch (err) {
    for (const player of players) {
      if (!live.pendingPlayers.has(player.id)) live.pendingPlayers.set(player.id, player);
    }
    live.pendingPlacements.unshift(...placements);
    scheduleFlush(live);
    throw err;
  }
}

function schedulePersist(live: LiveBoard): void {
  live.dirty = true;
  if (live.persistTimer) return;
  live.persistTimer = setTimeout(() => {
    live.persistTimer = null;
    void persist(live).catch((err) => console.error("persist failed", err));
  }, 1000);
}

function freshLive(id: string, kind: "public" | "private", roundMs: number, invite: string | null): LiveBoard {
  const t = now();
  return {
    id,
    kind,
    inviteCode: invite,
    roundMs,
    roundNumber: 1,
    phase: "countdown",
    phaseEndsAt: t + roundMs,
    version: 1,
    board: emptyBoard(),
    startBoard: null,
    teams: [],
    recent: [],
    placements: [],
    placedTeams: new Set(),
    tilesFlipped: 0,
    biggestChain: 0,
    playerStats: {},
    blastId: 0,
    blastAt: 0,
    finishing: false,
    lastResult: null,
    players: new Map(),
    botCursor: 0,
    lastBotAt: 0,
    dirty: true,
    persistTimer: null,
    pendingPlayers: new Map(),
    pendingPlacements: [],
    flushTimer: null,
    pendingBroadcast: false,
    sharedJson: null,
    sharedJsonVersion: 0,
    knownPlayers: new Set(),
  };
}

async function loadBoard(id: string): Promise<LiveBoard | null> {
  const rows = await sql<{
    id: string;
    kind: "public" | "private";
    invite_code: string | null;
    round_ms: number;
  }>("select id, kind, invite_code, round_ms from boards where id = $1", [id]);
  if (!rows[0]) return null;
  const state = await sql<{
    round_number: number;
    phase: Phase;
    phase_ends_at: string | number;
    version: number;
    teams: TeamInfo[];
    cells: number[];
    start_cells: number[] | null;
  }>("select round_number, phase, phase_ends_at, version, teams, cells, start_cells from board_state where board_id = $1", [id]);
  const live = freshLive(rows[0].id, rows[0].kind, rows[0].round_ms, rows[0].invite_code);
  if (state[0]) {
    live.roundNumber = state[0].round_number;
    live.phase = state[0].phase;
    live.phaseEndsAt = Number(state[0].phase_ends_at);
    live.version = state[0].version;
    live.teams = state[0].teams ?? [];
    live.board = expand(state[0].cells ?? [], live.teams);
    live.startBoard = live.phase === "countdown" ? null : state[0].start_cells ? expand(state[0].start_cells, live.teams) : null;
    for (const cell of live.board) {
      if (cell.team) live.placedTeams.add(cell.team);
    }
  }
  const players = await sql<{
    id: string;
    country: string;
    charges: number;
    charge_at: string | number;
    last_seen: string | number;
  }>("select id, country, charges, charge_at, last_seen from players where board_id = $1", [id]);
  for (const p of players) {
    live.players.set(p.id, {
      id: p.id,
      country: p.country,
      charges: p.charges,
      chargeAt: Number(p.charge_at),
      lastSeen: Number(p.last_seen),
    });
    live.knownPlayers.add(p.id);
  }
  live.dirty = false;
  return live;
}

async function ensureLoaded(): Promise<void> {
  const h = getHub();
  if (!h.loaded) {
    h.loaded = (async () => {
      let live = await loadBoard(PUBLIC_BOARD_ID);
      if (!live) {
        live = freshLive(PUBLIC_BOARD_ID, "public", roundLengthMs("public"), null);
        await persist(live);
      } else if (process.env.BOOM_ROUND_MS) {
        live.roundMs = roundLengthMs("public");
      }
      h.boards.set(PUBLIC_BOARD_ID, live);
      startTicker();
    })().catch((err) => {
      h.loaded = null;
      throw err;
    });
  }
  await h.loaded;
}

function startTicker(): void {
  const h = getHub();
  if (h.ticker) return;
  h.ticker = setInterval(() => {
    void tickAll().catch((err) => console.error("tick failed", err));
  }, 250);
  h.ticker.unref?.();
}

async function getLive(boardId: string): Promise<LiveBoard> {
  await ensureLoaded();
  const h = getHub();
  const cached = h.boards.get(boardId);
  if (cached) return cached;
  const loaded = await loadBoard(boardId);
  if (!loaded) throw Object.assign(new Error("Board not found"), { status: 404 });
  h.boards.set(boardId, loaded);
  return loaded;
}

function bump(live: LiveBoard): void {
  live.version += 1;
  live.dirty = true;
  broadcast(live);
}

function broadcast(live: LiveBoard): void {
  live.pendingBroadcast = true;
  live.sharedJson = null;
}

function flushBroadcast(live: LiveBoard): void {
  if (!live.pendingBroadcast) return;
  live.pendingBroadcast = false;
  const payload = snapshot(live, null);
  live.sharedJson = JSON.stringify(payload);
  live.sharedJsonVersion = live.version;
  const set = getHub().listeners.get(live.id);
  if (!set) return;
  for (const fn of set) fn(payload);
}

export function subscribe(boardId: string, fn: (payload: unknown) => void): () => void {
  const h = getHub();
  let set = h.listeners.get(boardId);
  if (!set) {
    set = new Set();
    h.listeners.set(boardId, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
  };
}

function applyBotMoves(live: LiveBoard, t: number): void {
  if (live.kind !== "public" || live.phase !== "countdown") return;
  const humans = humansOnline(live, t);
  if (humans >= BOT_PLAYER_THRESHOLD) return;
  const gap = humans === 0 ? 1100 : humans === 1 ? 1800 : 2800;
  if (t - live.lastBotAt < gap) return;
  live.lastBotAt = t;
  const bot = BOT_TEAMS[live.botCursor % BOT_TEAMS.length];
  live.botCursor++;
  ensureTeam(live, bot.code);
  const own: number[] = [];
  const frontier: number[] = [];
  for (let i = 0; i < live.board.length; i++) {
    const cell = live.board[i];
    if (cell.team === bot.code && cell.charge < 6) own.push(i);
  }
  for (let i = 0; i < live.board.length; i++) {
    if (live.board[i].team !== bot.code) continue;
    const x = i % BOARD_SIZE;
    const y = Math.floor(i / BOARD_SIZE);
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= BOARD_SIZE || ny >= BOARD_SIZE) continue;
      const ni = ny * BOARD_SIZE + nx;
      if (live.board[ni].team === null) frontier.push(ni);
    }
  }
  let pick = -1;
  if (own.length && Math.random() < 0.72) pick = own[Math.floor(Math.random() * own.length)];
  else if (frontier.length) pick = frontier[Math.floor(Math.random() * frontier.length)];
  else {
    const open: number[] = [];
    for (let i = 0; i < live.board.length; i++) {
      if (live.board[i].team === null) open.push(i);
    }
    if (open.length === 0) return;
    const mid = open.filter((i) => {
      const x = i % BOARD_SIZE;
      const y = Math.floor(i / BOARD_SIZE);
      return x > 14 && x < 34 && y > 14 && y < 34;
    });
    const pool = mid.length ? mid : open;
    pick = pool[Math.floor(Math.random() * pool.length)];
  }
  const x = pick % BOARD_SIZE;
  const y = Math.floor(pick / BOARD_SIZE);
  const survivor = settlePlacement(live, bot.code, `bot:${bot.code}`, x, y);
  live.recent.unshift({ x, y, team: bot.code, at: t });
  live.recent = live.recent.slice(0, 12);
  queuePlacement(live, { playerId: `bot:${bot.code}`, team: bot.code, x, y, at: t, roundNumber: live.roundNumber });
  bump(live);
  if (survivor) void finishRound(live, survivor).catch((err) => console.error("finish failed", err));
}

function settlePlacement(live: LiveBoard, team: string, playerId: string | null, x: number, y: number): string | null {
  placeChargeInPlace(live.board, x, y, team);
  const start = cloneBoard(live.board);
  const result = resolveDetonation(start, BOARD_SIZE, undefined, false);
  live.board = result.board;
  live.placedTeams.add(team);
  live.tilesFlipped += result.tilesFlipped;
  live.biggestChain = Math.max(live.biggestChain, result.biggestChain);
  if (result.waves.length > 0) {
    live.startBoard = start;
    live.blastId += 1;
    live.blastAt = now();
  } else {
    live.startBoard = null;
  }
  if (playerId && !playerId.startsWith("bot:")) {
    const scored = scorePlayers(start, [{ playerId, team, x, y }], BOARD_SIZE)[playerId];
    const current = live.playerStats[playerId] ?? { chargesPlaced: 0, tilesHelped: 0, longestChain: 0 };
    live.playerStats[playerId] = {
      chargesPlaced: current.chargesPlaced + (scored?.chargesPlaced ?? 1),
      tilesHelped: current.tilesHelped + (scored?.tilesHelped ?? 0),
      longestChain: Math.max(current.longestChain, scored?.longestChain ?? 0),
    };
  }
  if (live.placedTeams.size < 2) return null;
  const counts = countTiles(live.board);
  const alive = [...live.placedTeams].filter((code) => (counts[code] ?? 0) > 0);
  return alive.length === 1 ? alive[0] : null;
}

async function finishRound(live: LiveBoard, survivor: string | null = null): Promise<void> {
  if (live.phase !== "countdown" || live.finishing) return;
  live.finishing = true;
  live.board = resolveDetonation(cloneBoard(live.board), BOARD_SIZE, undefined, false).board;
  const finalBoard = cloneBoard(live.board);
  const standings = standingsOf(finalBoard);
  const winner = survivor ?? winnerOf(standings);
  const id = `${live.id}-${live.roundNumber}-${now()}`;
  live.lastResult = {
    id,
    winner,
    standings,
    tilesFlipped: live.tilesFlipped,
    biggestChain: live.biggestChain,
    playerStats: live.playerStats,
    finalBoard,
  };
  live.phase = "results";
  live.phaseEndsAt = now() + RESULTS_MS;
  live.startBoard = null;
  live.board = cloneBoard(finalBoard);
  bump(live);
  await flushWrites(live);
  await sql(
    `insert into rounds (id, board_id, round_number, winner, standings, tiles_flipped, biggest_chain, start_cells, final_cells, teams, player_stats)
     values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb)`,
    [
      id,
      live.id,
      live.roundNumber,
      winner,
      JSON.stringify(standings),
      live.tilesFlipped,
      live.biggestChain,
      JSON.stringify(compact(emptyBoard(), live.teams)),
      JSON.stringify(compact(finalBoard, live.teams)),
      JSON.stringify(live.teams),
      JSON.stringify(live.playerStats),
    ],
  );
  await persist(live);
  readCache.history.delete(live.id);
  if (live.id === PUBLIC_BOARD_ID) readCache.leaderboard = null;
}

async function advance(live: LiveBoard): Promise<void> {
  const t = now();
  if (live.phase === "countdown" && t >= live.phaseEndsAt) {
    await finishRound(live);
    return;
  }
  if (live.phase === "detonating" && t >= live.phaseEndsAt) {
    if (live.lastResult) live.board = cloneBoard(live.lastResult.finalBoard);
    live.phase = "results";
    live.phaseEndsAt = t + RESULTS_MS;
    bump(live);
    await persist(live);
    return;
  }
  if (live.phase === "results" && t >= live.phaseEndsAt) {
    live.roundNumber += 1;
    live.phase = "countdown";
    live.phaseEndsAt = t + live.roundMs;
    live.board = emptyBoard();
    live.startBoard = null;
    live.placements = [];
    live.placedTeams = new Set();
    live.tilesFlipped = 0;
    live.biggestChain = 0;
    live.playerStats = {};
    live.blastId = 0;
    live.blastAt = 0;
    live.finishing = false;
    live.recent = [];
    live.lastResult = null;
    bump(live);
    await persist(live);
  }
}

async function tickAll(): Promise<void> {
  const h = getHub();
  const t = now();
  for (const [id, live] of h.boards) {
    await advance(live);
    applyBotMoves(live, t);
    prunePlayers(live, t);
    flushBroadcast(live);
    if (live.dirty) schedulePersist(live);
    if (live.kind === "private" && humansOnline(live, t) === 0 && t - lastTouch(live) > 2 * 60 * 60_000) {
      await flushWrites(live);
      await persist(live);
      h.boards.delete(id);
    }
  }
  pruneRates(t);
}

function lastTouch(live: LiveBoard): number {
  let latest = 0;
  for (const player of live.players.values()) latest = Math.max(latest, player.lastSeen);
  return latest || live.phaseEndsAt;
}

function prunePlayers(live: LiveBoard, t: number): void {
  for (const [id, player] of live.players) {
    if (t - player.lastSeen > 30 * 60_000) live.players.delete(id);
  }
}

function pruneRates(t: number): void {
  const h = getHub();
  for (const [key, stamps] of h.rates) {
    const next = stamps.filter((stamp) => t - stamp < 60_000);
    if (next.length === 0) h.rates.delete(key);
    else h.rates.set(key, next);
  }
}

export function snapshot(live: LiveBoard, playerId: string | null) {
  const t = now();
  const you = playerId ? live.players.get(playerId) : undefined;
  if (you) regen(you, t);
  const online = humansOnline(live, t);
  return {
    boardId: live.id,
    kind: live.kind,
    inviteCode: live.inviteCode,
    roundMs: live.roundMs,
    roundNumber: live.roundNumber,
    phase: live.phase,
    phaseEndsAt: live.phaseEndsAt,
    serverNow: t,
    version: live.version,
    size: BOARD_SIZE,
    teams: live.teams,
    cells: compact(live.phase === "results" && live.lastResult ? live.lastResult.finalBoard : live.board, live.teams),
    startCells: live.startBoard ? compact(live.startBoard, live.teams) : null,
    blastId: live.blastId,
    blastAt: live.blastAt,
    standings: standingsOf(live.phase === "countdown" ? live.board : (live.lastResult?.finalBoard ?? live.board)),
    playersOnline: online,
    botsActive: live.kind === "public" && live.phase === "countdown" && online < BOT_PLAYER_THRESHOLD,
    recent: live.recent,
    result: live.lastResult
      ? {
          id: live.lastResult.id,
          winner: live.lastResult.winner,
          standings: live.lastResult.standings,
          tilesFlipped: live.lastResult.tilesFlipped,
          biggestChain: live.lastResult.biggestChain,
          you: playerId ? (live.lastResult.playerStats[playerId] ?? null) : null,
        }
      : null,
    you: you
      ? {
          country: you.country,
          charges: you.charges,
          nextChargeAt: nextChargeAt(you, t),
          maxCharges: MAX_CHARGES,
        }
      : null,
  };
}

export async function getSnapshot(boardId: string, playerId: string | null) {
  const live = await getLive(boardId);
  await advance(live);
  if (playerId) {
    const p = live.players.get(playerId);
    if (p) p.lastSeen = now();
  }
  return snapshot(live, playerId);
}

export async function getSharedSnapshotJson(boardId: string): Promise<string> {
  const live = await getLive(boardId);
  await advance(live);
  if (live.sharedJson && live.sharedJsonVersion === live.version) return live.sharedJson;
  const json = JSON.stringify(snapshot(live, null));
  live.sharedJson = json;
  live.sharedJsonVersion = live.version;
  return json;
}

export async function joinBoard(opts: {
  boardId: string;
  playerId: string;
  country: string;
  ip: string;
}) {
  if (!/^[0-9a-f-]{36}$/i.test(opts.playerId)) {
    throw Object.assign(new Error("Bad player id"), { status: 400 });
  }
  const country = countryByCode(opts.country);
  if (!country) throw Object.assign(new Error("Unknown country"), { status: 400 });
  if (!allow(`join:${opts.playerId}`, 12, 60_000) || !allow(`join-ip:${opts.ip}`, 600, 60_000)) {
    throw Object.assign(new Error("Slow down"), { status: 429 });
  }
  const live = await getLive(opts.boardId);
  await advance(live);
  const t = now();
  let existing = live.players.get(opts.playerId);
  if (!existing && live.knownPlayers.has(opts.playerId)) {
    const saved = await sql<{
      country: string;
      charges: number;
      charge_at: string | number;
      last_seen: string | number;
    }>("select country, charges, charge_at, last_seen from players where id = $1 and board_id = $2", [
      opts.playerId,
      live.id,
    ]);
    if (saved[0]) {
      existing = {
        id: opts.playerId,
        country: saved[0].country,
        charges: saved[0].charges,
        chargeAt: Number(saved[0].charge_at),
        lastSeen: Number(saved[0].last_seen),
      };
      live.players.set(opts.playerId, existing);
    }
  }
  if (existing) {
    existing.country = country.code;
    existing.lastSeen = t;
    regen(existing, t);
  } else {
    live.players.set(opts.playerId, {
      id: opts.playerId,
      country: country.code,
      charges: MAX_CHARGES,
      chargeAt: t,
      lastSeen: t,
    });
  }
  ensureTeam(live, country.code);
  const joined = live.players.get(opts.playerId);
  if (joined) {
    live.knownPlayers.add(joined.id);
    queuePlayer(live, joined);
  }
  schedulePersist(live);
  broadcast(live);
  return snapshot(live, opts.playerId);
}

export async function place(opts: {
  boardId: string;
  playerId: string;
  x: number;
  y: number;
  ip: string;
}) {
  if (!allow(`place:${opts.playerId}`, 8, 2_000) || !allow(`ip:${opts.ip}`, 2_000, 2_000)) {
    throw Object.assign(new Error("Too many placements"), { status: 429 });
  }
  const live = await getLive(opts.boardId);
  await advance(live);
  if (live.phase !== "countdown") {
    throw Object.assign(new Error("Board is locked"), { status: 409 });
  }
  const player = live.players.get(opts.playerId);
  if (!player) throw Object.assign(new Error("Join first"), { status: 401 });
  const t = now();
  regen(player, t);
  player.lastSeen = t;
  if (player.charges < 1) throw Object.assign(new Error("No orbs left"), { status: 409 });
  const x = Math.floor(opts.x);
  const y = Math.floor(opts.y);
  if (!canPlace(live.board, x, y, player.country)) {
    throw Object.assign(new Error("That tile belongs to another team"), { status: 409 });
  }
  player.charges -= 1;
  if (player.charges === MAX_CHARGES - 1) player.chargeAt = t;
  const survivor = settlePlacement(live, player.country, player.id, x, y);
  live.placements.push({ playerId: player.id, team: player.country, x, y });
  live.recent.unshift({ x, y, team: player.country, at: t });
  live.recent = live.recent.slice(0, 12);
  ensureTeam(live, player.country);
  queuePlacement(live, { playerId: player.id, team: player.country, x, y, at: t, roundNumber: live.roundNumber });
  bump(live);
  queuePlayer(live, player);
  schedulePersist(live);
  if (survivor) await finishRound(live, survivor);
  return snapshot(live, opts.playerId);
}

export async function createPrivateBoard(roundMinutes: number, ip: string) {
  if (![2, 5, 10].includes(roundMinutes)) {
    throw Object.assign(new Error("Round length must be 2, 5, or 10 minutes"), { status: 400 });
  }
  if (!allow(`priv:${ip}`, 40, 60_000)) {
    throw Object.assign(new Error("Slow down"), { status: 429 });
  }
  await ensureLoaded();
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  const id = `p-${code}`;
  const live = freshLive(id, "private", roundMinutes * 60_000, code);
  getHub().boards.set(id, live);
  await persist(live);
  return { boardId: id, inviteCode: code, roundMs: live.roundMs };
}

export async function resolveBoardId(codeOrId: string): Promise<string> {
  if (codeOrId === PUBLIC_BOARD_ID) return PUBLIC_BOARD_ID;
  if (codeOrId.startsWith("p-")) return codeOrId;
  await ensureLoaded();
  const rows = await sql<{ id: string }>("select id from boards where invite_code = $1", [codeOrId.toUpperCase()]);
  if (!rows[0]) throw Object.assign(new Error("Board not found"), { status: 404 });
  return rows[0].id;
}

export async function history(boardId: string): Promise<RoundSummary[]> {
  await ensureLoaded();
  const cached = readCache.history.get(boardId);
  if (cached && now() - cached.at < 5_000) return cached.value;
  const rows = await sql<{
    id: string;
    round_number: number;
    winner: string | null;
    standings: Array<{ team: string; tiles: number }>;
    tiles_flipped: number;
    biggest_chain: number;
    created_at: string;
  }>(
    `select id, round_number, winner, standings, tiles_flipped, biggest_chain, created_at
     from rounds where board_id = $1 order by created_at desc limit 20`,
    [boardId],
  );
  const rounds = rows.map((r) => ({
    id: r.id,
    roundNumber: r.round_number,
    winner: r.winner,
    standings: r.standings,
    tilesFlipped: r.tiles_flipped,
    biggestChain: r.biggest_chain,
    createdAt: r.created_at,
  }));
  readCache.history.set(boardId, { at: now(), value: rounds });
  return rounds;
}

export async function leaderboard(): Promise<Array<{ team: string; wins: number; tiles: number }>> {
  await ensureLoaded();
  if (readCache.leaderboard && now() - readCache.leaderboard.at < 15_000) return readCache.leaderboard.value;
  const rows = await sql<{ winner: string | null; standings: Array<{ team: string; tiles: number }> }>(
    `select winner, standings from rounds where board_id = $1`,
    [PUBLIC_BOARD_ID],
  );
  const map = new Map<string, { team: string; wins: number; tiles: number }>();
  for (const row of rows) {
    for (const s of row.standings ?? []) {
      if (s.team.startsWith("BOT-")) continue;
      const cur = map.get(s.team) ?? { team: s.team, wins: 0, tiles: 0 };
      cur.tiles += s.tiles;
      map.set(s.team, cur);
    }
    if (row.winner && !row.winner.startsWith("BOT-")) {
      const cur = map.get(row.winner) ?? { team: row.winner, wins: 0, tiles: 0 };
      cur.wins += 1;
      map.set(row.winner, cur);
    }
  }
  const teams = [...map.values()].sort((a, b) => b.wins - a.wins || b.tiles - a.tiles).slice(0, 20);
  readCache.leaderboard = { at: now(), value: teams };
  return teams;
}

export async function getRound(id: string) {
  await ensureLoaded();
  const cached = readCache.rounds.get(id);
  if (cached) return cached as Awaited<ReturnType<typeof loadRound>>;
  const round = await loadRound(id);
  if (round) {
    if (readCache.rounds.size > 200) {
      const first = readCache.rounds.keys().next().value;
      if (first) readCache.rounds.delete(first);
    }
    readCache.rounds.set(id, round);
  }
  return round;
}

async function loadRound(id: string) {
  const rows = await sql<{
    id: string;
    board_id: string;
    round_number: number;
    winner: string | null;
    standings: Array<{ team: string; tiles: number }>;
    tiles_flipped: number;
    biggest_chain: number;
    start_cells: number[];
    final_cells: number[];
    teams: TeamInfo[];
    player_stats: Record<string, PersonalStats>;
    created_at: string;
  }>("select * from rounds where id = $1", [id]);
  if (!rows[0]) return null;
  const placements = await sql<{ team: string; x: number; y: number }>(
    "select team, x, y from placements where board_id = $1 and round_number = $2 order by id asc",
    [rows[0].board_id, rows[0].round_number],
  );
  return { ...rows[0], placements };
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip") || "local";
}
