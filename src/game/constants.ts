export const BOARD_SIZE = 48;
export const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;

export const MAX_CHARGES = 5;
export const CHARGE_REGEN_MS = 25_000;
export const DEFAULT_ROUND_MS = 10 * 60_000;
export const DETONATION_MS = 14_000;
export const RESULTS_MS = 18_000;

export const PUBLIC_BOARD_ID = "public";

export const BOT_TEAMS = [
  { code: "BOT-A", name: "BOT AURORA", flag: "🤖", color: "#7CFF6B" },
  { code: "BOT-B", name: "BOT BLAZE", flag: "🤖", color: "#FF8A3D" },
  { code: "BOT-C", name: "BOT COBALT", flag: "🤖", color: "#6BD6FF" },
] as const;

export const BOT_PLAYER_THRESHOLD = 3;
