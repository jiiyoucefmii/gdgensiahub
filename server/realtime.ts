// WebSocket hub: pushes "something changed" signals, notifications and live
// brainstorm-board traffic (cursors, drags, presence) to connected browsers.
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage, ServerMessage } from '../shared/types';
import { userFromCookieHeader } from './auth';

interface Client {
  ws: WebSocket;
  userId: number;
  boardEventId: number | null;
  alive: boolean;
}

const clients = new Set<Client>();

function send(c: Client, msg: ServerMessage) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
}

export function broadcast(msg: ServerMessage, filter: (c: Client) => boolean = () => true) {
  for (const c of clients) if (filter(c)) send(c, msg);
}

/** Tell every client to refetch data under these query scopes. */
export function changed(...scopes: string[]) {
  broadcast({ type: 'changed', scopes });
}

export function sendToUser(userId: number, msg: ServerMessage) {
  broadcast(msg, (c) => c.userId === userId);
}

export function broadcastBoard(eventId: number, msg: ServerMessage, exceptUserId?: number) {
  broadcast(msg, (c) => c.boardEventId === eventId && c.userId !== exceptUserId);
}

function presence(eventId: number) {
  const ids = [...new Set([...clients].filter((c) => c.boardEventId === eventId).map((c) => c.userId))];
  broadcastBoard(eventId, { type: 'board:presence', eventId, userIds: ids });
}

export function onlineUserIds(): number[] {
  return [...new Set([...clients].map((c) => c.userId))];
}

export function attachRealtime(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/ws')) return;
    // Browsers always send Origin: refuse pages from other sites.
    const origin = req.headers.origin;
    const sameSite = !origin || URL.parse(origin)?.host === req.headers.host;
    const user = sameSite ? userFromCookieHeader(req.headers.cookie) : null;
    if (!user || user.must_change_password) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const client: Client = { ws, userId: user.id, boardEventId: null, alive: true };
      clients.add(client);
      ws.on('pong', () => (client.alive = true));
      ws.on('message', (raw) => {
        let msg: ClientMessage;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        handle(client, msg);
      });
      ws.on('close', () => {
        clients.delete(client);
        if (client.boardEventId) presence(client.boardEventId);
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, 30_000);
  server.on('close', () => clearInterval(heartbeat));
}

function handle(c: Client, msg: ClientMessage) {
  switch (msg.type) {
    case 'board:join': {
      const prev = c.boardEventId;
      c.boardEventId = Number(msg.eventId) || null;
      if (prev && prev !== c.boardEventId) presence(prev);
      if (c.boardEventId) presence(c.boardEventId);
      break;
    }
    case 'board:leave': {
      const prev = c.boardEventId;
      c.boardEventId = null;
      if (prev) presence(prev);
      break;
    }
    case 'board:cursor':
      if (c.boardEventId)
        broadcastBoard(
          c.boardEventId,
          { type: 'board:cursor', eventId: c.boardEventId, userId: c.userId, x: +msg.x || 0, y: +msg.y || 0 },
          c.userId,
        );
      break;
    case 'board:moving':
      if (c.boardEventId && Array.isArray(msg.moves))
        broadcastBoard(
          c.boardEventId,
          { type: 'board:moving', eventId: c.boardEventId, userId: c.userId, moves: msg.moves.slice(0, 200) },
          c.userId,
        );
      break;
  }
}
