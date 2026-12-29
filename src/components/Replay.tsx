"use client";

import { useEffect, useState } from "react";
import { BoardCanvas, type TeamInfo } from "./BoardCanvas";
import { cloneBoard, emptyBoard, resolveDetonation, type Board } from "@/game/engine";
import { BOARD_SIZE } from "@/game/constants";

type Round = {
  id: string;
  round_number: number;
  winner: string | null;
  tiles_flipped: number;
  biggest_chain: number;
  start_cells: number[];
  teams: TeamInfo[];
  standings: Array<{ team: string; tiles: number }>;
};

function expand(cells: number[], teams: TeamInfo[]): Board {
  const board = emptyBoard(BOARD_SIZE);
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
    const t = cells[i * 2] ?? 0;
    board[i] = { team: t ? (teams[t - 1]?.code ?? null) : null, charge: cells[i * 2 + 1] ?? 0 };
  }
  return board;
}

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
    void fetch(`/api/round/${encodeURIComponent(id)}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Missing round");
        setRound(data);
        setCells(data.start_cells);
        const start = expand(data.start_cells, data.teams);
        const resolved = resolveDetonation(cloneBoard(start), BOARD_SIZE);
        let i = 0;
        const timer = window.setInterval(() => {
          const wave = resolved.waves[i];
          if (!wave) {
            window.clearInterval(timer);
            setCells(compact(resolved.board, data.teams));
            return;
          }
          setCells(compact(wave.board, data.teams));
          i += 1;
        }, 420);
      })
      .catch((err: Error) => setError(err.message));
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
