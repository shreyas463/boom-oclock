"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardCanvas, type TeamInfo } from "./BoardCanvas";
import { RoundDemo } from "./RoundDemo";
import { COUNTRIES, suggestCountry } from "@/game/countries";
import { cloneBoard, emptyBoard, resolveDetonation, type Board } from "@/game/engine";
import { BOARD_SIZE } from "@/game/constants";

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
  size: number;
  teams: TeamInfo[];
  cells: number[];
  startCells: number[] | null;
  blastId: number;
  blastAt: number;
  standings: Array<{ team: string; tiles: number }>;
  playersOnline: number;
  botsActive: boolean;
  recent: Array<{ x: number; y: number; team: string; at: number }>;
  result: null | {
    id: string;
    winner: string | null;
    standings: Array<{ team: string; tiles: number }>;
    tilesFlipped: number;
    biggestChain: number;
    you: null | { chargesPlaced: number; tilesHelped: number; longestChain: number };
  };
  you: null | { country: string; charges: number; nextChargeAt: number; maxCharges: number };
  error?: string;
};

const STORE_ID = "boom.player";
const STORE_TEAM = "boom.team";
const STORE_SOUND = "boom.sound";
const STORE_HOWTO = "boom.howto";

function newPlayerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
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
  const [sound, setSound] = useState(false);
  const [minutes, setMinutes] = useState(5);
  const [invite, setInvite] = useState("");
  const [fitSignal, setFitSignal] = useState(0);
  const [howto, setHowto] = useState(false);
  const [lobby, setLobby] = useState<null | { phase: string; phaseEndsAt: number; serverNow: number; playersOnline: number; roundNumber: number; fetchedAt: number }>(null);
  const [history, setHistory] = useState<Array<{ id: string; roundNumber: number; winner: string | null; biggestChain: number }>>([]);
  const [leaders, setLeaders] = useState<Array<{ team: string; wins: number; tiles: number }>>([]);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const animating = useRef(false);
  const seenBlast = useRef(0);
  const reduced = useRef(false);
  const pid = useRef("");

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSound(localStorage.getItem(STORE_SOUND) === "1");
    const saved = localStorage.getItem(STORE_TEAM);
    const suggested = suggestCountry(navigator.language);
    setTeam(saved || suggested);
    if (saved) setEntered(true);
    setHowto(localStorage.getItem(STORE_HOWTO) !== "1");
    pid.current = playerId();
    setReady(true);
  }, []);

  const applySnap = useCallback((next: Snapshot) => {
    offset.current = next.serverNow - Date.now();
    setSnap((prev) => ({
      ...next,
      you: next.you ?? prev?.you ?? null,
      result: next.result
        ? { ...next.result, you: next.result.you ?? prev?.result?.you ?? null }
        : next.result,
    }));
    if (!animating.current) setCells(next.cells);
  }, []);

  useEffect(() => {
    if (!ready || !team || !entered) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let es: EventSource | null = null;
    let poll: number | undefined;
    let personal: number | undefined;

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
            ws.onerror = () => {
              ws?.close();
            };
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
        // Shared websocket snapshots omit the personal charge clock.
        // Refresh it so regeneration and presence stay current while watching.
        personal = window.setInterval(() => {
          if (closed) return;
          void fetch(`/api/state?board=${encodeURIComponent(boardKey)}&player=${encodeURIComponent(pid.current)}`)
            .then((r) => r.json())
            .then((data: Snapshot) => {
              if (!closed && data.version) applySnap(data);
            })
            .catch(() => undefined);
        }, 8000);
      })
      .catch((err: Error) => setError(err.message));

    const loadMeta = () => {
      void fetch(`/api/history?board=${encodeURIComponent(boardKey)}`)
        .then((r) => r.json())
        .then((d) => setHistory(d.rounds ?? []))
        .catch(() => undefined);
      void fetch("/api/leaderboard")
        .then((r) => r.json())
        .then((d) => setLeaders(d.teams ?? []))
        .catch(() => undefined);
    };
    loadMeta();
    const metaTimer = window.setInterval(loadMeta, 8000);

    return () => {
      closed = true;
      ws?.close();
      es?.close();
      if (poll) window.clearInterval(poll);
      if (personal) window.clearInterval(personal);
      window.clearInterval(metaTimer);
    };
  }, [ready, team, entered, boardKey, applySnap]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!ready || entered) return;
    let stop = false;
    const load = () => {
      void fetch(`/api/state?board=${encodeURIComponent(boardKey)}`)
        .then((r) => r.json())
        .then((data: Snapshot) => {
          if (!stop && data.phaseEndsAt) {
            setLobby({
              phase: data.phase,
              phaseEndsAt: data.phaseEndsAt,
              serverNow: data.serverNow,
              playersOnline: data.playersOnline,
              roundNumber: data.roundNumber,
              fetchedAt: Date.now(),
            });
          }
        })
        .catch(() => undefined);
    };
    load();
    const t = window.setInterval(load, 4000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [ready, entered, boardKey]);

  useEffect(() => {
    if (!snap || snap.phase === "countdown" || snap.result?.you || !pid.current) return;
    void fetch(`/api/state?board=${encodeURIComponent(boardKey)}&player=${encodeURIComponent(pid.current)}`)
      .then((r) => r.json())
      .then((data: Snapshot) => {
        if (data.version) applySnap(data);
      })
      .catch(() => undefined);
  }, [snap, boardKey, applySnap]);

  useEffect(() => {
    if (!snap || snap.phase !== "countdown" || !snap.startCells || !snap.blastId) return;
    if (seenBlast.current === snap.blastId || animating.current) return;
    const age = Date.now() + offset.current - snap.blastAt;
    if (age > 4000) {
      seenBlast.current = snap.blastId;
      return;
    }
    seenBlast.current = snap.blastId;
    animating.current = true;
    const start = expand(snap.startCells, snap.teams);
    const resolved = resolveDetonation(cloneBoard(start), snap.size);
    const waves = resolved.waves;
    if (reduced.current || waves.length === 0) {
      setCells(compact(resolved.board, snap.teams));
      animating.current = false;
      return;
    }
    let i = 0;
    setCells(compact(start, snap.teams));
    const step = Math.max(160, Math.min(420, 2400 / Math.max(1, waves.length)));
    const timer = window.setInterval(() => {
      const wave = waves[i];
      if (!wave) {
        window.clearInterval(timer);
        animating.current = false;
        return;
      }
      setCells(compact(wave.board, snap.teams));
      boom(sound);
      i += 1;
      if (i >= waves.length) {
        window.clearInterval(timer);
        window.setTimeout(() => {
          animating.current = false;
        }, 280);
      }
    }, step);
    return () => {
      window.clearInterval(timer);
      animating.current = false;
    };
  }, [snap, sound]);

  const remaining = snap ? Math.max(0, snap.phaseEndsAt - (now + offset.current)) : 0;
  const shownCharges = (() => {
    if (!snap?.you) return 0;
    if (snap.you.charges >= snap.you.maxCharges) return snap.you.charges;
    if (now + offset.current >= snap.you.nextChargeAt) return Math.min(snap.you.maxCharges, snap.you.charges + 1);
    return snap.you.charges;
  })();
  const clock = useMemo(() => {
    const s = Math.ceil(remaining / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }, [remaining]);

  const filtered = COUNTRIES.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(query.toLowerCase()));
  const chosen = COUNTRIES.find((c) => c.code === team);

  async function enter() {
    if (!team) return;
    localStorage.setItem(STORE_TEAM, team);
    setEntered(true);
    setSnap(null);
    setError("");
    // join effect reruns because team is set; force by toggling ready path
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
    const res = await fetch("/api/place", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ board: boardKey, playerId: pid.current, x, y }),
    });
    const data = (await res.json()) as Snapshot;
    if (!res.ok) setError(data.error || "Could not place");
    else {
      setError("");
      applySnap(data);
      boom(sound);
    }
  }

  async function makePrivate() {
    const res = await fetch("/api/private", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ minutes }),
    });
    const data = (await res.json()) as { inviteCode?: string; error?: string };
    if (!res.ok || !data.inviteCode) {
      setError(data.error || "Could not create board");
      return;
    }
    const link = `${location.origin}/b/${data.inviteCode}`;
    setInvite(link);
  }

  function share() {
    if (!snap?.result) return;
    const winner = snap.teams.find((t) => t.code === snap.result?.winner);
    const text = `Boom O'Clock round ${snap.roundNumber}: ${winner ? `${winner.flag} ${winner.name}` : "nobody"} took the board. My longest chain: ${snap.result.you?.longestChain ?? 0}.`;
    const url = `${location.origin}/round/${snap.result.id}`;
    const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    window.open(intent, "_blank", "noopener,noreferrer");
  }

  if (!ready || (entered && !snap)) {
    return (
      <main className="boot">
        <h1 className="boot-title">BOOM O&apos;CLOCK</h1>
        <div className="boot-board" aria-hidden="true">
          {Array.from({ length: 36 }).map((_, i) => (
            <span key={i} className={`boot-tile tone-${(i % 4) + 1}`} />
          ))}
        </div>
        {error ? null : <div className="boot-bar" aria-hidden="true" />}
        <p>{error ? "Could not open this board." : entered ? "Opening the board" : "Loading the board"}</p>
        {error ? <p role="alert">{error}</p> : null}
        {error ? <a className="btn secondary boot-back" href="/">Back to the public board</a> : null}
      </main>
    );
  }

  if (!entered || !snap) {
    const lobbyClock = (() => {
      if (!lobby) return "";
      const left = lobby.phaseEndsAt - lobby.serverNow - (now - lobby.fetchedAt);
      const s = Math.ceil(Math.max(0, left) / 1000);
      return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    })();
    const clockLabel = lobby?.phase === "countdown" ? lobbyClock : lobby ? "Soon" : "";
    return (
      <main className="landing">
        <header className="landing-top">
          <div className="landing-brandrow">
            <h1 className="boot-title">BOOM O&apos;CLOCK</h1>
            <div className="landing-clock" aria-live="polite">
              <span>Round ends</span>
              <b>{clockLabel || "—"}</b>
            </div>
          </div>
          <p className="lede">Place orbs for your country. A full tile explodes and takes the tiles beside it.</p>
        </header>

        <RoundDemo />

        <ol className="steps">
          <li><span>1</span><p>Tap an empty tile, or a tile your country owns.</p></li>
          <li><span>2</span><p>A tile explodes at 2 in a corner, 3 on an edge, or 4 in the middle, and takes the tiles beside it.</p></li>
          <li><span>3</span><p>A country with no tiles is out. Last country with tiles wins. If the clock ends, most tiles wins.</p></li>
        </ol>
        <p className="live-note">
          {lobby
            ? `${lobby.playersOnline === 1 ? "1 player" : lobby.playersOnline > 1 ? `${lobby.playersOnline} players` : "Be the first to play"} · Round ${lobby.roundNumber}`
            : "Checking who is on the board"}
        </p>

        <div className="landing-grid">
          <div className="panel" id="pick-country">
            <label htmlFor="country-search">Your country</label>
            <div className="chosen">
              <span>{chosen?.flag}</span>
              <strong>{chosen?.name}</strong>
            </div>
            <input id="country-search" type="search" placeholder="Search countries" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select id="country" className="sr-only" value={team ?? "US"} onChange={(e) => setTeam(e.target.value)} aria-hidden="true" tabIndex={-1}>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.flag} {c.name}</option>
              ))}
            </select>
            <div className="picker" role="listbox" aria-label="Countries">
              {filtered.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  role="option"
                  aria-selected={c.code === team}
                  className={`picker-option ${c.code === team ? "on" : ""}`}
                  onClick={() => setTeam(c.code)}
                >
                  <span>{c.flag}</span>
                  <span>{c.name}</span>
                  <span className="meta">{c.code}</span>
                </button>
              ))}
            </div>
            <button className="btn enter" onClick={() => void enter()}>ENTER THE BOARD</button>
            {error ? <p role="alert">{error}</p> : null}
          </div>
          <div className="panel">
            <label htmlFor="minutes">Play with friends</label>
            <p className="rules">Same game, your own clock. Send the link.</p>
            <select id="minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              <option value={2}>2 minutes</option>
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
            </select>
            <button className="btn secondary enter" onClick={() => void makePrivate()}>CREATE INVITE LINK</button>
            {invite ? <p><a className="invite" href={invite}>{invite}</a></p> : null}
          </div>
        </div>
      </main>
    );
  }

  const winner = snap.teams.find((t) => t.code === snap.result?.winner) || COUNTRIES.find((c) => c.code === snap.result?.winner);
  const showResults = snap.phase === "results" && snap.result;

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <div className="brand display">BOOM O&apos;CLOCK</div>
          <div className="meta">
            {chosen?.flag} {chosen?.code} · ROUND {snap.roundNumber} · {snap.playersOnline} LIVE
            {snap.kind === "private" ? " · PRIVATE" : ""}
          </div>
        </div>
        <div>
          <div className={`clock ${remaining < 15000 && snap.phase === "countdown" ? "urgent" : ""}`} aria-live="polite">
            {snap.phase === "countdown" ? clock : "RESULTS"}
          </div>
          <div className="meta" style={{ textAlign: "right" }}>
            {snap.phase === "countdown" ? "TIME LEFT" : "NEXT BOARD SOON"}
          </div>
        </div>
      </header>
      {snap.botsActive ? <div className="banner">Quiet hour — labeled bot teams are placing lightly and will fade out as people arrive.</div> : null}
      {error ? <div className="banner" role="alert">{error}</div> : null}
      <div className="playgrid">
        <section className="stage">
          <BoardCanvas
            size={snap.size}
            cells={cells}
            teams={snap.teams}
            armedPulse={snap.phase === "countdown" && !reduced.current}
            shake={Boolean(snap.startCells) && !reduced.current}
            onPlace={(x, y) => void place(x, y)}
            fitSignal={fitSignal}
          />
          {snap.recent[0] ? (
            <div className="toast flash">
              {(() => {
                const info = snap.teams.find((t) => t.code === snap.recent[0].team);
                const who = info?.bot ? info.name : (info?.name ?? snap.recent[0].team);
                return `${info?.flag ?? ""} ${who} placed an orb`;
              })()}
            </div>
          ) : null}
        </section>
        <aside className="dock">
          <div className="charges" aria-label={`${shownCharges} orbs left`}>
            {Array.from({ length: snap.you?.maxCharges ?? 5 }).map((_, i) => (
              <span key={i} className={`pip ${i < shownCharges ? "on" : ""}`} />
            ))}
            <span className="meta">ORBS</span>
          </div>
          <div className="dock-actions">
            <button
              className="btn secondary"
              onClick={() => {
                const next = !sound;
                setSound(next);
                localStorage.setItem(STORE_SOUND, next ? "1" : "0");
              }}
            >
              {sound ? "BLASTS ON" : "BLASTS MUTED"}
            </button>
            <button
              className="btn secondary"
              onClick={() => {
                setEntered(false);
                setSnap(null);
                setError("");
              }}
            >
              CHANGE TEAM
            </button>
            <button className="btn secondary" onClick={() => setFitSignal((n) => n + 1)}>FIT BOARD</button>
          </div>
          <div className="standings">
            {snap.standings.slice(0, 8).map((s) => {
              const info = snap.teams.find((t) => t.code === s.team);
              return (
                <div className="chip" key={s.team}>
                  <span className="swatch" style={{ background: info?.color ?? "#ccc" }} />
                  {info?.flag} {info?.bot ? `${info.name} · BOT` : s.team} {s.tiles}
                </div>
              );
            })}
          </div>
          <div className="legend" aria-label="Team colors">
            <span className="meta">TEAM COLORS</span>
            {snap.teams.map((team) => (
              <div className="legend-item" key={team.code}>
                <span className="swatch" style={{ background: team.color }} />
                {team.flag} {team.bot ? `${team.name} · BOT` : team.name}
              </div>
            ))}
          </div>
          <div className="meta">Tap an empty tile or a tile your country owns. A full tile explodes right away.</div>
          <details>
            <summary className="meta">ROUND HISTORY</summary>
            {history.length === 0 ? <p className="meta">No finished rounds yet.</p> : history.map((h) => (
              <div key={h.id} className="meta">
                <a href={`/round/${h.id}`}>R{h.roundNumber} · {h.winner ?? "—"} · chain {h.biggestChain}</a>
              </div>
            ))}
          </details>
          <details>
            <summary className="meta">ALL-TIME COUNTRIES</summary>
            {leaders.length === 0 ? <p className="meta">Wins land here after the first round.</p> : leaders.map((l) => (
              <div key={l.team} className="meta">{l.team} · {l.wins} wins · {l.tiles} tiles</div>
            ))}
          </details>
        </aside>
      </div>
      {howto ? (
        <div className="howto" role="dialog" aria-labelledby="howto-title">
          <div className="sheet">
            <h2 id="howto-title">How to play</h2>
            <ol className="howto-steps">
              <li>Tap an empty tile or a tile your country owns. You cannot tap another country&apos;s tile.</li>
              <li>A tile explodes right away at 2 orbs in a corner, 3 on an edge, or 4 in the middle. Each neighbor gets an orb and becomes yours.</li>
              <li>Explosions can chain. A country with no tiles is out. Last country with tiles wins. If time runs out, most tiles wins.</li>
            </ol>
            <button
              className="btn"
              onClick={() => {
                localStorage.setItem(STORE_HOWTO, "1");
                setHowto(false);
              }}
            >
              GOT IT
            </button>
          </div>
        </div>
      ) : null}
      {showResults ? (
        <div className="overlay" role="dialog" aria-labelledby="results-title">
          <div className="sheet">
            <div className="kicker">ROUND {snap.roundNumber} · BOARD SETTLED</div>
            <h2 id="results-title" className="display">{winner ? `${winner.flag} ${winner.name}` : "NO WINNER"} TAKES THE BOARD</h2>
            <p className="nextstep">Next board in {clock}. Stay here — orbs refill and the map clears.</p>
            <div className="statgrid">
              <div className="stat"><span className="meta">TILES FLIPPED</span><b>{snap.result?.tilesFlipped}</b></div>
              <div className="stat"><span className="meta">BIGGEST CHAIN</span><b>{snap.result?.biggestChain}</b></div>
              <div className="stat"><span className="meta">YOUR ORBS</span><b>{snap.result?.you?.chargesPlaced ?? 0}</b></div>
              <div className="stat"><span className="meta">YOUR LONGEST CHAIN</span><b>{snap.result?.you?.longestChain ?? 0}</b></div>
            </div>
            <div className="stat wide"><span className="meta">TILES YOU HELPED FLIP</span><b>{snap.result?.you?.tilesHelped ?? 0}</b></div>
            <div className="legend" aria-label="Country colors">
              {snap.teams.map((team) => (
                <div className="legend-item" key={team.code}>
                  <span className="swatch" style={{ background: team.color }} />
                  {team.flag} {team.bot ? `${team.name} · BOT` : team.name}
                </div>
              ))}
            </div>
            <ol>
              {snap.result?.standings.slice(0, 6).map((s) => {
                const info = snap.teams.find((t) => t.code === s.team);
                return (
                  <li key={s.team}>
                    <span className="swatch" style={{ background: info?.color ?? "#ccc" }} />
                    {info?.flag} {info?.name ?? s.team}{info?.bot ? " · BOT" : ""} — {s.tiles}
                  </li>
                );
              })}
            </ol>
            {snap.you && snap.result?.standings.some((s) => s.team === snap.you?.country) ? (
              <p className="meta">
                YOUR TEAM {snap.you.country} · {snap.result.standings.find((s) => s.team === snap.you?.country)?.tiles ?? 0} TILES
                {" · "}
                PLACE {Math.max(1, snap.result.standings.findIndex((s) => s.team === snap.you?.country) + 1)}
              </p>
            ) : null}
            <div className="row" style={{ flexDirection: "column" }}>
              <button className="btn hazard" onClick={share}>SHARE ON X</button>
              {snap.result ? <a className="btn secondary" href={`/round/${snap.result.id}`} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>WATCH REPLAY</a> : null}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
