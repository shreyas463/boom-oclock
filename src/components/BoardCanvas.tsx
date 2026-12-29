"use client";

import { useEffect, useRef } from "react";
import { criticalMass } from "@/game/engine";

export type TeamInfo = { code: string; name: string; flag: string; color: string; bot?: boolean };

type Props = {
  size: number;
  cells: number[];
  teams: TeamInfo[];
  armedPulse: boolean;
  shake: boolean;
  onPlace: (x: number, y: number) => void;
  fitSignal?: number;
};

function defaultScale(width: number, height: number, size: number): number {
  const fit = Math.min(width, height) / (size + 1);
  const minTile = width < 700 ? 22 : 20;
  return Math.max(fit, minTile);
}

export function BoardCanvas({ size, cells, teams, armedPulse, shake, onPlace, fitSignal = 0 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef({ scale: 1, ox: 0, oy: 0, ready: false });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef({ moved: false, x: 0, y: 0, dist: 0 });
  const cellsRef = useRef(cells);
  const teamsRef = useRef(teams);
  const pulseRef = useRef(armedPulse);
  const dirty = useRef(true);
  cellsRef.current = cells;
  teamsRef.current = teams;
  pulseRef.current = armedPulse;
  dirty.current = true;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const fitView = (width: number, height: number) => {
      const scale = defaultScale(width, height, size);
      view.current.scale = scale;
      view.current.ox = (width - size * scale) / 2;
      view.current.oy = (height - size * scale) / 2;
      view.current.ready = true;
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
      if (!view.current.ready) fitView(rect.width, rect.height);
      const { scale, ox, oy } = view.current;
      const board = cellsRef.current;
      const palette = teamsRef.current;
      ctx.fillStyle = "#050403";
      ctx.fillRect(0, 0, rect.width, rect.height);
      const t = performance.now();
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          const teamIdx = board[i * 2] ?? 0;
          const charge = board[i * 2 + 1] ?? 0;
          const px = ox + x * scale;
          const py = oy + y * scale;
          if (px > rect.width || py > rect.height || px + scale < 0 || py + scale < 0) continue;
          const team = teamIdx ? palette[teamIdx - 1] : null;
          const armed = charge >= criticalMass(x, y, size) && charge > 0;
          ctx.fillStyle = team ? team.color : "#221c18";
          ctx.fillRect(px + 0.5, py + 0.5, scale - 1, scale - 1);
          if (armed) {
            ctx.fillStyle = "rgba(255, 244, 194, 0.28)";
            ctx.fillRect(px + 0.5, py + 0.5, scale - 1, scale - 1);
          }
          ctx.strokeStyle = armed ? "#fff4c2" : "#3a2c22";
          ctx.lineWidth = armed ? 2 : 1;
          ctx.strokeRect(px + 0.5, py + 0.5, scale - 1, scale - 1);
          if (armed && pulseRef.current) {
            const wobble = Math.sin(t / 70 + x + y) * Math.min(2, scale * 0.06);
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.strokeRect(px + 1 + wobble, py + 1, scale - 2, scale - 2);
          }
          if (charge > 0 && scale >= 12) {
            ctx.fillStyle = armed ? "#140c08" : "#140c08";
            ctx.font = `700 ${Math.max(10, Math.floor(scale * 0.46))}px sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(charge), px + scale / 2, py + scale / 2 + 0.5);
          }
        }
      }
    };

    let raf = 0;
    const loop = () => {
      if (dirty.current || pulseRef.current) {
        draw();
        dirty.current = false;
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    let lastW = 0;
    let lastH = 0;
    const ro = new ResizeObserver(() => {
      const rect = parent.getBoundingClientRect();
      if (rect.width === lastW && rect.height === lastH) return;
      lastW = rect.width;
      lastH = rect.height;
      fitView(rect.width, rect.height);
      dirty.current = true;
    });
    ro.observe(parent);

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 0.92 : 1.08;
      view.current.scale = Math.min(42, Math.max(10, view.current.scale * factor));
      dirty.current = true;
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [size]);

  useEffect(() => {
    dirty.current = true;
  }, [cells, teams, armedPulse]);

  useEffect(() => {
    if (!fitSignal) return;
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const fit = Math.min(rect.width, rect.height) / (size + 1);
    view.current.scale = fit;
    view.current.ox = (rect.width - size * fit) / 2;
    view.current.oy = (rect.height - size * fit) / 2;
    view.current.ready = true;
    dirty.current = true;
  }, [fitSignal, size]);

  function cellAt(clientX: number, clientY: number): { x: number; y: number } | null {
    const canvas = ref.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { scale, ox, oy } = view.current;
    const x = Math.floor((clientX - rect.left - ox) / scale);
    const y = Math.floor((clientY - rect.top - oy) / scale);
    if (x < 0 || y < 0 || x >= size || y >= size) return null;
    return { x, y };
  }

  return (
    <canvas
      ref={ref}
      className={shake ? "shake" : undefined}
      aria-label="Shared boom board"
      onPointerDown={(e) => {
        (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        drag.current = { moved: false, x: e.clientX, y: e.clientY, dist: 0 };
      }}
      onPointerMove={(e) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...pointers.current.values()];
        if (pts.length === 2) {
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (drag.current.dist) {
            const factor = dist / drag.current.dist;
            view.current.scale = Math.min(42, Math.max(10, view.current.scale * factor));
            dirty.current = true;
          }
          drag.current.dist = dist;
          drag.current.moved = true;
          return;
        }
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        if (Math.hypot(dx, dy) > 6) drag.current.moved = true;
        if (drag.current.moved) {
          view.current.ox += e.clientX - drag.current.x;
          view.current.oy += e.clientY - drag.current.y;
          drag.current.x = e.clientX;
          drag.current.y = e.clientY;
          dirty.current = true;
        }
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId);
        drag.current.dist = 0;
        if (!drag.current.moved) {
          const cell = cellAt(e.clientX, e.clientY);
          if (cell) onPlace(cell.x, cell.y);
        }
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId);
      }}
    />
  );
}
