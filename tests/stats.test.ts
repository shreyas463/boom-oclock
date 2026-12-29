import { describe, expect, it } from "vitest";
import { emptyBoard, placeCharge } from "../src/game/engine";
import { scorePlayers } from "../src/game/stats";

describe("personal stats", () => {
  it("credits the player who armed a blasting tile", () => {
    let board = emptyBoard(3);
    board = placeCharge(board, 0, 0, "US", 3);
    board = placeCharge(board, 0, 0, "US", 3);
    const stats = scorePlayers(board, [
      { playerId: "p1", team: "US", x: 0, y: 0 },
      { playerId: "p1", team: "US", x: 0, y: 0 },
    ], 3);
    expect(stats.p1.chargesPlaced).toBe(2);
    expect(stats.p1.longestChain).toBeGreaterThanOrEqual(1);
    expect(stats.p1.tilesHelped).toBeGreaterThanOrEqual(1);
  });
});
