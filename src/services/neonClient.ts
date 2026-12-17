import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';
import { createRealtimeClient, type RealtimeClient } from '@neon/realtime/client';
import { drizzleParsers } from '@neon/realtime-drizzle/client';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL as string | undefined;
const realtimeUrl = import.meta.env.VITE_NEON_REALTIME_URL as string | undefined;

export const neonAuthClient = authUrl
  ? createAuthClient(authUrl, {
      adapter: BetterAuthReactAdapter(),
    })
  : null;

let sharedRealtimeClient: RealtimeClient | null = null;

export function getNeonRealtimeClient(): RealtimeClient | null {
  if (!realtimeUrl) return null;
  if (!sharedRealtimeClient) {
    sharedRealtimeClient = createRealtimeClient({
      url: realtimeUrl,
      parsers: { ...drizzleParsers },
      logLevel: import.meta.env.DEV ? 'warn' : 'error',
    });
  }
  return sharedRealtimeClient;
}
