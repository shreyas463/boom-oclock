"use client";

import { useEffect, useState } from "react";

const FRAMES: Array<Array<string | null>> = [
  ["a1", null, null, null, null, null, null, null, null],
  ["a2", null, null, null, null, null, null, null, null],
  [null, "a1", null, "a1", null, null, null, null, null],
  [null, "a1", null, "a1", "b1", null, null, null, null],
  [null, "a2", null, "a1", "b1", null, null, null, null],
  ["a1", null, null, "a2", "b1", null, "a1", null, null],
  ["a1", "b1", null, null, "b2", null, "a1", "b1", null],
];

function Orbs({ cell }: { cell: string | null }) {
  if (!cell) return <span className="mini-tile" />;
  const team = cell[0];
  const count = Number(cell[1]);
  return (
    <span className={`mini-tile team-${team}`}>
      {Array.from({ length: count }).map((_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

export function RoundDemo() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setFrame((n) => (n + 1) % FRAMES.length), 700);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="mini-board" aria-hidden="true">
      {FRAMES[frame].map((cell, i) => (
        <Orbs key={i} cell={cell} />
      ))}
    </div>
  );
}
