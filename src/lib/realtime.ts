// One WebSocket per tab. Server "changed" messages invalidate React Query
// caches so every screen stays live without manual refresh.
import type { QueryClient } from '@tanstack/react-query';
import type { ClientMessage, ServerMessage } from '../../shared/types';
import { toast } from './toast';

type Listener = (msg: ServerMessage) => void;
const listeners = new Set<Listener>();
let current: WebSocket | null = null;
let boardEventId: number | null = null;

export function onServerMessage(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function sendRealtime(msg: ClientMessage) {
  if (current?.readyState === WebSocket.OPEN) current.send(JSON.stringify(msg));
}

/** Tell the server which brainstorm board this tab is looking at (for presence & cursors). */
export function joinBoard(eventId: number | null) {
  boardEventId = eventId;
  sendRealtime(eventId ? { type: 'board:join', eventId } : { type: 'board:leave' });
}

export function connectRealtime(qc: QueryClient, navigate: (to: string) => void) {
  if (import.meta.env.VITE_DEMO_MODE === 'true') {
    let stopped = false;
    const interval = setInterval(() => {
      if (!stopped && document.visibilityState === 'visible') qc.invalidateQueries({ refetchType: 'active' });
    }, 10_000);
    // Poll once immediately so data changed before this tab opened appears without a reload.
    qc.invalidateQueries({ refetchType: 'active' });
    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }

  // State is per call so a stale connection (React StrictMode, reconnects)
  // can never overwrite or revive the live one.
  let stopped = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sock: WebSocket | null = null;

  const open = () => {
    if (stopped) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const s = new WebSocket(`${proto}://${location.host}/ws`);
    sock = s;
    current = s;
    s.onopen = () => {
      if (stopped) return s.close();
      if (retry > 0) qc.invalidateQueries(); // we may have missed updates while offline
      retry = 0;
      if (boardEventId) s.send(JSON.stringify({ type: 'board:join', eventId: boardEventId } satisfies ClientMessage));
    };
    s.onmessage = (e) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.type === 'changed') for (const scope of msg.scopes) qc.invalidateQueries({ queryKey: [scope] });
      if (msg.type === 'notify') {
        const n = msg.notification;
        toast(n.title, n.link ? { label: 'Open', run: () => navigate(n.link) } : undefined, 'notifications');
      }
      for (const l of listeners) l(msg);
    };
    s.onclose = () => {
      if (current === s) current = null;
      if (stopped) return;
      retry = Math.min(retry + 1, 6);
      timer = setTimeout(open, 500 * 2 ** retry);
    };
  };
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    sock?.close();
    if (current === sock) current = null;
  };
}
