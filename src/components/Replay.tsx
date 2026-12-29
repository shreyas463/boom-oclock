"use client";

import { useEffect, useState } from "react";
import { BoardCanvas, type TeamInfo } from "./BoardCanvas";
import { applyMove, cloneBoard, emptyBoard, type Board } from "@/game/engine";
import { BOARD_SIZE } from "@/game/constants";

type Round = {
  id: string;
  round_number: number;
  winner: string | null;
  tiles_flipped: number;
  biggest_chain: number;
  start_cells: number[];
  final_cells: number[];
  teams: TeamInfo[];
  standings: Array<{ team: string; tiles: number }>;
  placements?: Array<{ team: string; x: number; y: number }>;
};

function compact(board: Board, teams: TeamInfo[]): number[] {
  const index = new Map(teams.map((t, i) => [t.code, i + 1]));
  const out: number[] = [];
  for (const cell of board) out.push(cell.team ? (index.get(cell.team) ?? 0) : 0, cell.charge);
  return out;
}

export function Replay({ id }: { id: string }) {
  const [round, setRound] = useState<Round | null>(null);
  const [cells, setCells] = useState<number[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let timer = 0;
    void fetch(`/api/round/${encodeURIComponent(id)}`)
      .then(async (r) => {
        const data = (await r.json()) as Round & { error?: string };
        if (!r.ok) throw new Error(data.error || "Missing round");
        setRound(data);
        const moves = data.placements ?? [];
        if (moves.length === 0) {
          setCells(data.final_cells?.length ? data.final_cells : data.start_cells);
          return;
        }
        let board = emptyBoard(BOARD_SIZE);
        setCells(compact(board, data.teams));
        let i = 0;
        timer = window.setInterval(() => {
          const move = moves[i];
          if (!move) {
            window.clearInterval(timer);
            if (data.final_cells?.length) setCells(data.final_cells);
            return;
          }
          try {
            board = applyMove(cloneBoard(board), move.x, move.y, move.team, BOARD_SIZE).board;
            setCells(compact(board, data.teams));
          } catch {
            window.clearInterval(timer);
            if (data.final_cells?.length) setCells(data.final_cells);
            return;
          }
          i += 1;
        }, 280);
      })
      .catch((err: Error) => setError(err.message));
    return () => window.clearInterval(timer);
  }, [id]);

  const winner = round?.teams.find((t) => t.code === round.winner);

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <div className="brand display">BOOM O&apos;CLOCK</div>
          <div className="meta">REPLAY · ROUND {round?.round_number ?? ""}</div>
        </div>
        <a className="btn secondary" href="/" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>LIVE BOARD</a>
      </header>
      {error ? <p role="alert">{error}</p> : null}
      <section className="stage">
        {round ? (
          <BoardCanvas size={BOARD_SIZE} cells={cells} teams={round.teams} armedPulse={false} shake onPlace={() => undefined} />
        ) : null}
      </section>
      <div className="dock">
        <div className="display" style={{ fontSize: 42 }}>
          {winner ? `${winner.flag} ${winner.name}` : "REPLAY"}
        </div>
        <div className="meta">Tiles flipped {round?.tiles_flipped ?? "—"} · biggest chain {round?.biggest_chain ?? "—"}</div>
      </div>
    </main>
  );
}
