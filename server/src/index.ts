import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DuelRoom } from './DuelRoom';
import { findRoomIdByCode } from './registry';
import { normalizeCode } from '../../shared/pvp';
import { rewardFor } from '../../shared/items';
import {
  buyItemFor,
  createProfile,
  creditCoins,
  creditReward,
  forgeFor,
  getProfile,
  leaderboard,
  type ProfileActionError,
} from './profiles';

function actionStatus(err: ProfileActionError): number {
  if (err === 'not_found') return 404;
  if (err === 'bad_item') return 400;
  return 409;
}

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

  app.use(express.json({ limit: '8kb' }));

  // Hồ sơ người chơi trên máy chủ. Lần đầu gọi không có mã thì máy chủ tạo hồ sơ mới và trả mã người chơi.
  app.post('/api/profile', (req, res) => {
    const token = (req.body as { token?: unknown } | undefined)?.token;
    const existing = getProfile(token);
    if (existing && typeof token === 'string') {
      res.json({ token, profile: existing });
      return;
    }
    res.json(createProfile());
  });

  // Mua đạo cụ: máy chủ tự kiểm tra xu và túi.
  app.post('/api/profile/buy', (req, res) => {
    const body = (req.body ?? {}) as { token?: unknown; id?: unknown };
    const out = buyItemFor(body.token, body.id);
    if ('error' in out) {
      res.status(actionStatus(out.error)).json({ error: out.error });
      return;
    }
    res.json(out);
  });

  // Rèn phù phép: máy chủ tự trừ xu và quay kết quả.
  app.post('/api/profile/forge', (req, res) => {
    const body = (req.body ?? {}) as { token?: unknown };
    const out = forgeFor(body.token);
    if ('error' in out) {
      res.status(actionStatus(out.error)).json({ error: out.error });
      return;
    }
    res.json(out);
  });

  // Thưởng trận offline: máy chủ tự tính mức thưởng từ kết quả gửi lên.
  app.post('/api/profile/reward', (req, res) => {
    const body = (req.body ?? {}) as { token?: unknown; outcome?: unknown };
    const outcome = body.outcome === 'win' || body.outcome === 'lose' || body.outcome === 'draw' ? body.outcome : null;
    if (!outcome) {
      res.status(400).json({ error: 'bad_outcome' });
      return;
    }
    const reward = rewardFor(outcome, false);
    const out = creditReward(body.token, reward);
    if (!out) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.json({ profile: out.profile, reward, leveledUp: out.leveledUp, levelAfter: out.levelAfter });
  });

  // Cộng xu thưởng nhiệm vụ hằng ngày (máy khách tự theo dõi nhiệm vụ, máy chủ chỉ cộng xu).
  app.post('/api/profile/coins', (req, res) => {
    const body = (req.body ?? {}) as { token?: unknown; amount?: unknown };
    const out = creditCoins(body.token, body.amount);
    if ('error' in out) {
      res.status(actionStatus(out.error)).json({ error: out.error });
      return;
    }
    res.json(out);
  });

  // Bảng xếp hạng điểm online.
  app.get('/api/rank', (_req, res) => {
    res.json({ top: leaderboard() });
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
