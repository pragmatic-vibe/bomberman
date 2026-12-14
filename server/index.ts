import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type { ServerMessage } from '../shared/types';
import { RoomManager, type ClientConnection } from './RoomManager';
import { parseClientMessage } from './validate';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function resolveClientDist(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'client/dist'),
    // dist/server/index.js -> ../../client/dist = <repo>/client/dist
    path.resolve(moduleDir, '../../client/dist'),
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'index.html'))) return candidate;
  }
  return null;
}

function parsePort(raw: string | undefined): number {
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) return parsed;
  return 3001;
}

const PORT = parsePort(process.env.PORT);
const HOST = '0.0.0.0';
const clientDist = resolveClientDist();
const manager = new RoomManager();
const app = express();

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 8 * 1024,
  perMessageDeflate: false,
});

app.get('/health', (_req, res) => {
  const stats = manager.getStats();
  res.status(200).json({
    status: 'ok',
    service: 'pragmatic-bomberman',
    uptimeSeconds: Math.round(process.uptime()),
    rooms: stats.rooms,
    activeGames: stats.activeGames,
    connectedPlayers: stats.connectedPlayers,
    sockets: wss.clients.size,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

if (clientDist) {
  app.use(
    express.static(clientDist, {
      index: false,
      fallthrough: true,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );

  const indexHtml = path.join(clientDist, 'index.html');
  app.get('*', (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || path.extname(req.path) !== '') {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexHtml);
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text/plain')
      .send(
        'Pragmatic Bomberman game server is running. In development, open the Vite dev server (http://localhost:5173).',
      );
  });
}

/* ------------------------------------------------------------------ */
/* WebSocket upgrade + connection handling on the same HTTP port       */
/* ------------------------------------------------------------------ */

server.on('upgrade', (req, socket, head) => {
  let pathname: string;
  try {
    pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }

  if (pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

type AliveSocket = WebSocket & { isAlive?: boolean };

const RATE_CAPACITY = 100;
const RATE_REFILL_PER_SECOND = 35;

wss.on('connection', (ws: WebSocket) => {
  const clientId = randomUUID();
  const aliveSocket = ws as AliveSocket;
  aliveSocket.isAlive = true;
  ws.on('pong', () => {
    aliveSocket.isAlive = true;
  });

  const client: ClientConnection = {
    id: clientId,
    send(message: ServerMessage) {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(JSON.stringify(message));
      } catch {
        // Socket is closing; the close handler removes the player.
      }
    },
  };

  client.send({ type: 'welcome', clientId, serverTime: Date.now() });

  let tokens = RATE_CAPACITY;
  let lastRefill = Date.now();
  let lastRateLimitNotice = 0;

  ws.on('message', (data, isBinary) => {
    const now = Date.now();
    tokens = Math.min(RATE_CAPACITY, tokens + ((now - lastRefill) / 1000) * RATE_REFILL_PER_SECOND);
    lastRefill = now;

    if (isBinary) {
      client.send({
        type: 'error',
        code: 'INVALID_MESSAGE',
        message: 'Binary messages are not supported.',
      });
      return;
    }

    if (tokens < 1) {
      if (now - lastRateLimitNotice > 1000) {
        lastRateLimitNotice = now;
        client.send({
          type: 'error',
          code: 'RATE_LIMITED',
          message: 'Whoa, slow down a little!',
        });
      }
      return;
    }
    tokens -= 1;

    let raw: unknown;
    try {
      raw = JSON.parse(data.toString());
    } catch {
      client.send({ type: 'error', code: 'BAD_JSON', message: 'Could not parse that message.' });
      return;
    }

    const parsed = parseClientMessage(raw);
    if (!parsed.ok) {
      client.send({ type: 'error', code: parsed.code, message: parsed.message });
      return;
    }

    try {
      manager.handleMessage(client, parsed.message);
    } catch (error) {
      console.error('[ws] message handler failed:', error);
      client.send({
        type: 'error',
        code: 'SERVER_ERROR',
        message: 'Something went wrong on the server. Please try again.',
      });
    }
  });

  ws.on('error', () => {
    // 'close' fires immediately after an error; cleanup happens there.
  });

  ws.on('close', () => {
    manager.removeClient(client);
  });
});

// Terminate half-open connections so ghosts never linger in lobby rosters.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    const aliveSocket = ws as AliveSocket;
    if (aliveSocket.isAlive === false) {
      ws.terminate();
      continue;
    }
    aliveSocket.isAlive = false;
    try {
      ws.ping();
    } catch {
      // Ignore; the next heartbeat or close event handles it.
    }
  }
}, 25_000);
heartbeat.unref?.();

server.listen(PORT, HOST, () => {
  console.log(
    `[server] Pragmatic Bomberman listening on http://localhost:${PORT} ` +
      `(client: ${clientDist ? 'serving client/dist' : 'dev mode — use the Vite dev server'})`,
  );
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down...`);
  clearInterval(heartbeat);
  manager.dispose();

  for (const ws of wss.clients) {
    try {
      ws.close(1001, 'Server shutting down');
    } catch {
      // Ignore.
    }
  }
  wss.close();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
