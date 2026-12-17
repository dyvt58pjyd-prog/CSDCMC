import { useEffect, useRef, useState } from 'react';
import type {
  LiveQuerySnapshot,
  MaterializedLiveQuerySubscription,
  RawLiveQuerySubscription,
  SealedLiveQuery,
} from '@neon/realtime/client';
import { getNeonRealtimeClient } from '../services/neonClient.ts';
import type { LiveClinicAlertRow } from '../services/neonServices.ts';
import type { ClinicAlertRecord } from '../types/clinic.ts';

const RENEW_EARLY_MS = 10_000;
const RETRY_MS = 1_000;

function renewBeforeExpiry<Row>(
  subscription: RawLiveQuerySubscription<Row>,
  sealedQuery: SealedLiveQuery<Row>,
  fetchSealedQuery: () => Promise<SealedLiveQuery<Row>>,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function schedule(delay: number) {
    if (timer) clearTimeout(timer);
    if (!stopped) {
      timer = setTimeout(() => void renew(), delay);
    }
  }

  function scheduleBeforeExpiry(expiresAt: number) {
    schedule(Math.max(0, expiresAt - Date.now() - RENEW_EARLY_MS));
  }

  async function renew() {
    let next: SealedLiveQuery<Row>;
    try {
      next = await fetchSealedQuery();
    } catch {
      schedule(RETRY_MS);
      return;
    }
    scheduleBeforeExpiry(next.expiresAt);
    subscription.renew(next).catch(stop);
  }

  function stop() {
    stopped = true;
    if (timer) clearTimeout(timer);
  }

  scheduleBeforeExpiry(sealedQuery.expiresAt);
  return stop;
}

function mapRowToClinicAlert(row: LiveClinicAlertRow): ClinicAlertRecord {
  return {
    id: row.id,
    senderCode: row.sender_code,
    senderName: row.sender_name,
    targetRole: row.target_role,
    targetCode: row.target_code,
    alertType: (row.alert_type as ClinicAlertRecord['alertType']) || 'call',
    message: row.message,
    status: (row.status as ClinicAlertRecord['status']) || 'active',
    acknowledgedBy: row.acknowledged_by ?? '',
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    acknowledgedAt:
      row.acknowledged_at instanceof Date
        ? row.acknowledged_at.toISOString()
        : row.acknowledged_at
          ? String(row.acknowledged_at)
          : null,
  };
}

export function useNeonRealtimeAlerts(
  staffToken: string,
  onRowsUpdate: (alerts: ClinicAlertRecord[]) => void,
): { neonRealtimeStatus: 'idle' | 'connecting' | 'live' | 'stale' | 'error' } {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'stale' | 'error'>('idle');
  const onRowsRef = useRef(onRowsUpdate);
  onRowsRef.current = onRowsUpdate;

  useEffect(() => {
    const client = getNeonRealtimeClient();
    if (!staffToken || !client) {
      setStatus('idle');
      return;
    }

    let cancelled = false;
    let stopRenewing: (() => void) | null = null;
    let subscription: MaterializedLiveQuerySubscription<LiveClinicAlertRow> | null = null;

    const fetchSealed = async (): Promise<SealedLiveQuery<LiveClinicAlertRow>> => {
      const res = await fetch('/api/realtime/live-alerts', {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      if (!res.ok) {
        throw new Error(`Sealed query error (${res.status})`);
      }
      return (await res.json()) as SealedLiveQuery<LiveClinicAlertRow>;
    };

    const start = async () => {
      setStatus('connecting');
      try {
        const sealed = await fetchSealed();
        if (cancelled) return;

        subscription = client.subscribe<LiveClinicAlertRow>(sealed);
        stopRenewing = renewBeforeExpiry(subscription, sealed, fetchSealed);

        subscription.onChange((snapshot: LiveQuerySnapshot<LiveClinicAlertRow>) => {
          if (cancelled) return;
          if (
            snapshot.status === 'live' ||
            snapshot.status === 'connecting' ||
            snapshot.status === 'stale' ||
            snapshot.status === 'error'
          ) {
            setStatus(snapshot.status);
          }
          if (Array.isArray(snapshot.data)) {
            onRowsRef.current(snapshot.data.map(mapRowToClinicAlert));
          }
        });
      } catch {
        if (!cancelled) setStatus('error');
      }
    };

    void start();

    return () => {
      cancelled = true;
      stopRenewing?.();
      subscription?.unsubscribe();
    };
  }, [staffToken]);

  return { neonRealtimeStatus: status };
}
