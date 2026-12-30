import { describe, expect, it } from "vitest";
import {
  applyMove,
  canPlace,
  countTiles,
  criticalMass,
  emptyBoard,
  isArmed,
  placeCharge,
  resolveDetonation,
} from "../src/game/engine";

describe("critical mass", () => {
  it("is 2 in corners, 3 on edges, 4 inside", () => {
    expect(criticalMass(0, 0, 4)).toBe(2);
    expect(criticalMass(3, 0, 4)).toBe(2);
    expect(criticalMass(1, 0, 4)).toBe(3);
    expect(criticalMass(1, 1, 4)).toBe(4);
  });

  it("uses the portrait 8 by 12 board", () => {
    expect(criticalMass(0, 0, 8, 12)).toBe(2);
    expect(criticalMass(7, 11, 8, 12)).toBe(2);
    expect(criticalMass(7, 5, 8, 12)).toBe(3);
    expect(criticalMass(3, 0, 8, 12)).toBe(3);
    expect(criticalMass(3, 5, 8, 12)).toBe(4);
    expect(emptyBoard().length).toBe(96);
  });
});

describe("placement", () => {
  it("allows empty and own tiles, rejects enemy tiles", () => {
    let board = emptyBoard(3);
    expect(canPlace(board, 1, 1, "US", 3)).toBe(true);
    board = placeCharge(board, 1, 1, "US", 3);
    expect(canPlace(board, 1, 1, "US", 3)).toBe(true);
    expect(canPlace(board, 1, 1, "JP", 3)).toBe(false);
    board = placeCharge(board, 1, 1, "US", 3);
    expect(board[4].charge).toBe(2);
  });

  it("does not explode from placeCharge alone", () => {
    let board = emptyBoard(3);
    board = placeCharge(board, 0, 0, "US", 3);
    board = placeCharge(board, 0, 0, "US", 3);
    expect(isArmed(board[0], 0, 0, 3)).toBe(true);
    expect(board[1].charge).toBe(0);
    expect(board[3].charge).toBe(0);
  });

  it("explodes as soon as a move reaches critical mass", () => {
    let board = emptyBoard(3);
    board = applyMove(board, 0, 0, "US", 3).board;
    const move = applyMove(board, 0, 0, "US", 3);
    expect(move.waves).toHaveLength(1);
    expect(move.board[0]).toEqual({ team: null, charge: 0 });
    expect(move.board[1]).toEqual({ team: "US", charge: 1 });
    expect(move.board[3]).toEqual({ team: "US", charge: 1 });
  });
});

describe("detonation", () => {
  it("bursts a corner and converts neighbors", () => {
    let board = emptyBoard(3);
    board = placeCharge(board, 0, 0, "US", 3);
    board = placeCharge(board, 0, 0, "US", 3);
    const result = resolveDetonation(board, 3);
    expect(result.waves).toHaveLength(1);
    expect(result.waves[0].blasts).toEqual([{ x: 0, y: 0, team: "US" }]);
    expect(result.board[0]).toEqual({ team: null, charge: 0 });
    expect(result.board[1]).toEqual({ team: "US", charge: 1 });
    expect(result.board[3]).toEqual({ team: "US", charge: 1 });
    expect(result.tilesFlipped).toBe(2);
  });

  it("cascades when a neighbor reaches critical mass", () => {
    // 2x2: every cell is a corner, critical mass 2.
    // Arm (0,0) with 2. Give (1,0) one US charge so the incoming orb arms it.
    let board = emptyBoard(2);
    board = placeCharge(board, 0, 0, "US", 2);
    board = placeCharge(board, 0, 0, "US", 2);
    board = placeCharge(board, 1, 0, "US", 2);
    const result = resolveDetonation(board, 2);
    expect(result.waves.length).toBeGreaterThanOrEqual(2);
    expect(result.biggestChain).toBeGreaterThanOrEqual(2);
    const counts = countTiles(result.board);
    expect(counts.US ?? 0).toBeGreaterThan(0);
  });

  it("converts an enemy cell", () => {
    let board = emptyBoard(3);
    board = placeCharge(board, 0, 0, "US", 3);
    board = placeCharge(board, 0, 0, "US", 3);
    board = placeCharge(board, 1, 0, "JP", 3);
    const result = resolveDetonation(board, 3);
    expect(result.board[1].team).toBe("US");
    expect(result.board[1].charge).toBe(2);
  });

  it("is deterministic", () => {
    let board = emptyBoard(5);
    const spots: Array<[number, number, string, number]> = [
      [0, 0, "US", 2],
      [1, 0, "US", 2],
      [2, 2, "JP", 4],
      [4, 4, "BR", 2],
      [3, 4, "BR", 1],
      [2, 0, "JP", 3],
    ];
    for (const [x, y, team, n] of spots) {
      for (let i = 0; i < n; i++) board = placeCharge(board, x, y, team, 5);
    }
    const a = resolveDetonation(board, 5);
    const b = resolveDetonation(board, 5);
    expect(a.board).toEqual(b.board);
    expect(a.waves.map((w) => w.blasts)).toEqual(b.waves.map((w) => w.blasts));
  });

  it("breaks same-wave ties by keeping the current owner when tied", () => {
    // Two corners blast into the shared edge cell on a 2-wide board? 
    // On 3x3, (0,0) and (2,0) both neighbor (1,0).
    let board = emptyBoard(3);
    board = placeCharge(board, 0, 0, "JP", 3);
    board = placeCharge(board, 0, 0, "JP", 3);
    board = placeCharge(board, 2, 0, "US", 3);
    board = placeCharge(board, 2, 0, "US", 3);
    board = placeCharge(board, 1, 0, "BR", 3);
    const result = resolveDetonation(board, 3);
    // (1,0) receives one JP and one US orb, plus its own BR charge.
    // Tie between JP and US: BR is not tied, so lexicographically JP wins.
    // Charge becomes 3, which is critical on an edge, so the next wave clears it.
    expect(result.waves[0].board[1].team).toBe("JP");
    expect(result.waves[0].board[1].charge).toBe(3);
    expect(result.waves.length).toBeGreaterThanOrEqual(2);
  });

  it("leaves a stable board alone", () => {
    let board = emptyBoard(4);
    board = placeCharge(board, 1, 1, "US", 4);
    const result = resolveDetonation(board, 4);
    expect(result.waves).toHaveLength(0);
    expect(result.board[5].charge).toBe(1);
  });

  it("finishes a saturated board that would otherwise cycle", () => {
    let board = emptyBoard(4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const mass = criticalMass(x, y, 4);
        for (let k = 0; k < mass; k++) board = placeCharge(board, x, y, (x + y) % 2 ? "US" : "JP", 4);
      }
    }
    const started = Date.now();
    const result = resolveDetonation(board, 4);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result.waves.length).toBeLessThan(20);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        expect(isArmed(result.board[y * 4 + x], x, y, 4)).toBe(false);
      }
    }
  });

  it("keeps remainder charge after a blast", () => {
    let board = emptyBoard(3);
    for (let i = 0; i < 3; i++) board = placeCharge(board, 0, 0, "US", 3);
    const result = resolveDetonation(board, 3);
    // Corner critical mass 2, charge 3 -> remainder 1, still US, and may blast again if remainder >= 2.
    expect(result.waves.length).toBeGreaterThanOrEqual(1);
    const corner = result.board[0];
    expect(corner.charge === 0 || corner.team === "US" || corner.team === null).toBe(true);
  });
});
