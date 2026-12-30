"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardCanvas, type TeamInfo } from "./BoardCanvas";
import { RoundDemo } from "./RoundDemo";
import { COUNTRIES, suggestCountry } from "@/game/countries";
import { cloneBoard, emptyBoard, resolveDetonation, type Board } from "@/game/engine";
import { BOARD_COLS, BOARD_ROWS, CELL_COUNT, RULES_LINE, TAP_COOLDOWN_MS } from "@/game/constants";

type Snapshot = {
  boardId: string;
  kind: string;
  inviteCode: string | null;
  roundMs: number;
  roundNumber: number;
  phase: "countdown" | "detonating" | "results";
  phaseEndsAt: number;
  serverNow: number;
  version: number;
  cols: number;
  rows: number;
  teams: TeamInfo[];
  cells: number[];
  startCells: number[] | null;
  blastId: number;
  blastAt: number;
  standings: Array<{ team: string; tiles: number }>;
  playersOnline: number;
  botsActive: boolean;
  result: null | {
    id: string;
    winner: string | null;
    standings: Array<{ team: string; tiles: number }>;
  };
  you: null | { country: string; nextTapAt: number; cooldownMs: number };
  error?: string;
};

const STORE_ID = "boom.player";
const STORE_TEAM = "boom.team";
const STORE_SOUND = "boom.sound";

function newPlayerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function playerId(): string {
  const existing = localStorage.getItem(STORE_ID);
  if (existing) return existing;
  const id = newPlayerId();
  localStorage.setItem(STORE_ID, id);
  return id;
}

function expand(cells: number[], teams: TeamInfo[]): Board {
  const board = emptyBoard(BOARD_COLS, BOARD_ROWS);
  for (let i = 0; i < CELL_COUNT; i++) {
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

function boom(enabled: boolean) {
  if (!enabled) return;
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sawtooth";
  osc.frequency.value = 90;
  gain.gain.value = 0.05;
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
  osc.stop(ctx.currentTime + 0.26);
}

export function GameApp({ boardKey }: { boardKey: string }) {
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  const [team, setTeam] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [cells, setCells] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [sound, setSound] = useState(true);
  const [coolUntil, setCoolUntil] = useState(0);
  const [lastTap, setLastTap] = useState<{ x: number; y: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const animating = useRef(false);
  const seenBlast = useRef(0);
  const reduced = useRef(false);
  const pid = useRef("");
  const snapRef = useRef<Snapshot | null>(null);
  snapRef.current = snap;

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSound(localStorage.getItem(STORE_SOUND) !== "0");
    const saved = localStorage.getItem(STORE_TEAM);
    setTeam(saved || suggestCountry(navigator.language));
    if (saved) setEntered(true);
    pid.current = playerId();
    setReady(true);
  }, []);

  const applySnap = useCallback((next: Snapshot) => {
    offset.current = next.serverNow - Date.now();
    setSnap((prev) => ({ ...next, you: next.you ?? prev?.you ?? null }));
    if (next.you?.nextTapAt) setCoolUntil(next.you.nextTapAt - offset.current);
    if (!animating.current) setCells(next.cells);
  }, []);

  useEffect(() => {
    if (!ready || !team || !entered) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let es: EventSource | null = null;
    let poll: number | undefined;

    const join = async () => {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ board: boardKey, playerId: pid.current, country: team }),
      });
      const data = (await res.json()) as Snapshot;
      if (!res.ok) throw new Error(data.error || "Could not join");
      if (!closed) applySnap(data);
    };

    const startPoll = () => {
      if (poll) return;
      poll = window.setInterval(() => {
        void fetch(`/api/state?board=${encodeURIComponent(boardKey)}&player=${encodeURIComponent(pid.current)}`)
          .then((r) => r.json())
          .then((data: Snapshot) => {
            if (!closed && data.version) applySnap(data);
          })
          .catch(() => undefined);
      }, 1000);
    };

    void join()
      .then(() => {
        if (closed) return;
        const proto = location.protocol === "https:" ? "wss" : "ws";
        let attempt = 0;
        const connect = () => {
          if (closed) return;
          try {
            ws = new WebSocket(`${proto}://${location.host}/ws?board=${encodeURIComponent(boardKey)}&player=${encodeURIComponent(pid.current)}`);
            ws.onopen = () => {
              attempt = 0;
              es?.close();
              es = null;
            };
            ws.onmessage = (ev) => {
              const data = JSON.parse(String(ev.data)) as Snapshot;
              if (data.version) applySnap(data);
            };
            ws.onerror = () => ws?.close();
            ws.onclose = () => {
              if (closed) return;
              attempt += 1;
              if (attempt >= 3 && !es) {
                es = new EventSource(`/api/stream?board=${encodeURIComponent(boardKey)}&player=${encodeURIComponent(pid.current)}`);
                es.onmessage = (ev) => {
                  const data = JSON.parse(ev.data) as Snapshot;
                  if (data.version) applySnap(data);
                };
                es.onerror = () => startPoll();
              }
              const delay = Math.min(8000, 400 * 2 ** Math.min(attempt, 4)) + Math.floor(Math.random() * 500);
              window.setTimeout(connect, delay);
            };
          } catch {
            startPoll();
          }
        };
        connect();
        window.setTimeout(() => {
          if (!closed && (!ws || ws.readyState !== WebSocket.OPEN)) startPoll();
        }, 2500);
      })
      .catch((err: Error) => setError(err.message));

    return () => {
      closed = true;
      ws?.close();
      es?.close();
      if (poll) window.clearInterval(poll);
    };
  }, [ready, team, entered, boardKey, applySnap]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const current = snapRef.current;
    if (!current) return;
    if (current.phase !== "countdown" || !current.startCells || !current.blastId || seenBlast.current === current.blastId) {
      if (!animating.current) setCells(current.cells);
      return;
    }
    const age = Date.now() + offset.current - current.blastAt;
    seenBlast.current = current.blastId;
    const start = expand(current.startCells, current.teams);
    const resolved = resolveDetonation(cloneBoard(start), current.cols, current.rows);
    if (age > 4000 || reduced.current || resolved.waves.length === 0) {
      setCells(compact(resolved.board, current.teams));
      return;
    }
    animating.current = true;
    let i = 0;
    setCells(compact(start, current.teams));
    const step = Math.max(140, Math.min(320, 1800 / Math.max(1, resolved.waves.length)));
    const timer = window.setInterval(() => {
      const wave = resolved.waves[i];
      if (!wave) {
        window.clearInterval(timer);
        setCells(compact(resolved.board, current.teams));
        animating.current = false;
        return;
      }
      setCells(compact(wave.board, current.teams));
      boom(sound);
      i += 1;
      if (i >= resolved.waves.length) {
        window.clearInterval(timer);
        window.setTimeout(() => {
          const latest = snapRef.current;
          setCells(latest ? latest.cells : compact(resolved.board, current.teams));
          animating.current = false;
        }, 220);
      }
    }, step);
    return () => {
      window.clearInterval(timer);
      animating.current = false;
    };
  }, [snap?.blastId, snap?.phase, sound]);

  const remaining = snap ? Math.max(0, snap.phaseEndsAt - (now + offset.current)) : 0;
  const clock = useMemo(() => {
    const s = Math.ceil(remaining / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }, [remaining]);

  const filtered = COUNTRIES.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(query.toLowerCase()));
  const chosen = COUNTRIES.find((c) => c.code === team);

  async function enter() {
    if (!team) return;
    localStorage.setItem(STORE_TEAM, team);
    setEntered(true);
    setSnap(null);
    setError("");
    const res = await fetch("/api/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ board: boardKey, playerId: playerId(), country: team }),
    });
    const data = (await res.json()) as Snapshot;
    if (!res.ok) setError(data.error || "Could not join");
    else applySnap(data);
  }

  async function place(x: number, y: number) {
    if (!snap || snap.phase !== "countdown") return;
    if (Date.now() < coolUntil) return;
    setLastTap({ x, y });
    setCoolUntil(Date.now() + TAP_COOLDOWN_MS);
    const res = await fetch("/api/place", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ board: boardKey, playerId: pid.current, x, y }),
    });
    const data = (await res.json()) as Snapshot;
    if (!res.ok) {
      setError(data.error || "Could not place");
      setCoolUntil(0);
    } else {
      setError("");
      applySnap(data);
    }
  }

  function share() {
    if (!snap?.result) return;
    const winner = snap.teams.find((t) => t.code === snap.result?.winner);
    const text = `Boom O'Clock: ${winner ? `${winner.flag} ${winner.name}` : "nobody"} won the board.`;
    const url = location.origin;
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, "_blank", "noopener,noreferrer");
  }

  if (!ready || (entered && !snap)) {
    return (
      <main className="boot">
        <h1>BOOM O&apos;CLOCK</h1>
        <p>{error || "Loading"}</p>
      </main>
    );
  }

  if (!entered || !snap) {
    return (
      <main className="landing">
        <h1>BOOM O&apos;CLOCK</h1>
        <p className="lede">{RULES_LINE}</p>
        <RoundDemo />
        <input id="country-search" type="search" placeholder="Search countries" aria-label="Search countries" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="picker" role="listbox" aria-label="Countries">
          {filtered.map((c) => (
            <button key={c.code} type="button" role="option" aria-selected={c.code === team} className={`picker-option ${c.code === team ? "on" : ""}`} onClick={() => setTeam(c.code)}>
              <span>{c.flag}</span>
              <span>{c.name}</span>
            </button>
          ))}
        </div>
        <button className="btn play" onClick={() => void enter()}>PLAY</button>
        {error ? <p role="alert">{error}</p> : null}
      </main>
    );
  }

  const winner = snap.teams.find((t) => t.code === snap.result?.winner);
  const placeIndex = snap.result?.standings.findIndex((s) => s.team === snap.you?.country) ?? -1;
  const top = snap.standings.slice(0, 3);

  return (
    <main className="shell">
      <header className="topbar">
        <div className="who">
          <span className="flag">{chosen?.flag}</span>
          <a className="menu" href="/more" aria-label="Menu">•••</a>
        </div>
        <div className={`clock ${remaining < 15000 && snap.phase === "countdown" ? "urgent" : ""}`}>{snap.phase === "results" ? clock : clock}</div>
        <ol className="top3">
          {top.map((row) => {
            const info = snap.teams.find((t) => t.code === row.team);
            return (
              <li key={row.team}>
                <span className="swatch" style={{ background: info?.color ?? "#ccc" }} />
                {info?.bot ? "BOT" : info?.flag} {row.tiles}
              </li>
            );
          })}
        </ol>
      </header>
      {error ? <div className="toast" role="alert">{error}</div> : null}
      <section className="stage">
        <BoardCanvas
          cols={snap.cols || BOARD_COLS}
          rows={snap.rows || BOARD_ROWS}
          cells={cells}
          teams={snap.teams}
          blastId={snap.blastId}
          cooldownUntil={coolUntil}
          lastTap={lastTap}
          onPlace={(x, y) => void place(x, y)}
        />
      </section>
      {snap.phase === "results" && snap.result ? (
        <div className="overlay" role="dialog" aria-labelledby="results-title">
          <div className="sheet">
            <h2 id="results-title">{winner ? `${winner.flag} ${winner.name}` : "No winner"}</h2>
            <p>{placeIndex >= 0 ? `Your country finished ${placeIndex + 1}.` : "Your country did not place."}</p>
            <p className="nextstep">Next board in {clock}</p>
            <button className="btn" onClick={share}>SHARE ON X</button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
