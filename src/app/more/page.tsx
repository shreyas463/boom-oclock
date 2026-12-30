"use client";

import { useEffect, useState } from "react";

export default function MorePage() {
  const [sound, setSound] = useState(true);
  const [minutes, setMinutes] = useState(3);
  const [invite, setInvite] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Array<{ id: string; roundNumber: number; winner: string | null }>>([]);
  const [leaders, setLeaders] = useState<Array<{ team: string; wins: number; tiles: number }>>([]);

  useEffect(() => {
    setSound(localStorage.getItem("boom.sound") !== "0");
    void fetch("/api/history?board=public")
      .then((r) => r.json())
      .then((d) => setHistory(d.rounds ?? []))
      .catch(() => undefined);
    void fetch("/api/leaderboard")
      .then((r) => r.json())
      .then((d) => setLeaders(d.teams ?? []))
      .catch(() => undefined);
  }, []);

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
    setInvite(`${location.origin}/b/${data.inviteCode}`);
  }

  return (
    <main className="more">
      <a href="/">Back to the board</a>
      <h1>More</h1>
      <button
        className="btn secondary"
        onClick={() => {
          const next = !sound;
          setSound(next);
          localStorage.setItem("boom.sound", next ? "1" : "0");
        }}
      >
        {sound ? "Sound on" : "Sound off"}
      </button>
      <button
        className="btn secondary"
        onClick={() => {
          localStorage.removeItem("boom.team");
          location.href = "/";
        }}
      >
        Change country
      </button>
      <label htmlFor="minutes">Private board</label>
      <select id="minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
        <option value={2}>2 minutes</option>
        <option value={3}>3 minutes</option>
      </select>
      <button className="btn" onClick={() => void makePrivate()}>Create invite link</button>
      {invite ? <p><a href={invite}>{invite}</a></p> : null}
      {error ? <p role="alert">{error}</p> : null}
      <h2>Recent rounds</h2>
      {history.length === 0 ? <p>No rounds yet.</p> : history.map((h) => (
        <p key={h.id}><a href={`/round/${h.id}`}>Round {h.roundNumber} · {h.winner ?? "—"}</a></p>
      ))}
      <h2>All-time</h2>
      {leaders.length === 0 ? <p>Wins show up after the first round.</p> : leaders.map((l) => (
        <p key={l.team}>{l.team} · {l.wins} wins · {l.tiles} tiles</p>
      ))}
    </main>
  );
}
