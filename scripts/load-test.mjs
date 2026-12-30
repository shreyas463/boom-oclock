#!/usr/bin/env node
/**
 * Repeatable Boom O'Clock load test.
 *
 *   BOOM_LOAD_URL=http://127.0.0.1:3010 BOOM_LOAD_CLIENTS=120 node scripts/load-test.mjs
 *
 * Measures join and place latency, placement throughput, WebSocket fan-out,
 * error counts, and the server process RSS when BOOM_LOAD_PID is set.
 */
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const WebSocket = require("ws");

const BASE = process.env.BOOM_LOAD_URL || "http://127.0.0.1:3000";
const CLIENTS = Number(process.env.BOOM_LOAD_CLIENTS || 80);
const PLACE_ROUNDS = Number(process.env.BOOM_LOAD_PLACES || 3);
const SAME_IP = process.env.BOOM_LOAD_SAME_IP === "1";
const PID = Number(process.env.BOOM_LOAD_PID || 0);
const COUNTRIES = ["US", "JP", "BR", "DE", "FR", "IN", "GB", "CA", "AU", "KR"];

function uuid(n) {
  const hex = n.toString(16).padStart(12, "0");
  return `00000000-0000-4000-8000-${hex}`;
}

function pct(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[i] * 10) / 10;
}

function rssMb() {
  if (!PID) return null;
  try {
    const stat = fs.readFileSync(`/proc/${PID}/status`, "utf8");
    const line = stat.split("\n").find((l) => l.startsWith("VmRSS:"));
    return line ? Math.round(Number(line.replace(/\D/g, "")) / 1024) : null;
  } catch {
    return null;
  }
}

async function post(path, body, ip) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* raw */ }
  return { status: res.status, ms: performance.now() - t0, json, text };
}

function openSocket(board = "public") {
  const url = BASE.replace(/^http/, "ws") + `/ws?board=${encodeURIComponent(board)}`;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("ws timeout"));
    }, 8000);
    ws.on("open", () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

const rssBefore = rssMb();
const started = performance.now();

const sockets = [];
let wsMessages = 0;
let wsErrors = 0;
const wsOpen = await Promise.allSettled(
  Array.from({ length: CLIENTS }, async () => {
    const ws = await openSocket();
    ws.on("message", () => { wsMessages += 1; });
    sockets.push(ws);
    return ws;
  }),
);
wsErrors = wsOpen.filter((r) => r.status === "rejected").length;

const joinLat = [];
const joinStatus = {};
const players = [];
await Promise.all(Array.from({ length: CLIENTS }, async (_, i) => {
  const ip = SAME_IP ? "203.0.113.10" : `198.51.100.${(i % 250) + 1}`;
  const playerId = uuid(i + 1);
  const country = COUNTRIES[i % COUNTRIES.length];
  const result = await post("/api/join", { board: "public", playerId, country }, ip);
  joinLat.push(result.ms);
  joinStatus[result.status] = (joinStatus[result.status] || 0) + 1;
  if (result.status === 200) players.push({ playerId, country, ip, i });
}));

const placeLat = [];
const placeStatus = {};
const placeStart = performance.now();
for (let round = 0; round < PLACE_ROUNDS; round++) {
  await Promise.all(players.map(async (p) => {
    // Disjoint tiles so a 409 means the server rejected a legal placement.
    const slot = p.i * PLACE_ROUNDS + round;
    const x = slot % 8;
    const y = Math.floor(slot / 8) % 12;
    const result = await post("/api/place", { board: "public", playerId: p.playerId, x, y }, p.ip);
    placeLat.push(result.ms);
    placeStatus[result.status] = (placeStatus[result.status] || 0) + 1;
  }));
  await new Promise((r) => setTimeout(r, 1000));
}
const placeMs = performance.now() - placeStart;
const placedOk = placeStatus[200] || 0;

await new Promise((r) => setTimeout(r, 1200));
const rssAfter = rssMb();
for (const ws of sockets) ws.close();

const report = {
  url: BASE,
  clients: CLIENTS,
  sameIp: SAME_IP,
  wsConnected: sockets.length,
  wsErrors,
  wsMessages,
  join: {
    ok: joinStatus[200] || 0,
    status: joinStatus,
    p50: pct(joinLat, 50),
    p95: pct(joinLat, 95),
    max: pct(joinLat, 100),
  },
  place: {
    attempted: placeLat.length,
    ok: placedOk,
    status: placeStatus,
    p50: pct(placeLat, 50),
    p95: pct(placeLat, 95),
    max: pct(placeLat, 100),
    perSec: placeMs > 0 ? Math.round((placedOk / placeMs) * 10000) / 10 : 0,
    windowMs: Math.round(placeMs),
  },
  rssMb: { before: rssBefore, after: rssAfter },
  elapsedMs: Math.round(performance.now() - started),
};

console.log(JSON.stringify(report, null, 2));
