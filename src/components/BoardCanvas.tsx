"use client";

import { useEffect, useRef } from "react";
import { criticalMass } from "@/game/engine";
import { TAP_COOLDOWN_MS } from "@/game/constants";

export type TeamInfo = { code: string; name: string; flag: string; color: string; bot?: boolean };

type Props = {
  cols: number;
  rows: number;
  cells: number[];
  teams: TeamInfo[];
  blastId: number;
  cooldownUntil?: number;
  lastTap?: { x: number; y: number } | null;
  onPlace: (x: number, y: number) => void;
};

const ORB_SPOTS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-0.28, 0],
    [0.28, 0],
  ],
  3: [
    [0, -0.3],
    [-0.3, 0.24],
    [0.3, 0.24],
  ],
};

export function BoardCanvas({
  cols,
  rows,
  cells,
  teams,
  blastId,
  cooldownUntil = 0,
  lastTap = null,
  onPlace,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef({ cellW: 1, cellH: 1, ox: 0, oy: 0 });
  const cellsRef = useRef(cells);
  const teamsRef = useRef(teams);
  const coolRef = useRef(cooldownUntil);
  const tapRef = useRef(lastTap);
  const blastRef = useRef({ id: blastId, at: 0 });
  cellsRef.current = cells;
  teamsRef.current = teams;
  coolRef.current = cooldownUntil;
  tapRef.current = lastTap;
  if (blastRef.current.id !== blastId) blastRef.current = { id: blastId, at: performance.now() };

  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    const fitView = (width: number, height: number) => {
      const boardAspect = cols / rows;
      const stageAspect = width / Math.max(1, height);
      if (stageAspect < boardAspect) {
        view.current.cellW = width / cols;
        view.current.cellH = height / rows;
        view.current.ox = 0;
        view.current.oy = 0;
        return;
      }
      const scale = Math.min(width / cols, height / rows);
      view.current.cellW = scale;
      view.current.cellH = scale;
      view.current.ox = (width - cols * scale) / 2;
      view.current.oy = (height - rows * scale) / 2;
    };

    const drawOrbs = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      scale: number,
      count: number,
      color: string,
    ) => {
      const spots = ORB_SPOTS[Math.min(3, Math.max(1, count))] ?? ORB_SPOTS[1];
      const radius = Math.max(3.5, scale * 0.17);
      for (const [dx, dy] of spots) {
        ctx.beginPath();
        ctx.fillStyle = color;
        ctx.arc(cx + dx * scale, cy + dy * scale, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.fillStyle = "rgba(255,255,255,0.42)";
        ctx.arc(cx + dx * scale - radius * 0.28, cy + dy * scale - radius * 0.28, radius * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const draw = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const nextW = Math.max(1, Math.floor(rect.width * dpr));
      const nextH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fitView(rect.width, rect.height);
      const { cellW, cellH, ox, oy } = view.current;
      const scale = Math.min(cellW, cellH);
      const board = cellsRef.current;
      const palette = teamsRef.current;
      ctx.fillStyle = "#07080c";
      ctx.fillRect(0, 0, rect.width, rect.height);
      const t = performance.now();
      const blastAge = t - blastRef.current.at;
      const flashing = blastRef.current.id > 0 && blastAge < 280;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const teamIdx = board[i * 2] ?? 0;
          const charge = board[i * 2 + 1] ?? 0;
          const px = ox + x * cellW;
          const py = oy + y * cellH;
          const team = teamIdx ? palette[teamIdx - 1] : null;
          const mass = criticalMass(x, y, cols, rows);
          const hot = charge > 0 && charge >= mass - 1;
          ctx.fillStyle = team ? "#161922" : "#101218";
          ctx.fillRect(px + 2, py + 2, cellW - 4, cellH - 4);
          if (flashing && charge === 0) {
            ctx.fillStyle = `rgba(255, 244, 194, ${0.28 * (1 - blastAge / 280)})`;
            ctx.fillRect(px + 2, py + 2, cellW - 4, cellH - 4);
          }
          ctx.strokeStyle = hot ? "#fff4c2" : "#2a2e38";
          ctx.lineWidth = hot ? 2 : 1;
          ctx.strokeRect(px + 2, py + 2, cellW - 4, cellH - 4);
          if (charge > 0 && team) {
            const wobble = hot ? Math.sin(t / 90 + x + y) * 1.4 : 0;
            drawOrbs(ctx, px + cellW / 2 + wobble, py + cellH / 2, scale, charge, team.color);
          }
        }
      }
      const left = coolRef.current - Date.now();
      const tap = tapRef.current;
      if (left > 0 && tap) {
        const progress = 1 - Math.min(1, left / TAP_COOLDOWN_MS);
        const cx = ox + tap.x * cellW + cellW / 2;
        const cy = oy + tap.y * cellH + cellH / 2;
        ctx.strokeStyle = "rgba(255,255,255,0.7)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(10, scale * 0.38), -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.stroke();
      }
    };

    let raf = 0;
    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    loop();
    const ro = new ResizeObserver(() => undefined);
    ro.observe(parent);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [cols, rows]);

  function cellAt(clientX: number, clientY: number): { x: number; y: number } | null {
    const canvas = ref.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { cellW, cellH, ox, oy } = view.current;
    const x = Math.floor((clientX - rect.left - ox) / cellW);
    const y = Math.floor((clientY - rect.top - oy) / cellH);
    if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
    return { x, y };
  }

  return (
    <canvas
      ref={ref}
      aria-label="Chain reaction board"
      onPointerUp={(e) => {
        const cell = cellAt(e.clientX, e.clientY);
        if (cell) onPlace(cell.x, cell.y);
      }}
    />
  );
}
