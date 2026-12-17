import { useEffect, useRef, useState } from 'react';

export interface ClinicRealtimeEvent {
  type: string;
  payload: unknown;
  timestamp: number;
}

export function useClinicRealtime(
  staffToken: string,
  onEvent: (event: ClinicRealtimeEvent) => void,
  onReconnect?: () => void,
  enabled: boolean = true,
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const onReconnectRef = useRef(onReconnect);
  onReconnectRef.current = onReconnect;

  useEffect(() => {
    if (!staffToken || !enabled) {
      setConnected(false);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let retryAttempt = 0;
    let hasConnectedOnce = false;

    const connect = () => {
      if (cancelled) return;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(url);

        ws.onopen = () => {
          retryAttempt = 0;
          ws?.send(JSON.stringify({ type: 'auth', token: staffToken }));
          pingTimer = setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25000);
        };

        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(String(evt.data)) as ClinicRealtimeEvent;
            if (parsed.type === 'sync:ready') {
              setConnected(true);
              if (hasConnectedOnce) {
                onReconnectRef.current?.();
              }
              hasConnectedOnce = true;
              return;
            }
            if (parsed.type === 'pong') return;
            onEventRef.current(parsed);
          } catch {
            // Ignore malformed socket message
          }
        };

        ws.onclose = () => {
          setConnected(false);
          if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!cancelled) {
            const delay = Math.min(8000, 800 * Math.pow(1.6, retryAttempt));
            retryAttempt += 1;
            reconnectTimer = setTimeout(connect, delay);
          }
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        setConnected(false);
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      }
    };

    connect();

    return () => {
      cancelled = true;
      setConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (ws) ws.close();
    };
  }, [staffToken, enabled]);

  return { connected };
}
