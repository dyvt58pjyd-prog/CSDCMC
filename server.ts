import './src/services/loadEnv.ts';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { createClinicApp } from './src/appServer.ts';
import { verifyStaffToken } from './src/services/pinAuth.ts';
import { getStaffProfileByCode } from './src/db/queries.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const wss = new WebSocketServer({ noServer: true });
  const authenticatedSockets = new Set<WebSocket>();

  const broadcastEvent = (type: string, payload: unknown) => {
    const serialized = JSON.stringify({ type, payload, timestamp: Date.now() });
    for (const client of authenticatedSockets) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const app = createClinicApp({
    broadcastEvent,
    supportsWs: true,
  });

  const httpServer = http.createServer(app);

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url ?? '/', 'http://localhost');
    if (reqUrl.pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let isAuthed = false;

    const authTimeout = setTimeout(() => {
      if (!isAuthed && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Auth timeout');
      }
    }, 10000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const verified = verifyStaffToken(msg.token);
          if (!verified) {
            ws.close(4003, 'Unauthorized');
            return;
          }
          void (async () => {
            const profile = await getStaffProfileByCode(verified.code).catch(() => null);
            const updatedAtMs = profile?.updatedAt ? new Date(profile.updatedAt).getTime() : 0;
            if (!profile || !profile.isActive || verified.iat < updatedAtMs) {
              ws.close(4003, 'Unauthorized');
              return;
            }
            isAuthed = true;
            clearTimeout(authTimeout);
            authenticatedSockets.add(ws);
            ws.send(JSON.stringify({ type: 'sync:ready', timestamp: Date.now() }));
          })();
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
        }
      } catch {
        ws.close(4003, 'Unauthorized');
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      authenticatedSockets.delete(ws);
    });
  });

  // Standalone TV display page (old TV browsers cannot run the main app bundle)
  app.get('/display', (_req, res) => {
    res.sendFile(path.resolve(__dirname, 'public', 'tv-display.html'));
  });

  // Public online appointment booking page
  app.get('/book', (_req, res) => {
    res.sendFile(path.resolve(__dirname, 'public', 'book-appointment.html'));
  });

  // Vite middleware in dev (dynamically imported so production serverless never pulls Vite)
  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd && !process.env['VERCEL']) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000) || 3000;
  const host = process.env['HOST'] || '127.0.0.1';
  httpServer.listen(port, host, () => {
    console.log(`Chaudhari Skin & Dental Care ERP listening on http://${host}:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
