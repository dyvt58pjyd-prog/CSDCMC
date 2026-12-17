import '../src/services/loadEnv.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClinicApp } from '../src/appServer.ts';

const app = createClinicApp({
  broadcastEvent: () => {
    // Stateless serverless functions sync via Neon Realtime + automatic client polling
  },
  supportsWs: false,
});

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(
    req as Parameters<typeof app>[0],
    res as Parameters<typeof app>[1],
  );
}
