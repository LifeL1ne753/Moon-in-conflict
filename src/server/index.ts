import http from 'node:http';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { DEFAULT_WS_PORT } from '../network/protocol';
import { RoomManager } from './roomManager';

const PORT = Number(process.env.PORT || DEFAULT_WS_PORT);
const HOST = process.env.HOST || '0.0.0.0';
const TICK_MS = 50;

const roomManager = new RoomManager();

const httpServer = http.createServer((req, res) => {
  const reqPath = (req.url ?? '/').split('?')[0];

  if (reqPath === '/leaderboard') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ leaderboard: roomManager.getLeaderboard() }));
    return;
  }

  if (reqPath === '/health') {
    const status = roomManager.getServerStatus();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'moon-in-conflict-server',
        rooms: status.activeRooms,
        activeRooms: status.activeRooms,
        maxRooms: status.maxRooms,
        leaderboard: status.leaderboard ?? [],
        uptimeSec: Math.floor(process.uptime())
      })
    );
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Moon in Conflict – Autoritativer 1v1, 2v2 & 3v3 WebSocket-Server aktiv.\n');
});

const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws) => {
  roomManager.handleConnect(ws);

  ws.on('message', (data) => {
    roomManager.handleMessage(ws, data.toString('utf8'));
  });

  ws.on('close', () => {
    roomManager.handleDisconnect(ws);
  });

  ws.on('error', () => {
    roomManager.handleDisconnect(ws);
  });
});

let lastTickMs = Date.now();
const tickTimer = setInterval(() => {
  const nowMs = Date.now();
  const dtSec = Math.min(0.1, Math.max(0.01, (nowMs - lastTickMs) / 1000));
  lastTickMs = nowMs;
  roomManager.tickAll(dtSec, nowMs);
}, TICK_MS);

function getLanAddresses(): string[] {
  const nets = os.networkInterfaces();
  const out: string[] = [];
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) {
        out.push(net.address);
      }
    }
  }
  return out;
}

httpServer.listen(PORT, HOST, () => {
  console.log(
    `[Moon in Conflict Server] Autoritativer WebSocket-Server läuft auf ws://localhost:${PORT} (Limit: max. ${roomManager.getMaxRooms()} Lobbys/Matches)`
  );
  for (const ip of getLanAddresses()) {
    console.log(`[Moon in Conflict Server] WLAN / LAN erreichbar unter ws://${ip}:${PORT}`);
  }
});

const shutdown = (): void => {
  clearInterval(tickTimer);
  wss.close(() => {
    httpServer.close(() => process.exit(0));
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
