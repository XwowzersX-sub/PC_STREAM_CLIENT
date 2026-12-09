const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const PORT = Number(process.env.PORT || 10000);
const rooms = new Map();

app.disable("x-powered-by");
app.use(express.static("public", { extensions: ["html"] }));
app.get("/health", (_req, res) => res.json({ ok: true, service: "pc-stream-signaling" }));

function send(ws, message) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

server.on("upgrade", (req, socket, head) => {
  if (req.url !== "/signal") return socket.destroy();
  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
});

wss.on("connection", ws => {
  ws.role = null;
  ws.roomId = null;
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return send(ws, { type: "error", message: "Invalid message." }); }

    if (msg.type === "host-register") {
      const roomId = String(msg.roomId || "");
      const pinHash = String(msg.pinHash || "");
      if (!/^[a-f0-9-]{20,64}$/i.test(roomId) || !/^[a-f0-9]{64}$/i.test(pinHash)) {
        return send(ws, { type: "error", message: "Invalid host pairing details." });
      }
      const old = rooms.get(roomId);
      if (old?.host && old.host.readyState === WebSocket.OPEN) {
        return send(ws, { type: "error", message: "This host session is already active." });
      }
      rooms.set(roomId, { host: ws, viewer: null, pinHash, createdAt: Date.now() });
      ws.role = "host";
      ws.roomId = roomId;
      return send(ws, { type: "host-ready" });
    }

    if (msg.type === "viewer-join") {
      const roomId = String(msg.roomId || "");
      const room = rooms.get(roomId);
      if (!room || !room.host || room.host.readyState !== WebSocket.OPEN) {
        return send(ws, { type: "error", message: "Host is offline or the pairing code is incorrect." });
      }
      if (!safeEqual(msg.pinHash, room.pinHash)) {
        return send(ws, { type: "error", message: "Incorrect PIN." });
      }
      if (room.viewer && room.viewer.readyState === WebSocket.OPEN) {
        return send(ws, { type: "error", message: "This PC already has a viewer connected." });
      }
      room.viewer = ws;
      ws.role = "viewer";
      ws.roomId = roomId;
      send(ws, { type: "joined" });
      send(room.host, { type: "viewer-connected" });
      return;
    }

    const room = rooms.get(ws.roomId);
    if (!room) return;
    if (ws.role === "host" && room.viewer) send(room.viewer, msg);
    else if (ws.role === "viewer" && room.host) send(room.host, msg);
  });

  ws.on("close", () => {
    const room = rooms.get(ws.roomId);
    if (!room) return;
    if (ws.role === "host") {
      send(room.viewer, { type: "host-disconnected" });
      rooms.delete(ws.roomId);
    } else if (ws.role === "viewer") {
      room.viewer = null;
      send(room.host, { type: "viewer-disconnected" });
    }
  });
});

// Heartbeat detects browsers that were closed or lost internet.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    if (ws.readyState === WebSocket.OPEN) ws.ping();
  }
  const now = Date.now();
  for (const [id, room] of rooms) {
    // The room stays available for as long as its Windows host remains connected.
    if (!room.host || room.host.readyState !== WebSocket.OPEN) rooms.delete(id);
  }
}, 20_000);
heartbeat.unref();

server.listen(PORT, "0.0.0.0", () => console.log(`PC Stream signaling listening on ${PORT}`));
