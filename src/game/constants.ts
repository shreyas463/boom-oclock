export const BOARD_COLS = 8;
export const BOARD_ROWS = 12;
export const CELL_COUNT = BOARD_COLS * BOARD_ROWS;

export const TAP_COOLDOWN_MS = 900;
export const DEFAULT_ROUND_MS = 3 * 60_000;
export const RESULTS_MS = 12_000;

export const PUBLIC_BOARD_ID = "public";

export const RULES_LINE =
  "Tap a tile to add an orb. Full tiles explode and steal neighbors. Most tiles when the clock hits zero wins.";

export const BOT_TEAMS = [
  { code: "BOT-A", name: "BOT A", flag: "🤖", color: "#7CFF6B" },
  { code: "BOT-B", name: "BOT B", flag: "🤖", color: "#FF8A3D" },
] as const;
