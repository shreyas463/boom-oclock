import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { WebSocketServer } from "ws";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const hostname = "0.0.0.0";
const TICK_MS = 250;
const MAX_SOCKETS = 4000;
const MAX_BUFFER = 64 * 1024;
const MAX_MISSES = 8;

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

const server = createServer((req, res) => {
  handle(req, res, parse(req.url || "/", true));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const rooms = new Map();

server.on("upgrade", (req, socket, head) => {
  const { pathname } = parse(req.url || "/");
  if (pathname !== "/ws") {
    if (!dev) socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

async function refresh(room) {
  if (room.busy || room.sockets.size === 0) return;
  room.busy = true;
  try {
    const target = `http://127.0.0.1:${port}/api/state?board=${encodeURIComponent(room.board)}`;
    const res = await fetch(target);
    if (!res.ok) return;
    const payload = await res.text();
    let version = room.version;
    try {
      version = JSON.parse(payload).version ?? version;
    } catch {
      return;
    }
    if (version === room.version && room.payload) {
      payloadSend(room, room.payload, false);
      return;
    }
    room.version = version;
    room.payload = payload;
    payloadSend(room, payload, true);
  } catch {
    /* clients also fall back to SSE or polling */
  } finally {
    room.busy = false;
  }
}

function payloadSend(room, payload, changed) {
  for (const ws of room.sockets) {
    if (ws.readyState !== ws.OPEN) continue;
    if (!changed && ws.caughtUp) continue;
    if (ws.bufferedAmount > MAX_BUFFER) {
      ws.misses = (ws.misses || 0) + 1;
      if (ws.misses >= MAX_MISSES) ws.close(1013, "slow client");
      continue;
    }
    ws.misses = 0;
    ws.send(payload);
    ws.caughtUp = true;
  }
}

wss.on("connection", (ws, req) => {
  const url = new URL(req.url || "/ws", "http://127.0.0.1");
  const board = url.searchParams.get("board") || "public";
  let room = rooms.get(board);
  if (!room) {
    room = { board, sockets: new Set(), timer: null, busy: false, version: 0, payload: null };
    room.timer = setInterval(() => void refresh(room), TICK_MS);
    rooms.set(board, room);
  }
  if (room.sockets.size >= MAX_SOCKETS) {
    ws.close(1013, "board full");
    return;
  }
  ws.caughtUp = false;
  ws.misses = 0;
  room.sockets.add(ws);
  if (room.payload) {
    ws.send(room.payload);
    ws.caughtUp = true;
  } else {
    void refresh(room);
  }
  ws.on("close", () => {
    room.sockets.delete(ws);
    if (room.sockets.size === 0) {
      clearInterval(room.timer);
      rooms.delete(board);
    }
  });
});

server.listen(port, hostname, () => {
  console.log(`Boom O'Clock listening on http://127.0.0.1:${port}`);
});
