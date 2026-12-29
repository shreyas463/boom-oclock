import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { WebSocketServer } from "ws";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const hostname = "0.0.0.0";

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

const server = createServer((req, res) => {
  handle(req, res, parse(req.url || "/", true));
});

const wss = new WebSocketServer({ noServer: true });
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
  if (room.busy) return;
  room.busy = true;
  try {
    const target = `http://127.0.0.1:${port}/api/state?board=${encodeURIComponent(room.board)}`;
    const res = await fetch(target);
    if (!res.ok) return;
    const snap = await res.json();
    const payload = JSON.stringify(snap);
    for (const ws of room.sockets) {
      if (ws.readyState === ws.OPEN) ws.send(payload);
    }
  } catch {
    /* clients also fall back to SSE or polling */
  } finally {
    room.busy = false;
  }
}

wss.on("connection", (ws, req) => {
  const url = new URL(req.url || "/ws", "http://127.0.0.1");
  const board = url.searchParams.get("board") || "public";
  let room = rooms.get(board);
  if (!room) {
    room = { board, sockets: new Set(), timer: null, busy: false };
    room.timer = setInterval(() => void refresh(room), 400);
    rooms.set(board, room);
    void refresh(room);
  }
  room.sockets.add(ws);
  void refresh(room);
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
