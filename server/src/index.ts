import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DuelRoom } from './DuelRoom';
import { findRoomIdByCode } from './registry';
import { normalizeCode } from '../../shared/pvp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// server/dist/index.mjs -> ../.. = gốc dự án -> dist/
const dist = path.resolve(__dirname, '..', '..', 'dist');
const port = Number(process.env.PORT) || 8000;
const host = process.env.HOST || '0.0.0.0';

function setupRoutes(app: express.Application): void {
  app.disable('x-powered-by');

  // Cho phép giao diện đặt ở tên miền khác gọi sang (ví dụ: giao diện trên Vercel, máy chủ này trên Render).
  const corsOrigin = process.env.CORS_ORIGIN || '*';
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, game: 'san-dau-4-nut', online: true });
  });

  // Tra mã phòng 5 ký tự -> roomId để vào phòng bằng mã / link / QR.
  app.get('/api/rooms/:code', (req, res) => {
    const code = normalizeCode(req.params.code);
    const roomId = code ? findRoomIdByCode(code) : undefined;
    if (!roomId) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.json({ code, roomId });
  });

  app.use(
    express.static(dist, {
      index: 'index.html',
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  // Mọi đường dẫn GET khác đều trả về trang chính.
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

const gameServer = new Server({
  transport: new WebSocketTransport({ maxPayload: 128 * 1024 }),
  express: setupRoutes,
});

gameServer.define('duel', DuelRoom);

await gameServer.listen(port, host);
console.log(`Combat Master đang chạy tại http://localhost:${port}`);
