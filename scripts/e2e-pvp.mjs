// Kiểm thử nhanh máy chủ phòng 1v1 bằng 2 máy khách tự động (không cần trình duyệt).
// Cách chạy:  npm start   (cửa sổ khác)  rồi  node scripts/e2e-pvp.mjs [địa-chỉ]
import { Client } from '@colyseus/sdk';

const BASE = (process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const GRIP = { x: 64, y: 112 };
const CANVAS = 128;

function fail(msg) {
  console.error('FAIL:', msg);
  process.exit(1);
}
function ok(msg) {
  console.log('OK:', msg);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Nén RGBA theo đoạn màu liên tiếp (giống packWeaponRgba trong shared/pvp.ts).
function packRgba(rgba) {
  const pixels = CANVAS * CANVAS;
  const out = [];
  let i = 0;
  while (i < pixels) {
    const p = i * 4;
    const [r, g, b, a] = [rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3]];
    let run = 1;
    while (run < 255 && i + run < pixels) {
      const q = (i + run) * 4;
      if (rgba[q] !== r || rgba[q + 1] !== g || rgba[q + 2] !== b || rgba[q + 3] !== a) break;
      run++;
    }
    out.push(run, r, g, b, a);
    i += run;
  }
  return new Uint8Array(out);
}

function makeWeapon(width, length, rgb) {
  const data = new Uint8Array(CANVAS * CANVAS * 4);
  const x0 = GRIP.x - Math.floor(width / 2);
  const y0 = GRIP.y - length;
  for (let y = y0; y < GRIP.y - 2; y++) {
    for (let x = x0; x < x0 + width; x++) {
      const i = (y * CANVAS + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return packRgba(data);
}

function connect(base) {
  const client = new Client(base);
  const rec = {
    client,
    room: null,
    lobby: null,
    start: null,
    snaps: [],
    events: [],
    end: null,
    toasts: [],
    resume: null,
    errors: [],
  };
  rec.attach = (room) => {
    rec.room = room;
    room.onMessage('lobby', (m) => (rec.lobby = m));
    room.onMessage('start', (m) => {
      rec.start = m;
      rec.snaps = [];
      rec.events = [];
      rec.end = null;
    });
    room.onMessage('resume', (m) => (rec.resume = m));
    room.onMessage('snap', (m) => {
      rec.snaps.push(m);
      if (rec.snaps.length > 40) rec.snaps.shift();
    });
    room.onMessage('ev', (list) => rec.events.push(...list));
    room.onMessage('end', (m) => (rec.end = m));
    room.onMessage('toast', (m) => rec.toasts.push(m.msg));
    return room;
  };
  return rec;
}

async function until(pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (pred()) return true;
    await wait(25);
  }
  fail(`hết thời gian chờ: ${label}`);
}

function seatOf(snap, seat) {
  return snap.p[seat];
}

function lastSnap(rec) {
  return rec.snaps[rec.snaps.length - 1];
}

async function main() {
  // 0. Máy chủ sống
  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  if (!health.ok) fail('health không ok');
  ok(`health: ${JSON.stringify(health)}`);

  // 1. Tạo phòng
  const A = connect(BASE);
  A.attach(await A.client.create('duel', { name: 'An' }));
  await until(() => A.lobby && A.lobby.code, 4000, 'A nhận mã phòng');
  const code = A.lobby.code;
  if (!/^[A-Z0-9]{5}$/.test(code)) fail(`mã phòng sai định dạng: ${code}`);
  if (A.lobby.hostId !== A.room.sessionId) fail('A phải là chủ phòng');
  ok(`tạo phòng, mã ${code}, chủ phòng A`);

  // 2. Tra mã phòng qua HTTP (chữ thường vẫn được) + mã sai trả 404
  const lo = await fetch(`${BASE}/api/rooms/${code.toLowerCase()}`).then((r) => r.json());
  if (!lo.roomId) fail('không tra được mã phòng viết thường');
  const bad = await fetch(`${BASE}/api/rooms/ZZZZZ`);
  if (bad.status !== 404) fail('mã sai phải trả 404');
  ok('tra mã phòng qua HTTP (và mã sai trả 404)');

  // 3. B vào phòng bằng roomId (như link mời / QR)
  const B = connect(BASE);
  B.attach(await B.client.joinById(lo.roomId, { name: 'Bình' }));
  await until(() => B.lobby && B.lobby.players.length === 2 && A.lobby.players.length === 2, 4000, 'cả hai thấy 2 người');
  const roomId = lo.roomId;
  if (B.lobby.hostId !== A.room.sessionId) fail('chủ phòng vẫn phải là A');
  ok('B vào phòng bằng roomId, sảnh có 2 người');

  // 4. Gửi vũ khí tự vẽ (RGBA 128x128) — máy chủ tự tính chỉ số
  A.room.send('weapon', { data: makeWeapon(4, 70, [210, 215, 230]), kind: 'sword' });
  B.room.send('weapon', { data: makeWeapon(16, 40, [240, 150, 60]), kind: 'sword' });
  await until(() => A.lobby.players.every((p) => p.weapon) && B.lobby.players.every((p) => p.weapon), 4000, 'cả hai có vũ khí');
  const wA = A.lobby.players.find((p) => p.id === A.room.sessionId).weapon;
  const wB = A.lobby.players.find((p) => p.id === B.room.sessionId).weapon;
  if (!(wA.stats.range > wB.stats.range)) fail('vũ khí dài phải có tầm xa hơn');
  if (!(wA.stats.cooldown > wB.stats.cooldown)) fail('vũ khí dài phải hồi đòn lâu hơn');
  if (!(wB.stats.damage > wA.stats.damage)) fail('vũ khí nhiều mực phải đau hơn');
  ok(`vũ khí: A tầm ${wA.stats.range.toFixed(1)}/hồi ${wA.stats.cooldown.toFixed(2)}s/ST ${wA.stats.damage.toFixed(1)}, B tầm ${wB.stats.range.toFixed(1)}/ST ${wB.stats.damage.toFixed(1)}`);

  // 5. Vũ khí không hợp lệ bị từ chối
  B.room.send('weapon', { data: new Uint8Array(10) });
  await until(() => B.toasts.length > 0, 2000, 'B nhận báo lỗi vũ khí');
  ok('vũ khí sai bị máy chủ từ chối + báo lỗi');

  // 6. Sẵn sàng; B (không phải chủ phòng) không bắt đầu được
  A.room.send('ready', { value: true });
  B.room.send('ready', { value: true });
  await until(() => A.lobby.players.every((p) => p.ready), 3000, 'cả hai sẵn sàng');
  B.room.send('start', {});
  await wait(350);
  if (B.start) fail('người không phải chủ phòng không được bắt đầu');
  ok('cả hai sẵn sàng, người lạ không bắt đầu được');

  // 7. Chủ phòng bắt đầu
  A.room.send('start', {});
  await until(() => A.start && B.start, 3000, 'nhận tin bắt đầu');
  if (A.start.players.length !== 2) fail('trận phải có 2 người');
  await until(() => A.snaps.length >= 3 && B.snaps.length >= 3, 3000, 'nhận gói trạng thái');
  ok(`trận bắt đầu, nhận ${A.snaps.length} gói trạng thái (30 Hz)`);

  // 8. Di chuyển: A sang phải, B sang trái đến gần nhau
  const mySeatA = A.start.players.find((p) => p.id === A.room.sessionId).seat;
  const seatB = B.start.players.find((p) => p.id === B.room.sessionId).seat;
  const s0 = lastSnap(A);
  const a0 = seatOf(s0, mySeatA)[0];
  const b0 = seatOf(s0, seatB)[0];
  const t0 = Date.now();
  while (Date.now() - t0 < 1900) {
    A.room.send('input', { x: 1, y: 0 });
    B.room.send('input', { x: -1, y: 0 });
    await wait(60);
  }
  A.room.send('input', { x: 0, y: 0 });
  B.room.send('input', { x: 0, y: 0 });
  await wait(180);
  const s1 = lastSnap(A);
  const a1 = seatOf(s1, mySeatA)[0];
  const b1 = seatOf(s1, seatB)[0];
  if (!(a1 > a0 + 100)) fail(`A phải đi sang phải (${a0} -> ${a1})`);
  if (!(b1 < b0 - 80)) fail(`B phải đi sang trái (${b0} -> ${b1})`);
  ok(`di chuyển đồng bộ: A ${a0.toFixed(0)}→${a1.toFixed(0)}, B ${b0.toFixed(0)}→${b1.toFixed(0)}`);

  // 9. Cả 3 chiêu của A: nhắm tự động vào B, gây sát thương
  const bHp0 = seatOf(lastSnap(A), seatB)[3];
  A.room.send('skill', { i: 0 }); // Chém
  await until(() => A.events.some((e) => e.k === 'hit'), 2500, 'Chém trúng B');
  await until(() => seatOf(lastSnap(A), seatB)[3] < bHp0, 1500, 'máu B giảm trong gói trạng thái');
  const bHp1 = seatOf(lastSnap(A), seatB)[3];
  if (!(bHp1 < bHp0)) fail(`Chém phải trừ máu B (${bHp0} -> ${bHp1})`);
  ok(`Chém trúng: B ${bHp0} → ${bHp1} máu`);

  A.room.send('skill', { i: 1 }); // Lướt chém
  await until(() => A.events.some((e) => e.k === 'dash'), 2000, 'có sự kiện Lướt chém');
  await wait(450);
  A.room.send('skill', { i: 2 }); // Xoáy kiếm
  await until(() => A.events.some((e) => e.k === 'spin'), 2000, 'có sự kiện Xoáy kiếm');
  await wait(250);
  const kinds = new Set(A.events.map((e) => e.k));
  if (!kinds.has('slash') || !kinds.has('dash') || !kinds.has('spin')) fail('phải có đủ sự kiện 3 chiêu');
  ok(`sự kiện chiêu: ${[...kinds].join(', ')}`);

  // 10. Hồi chiêu do máy chủ quyết định: bấm dồn 5 lần chỉ ăn 1 đòn
  // Bị đẩy lùi sau đòn trước nên A bước lại gần trước.
  await wait(750); // chờ hồi chiêu Chém xong
  const speedA = A.start.players.find((p) => p.id === A.room.sessionId).stats.speed;
  async function closeIn(target = 24) {
    for (let step = 0; step < 12; step++) {
      const s = lastSnap(A);
      const a = seatOf(s, mySeatA);
      const b = seatOf(s, seatB);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dist = Math.hypot(dx, dy);
      if (dist <= target) break;
      const ms = Math.min(650, Math.max(50, ((dist - target + 6) / speedA) * 1000));
      const tw = Date.now();
      while (Date.now() - tw < ms) {
        A.room.send('input', { x: Math.sign(dx), y: Math.sign(dy) });
        await wait(40);
      }
      A.room.send('input', { x: 0, y: 0 });
      await wait(90);
    }
  }
  await closeIn();
  const countHits = () => A.events.filter((e) => e.k === 'hit' && e.target === seatB).length;
  const hpCheck = seatOf(lastSnap(A), seatB)[3];
  const hitsBefore = countHits();
  for (let i = 0; i < 5; i++) A.room.send('skill', { i: 0 });
  await wait(250);
  const hitsAdded = countHits() - hitsBefore;
  const hpAfterSpam = seatOf(lastSnap(A), seatB)[3];
  if (hitsAdded !== 1) fail(`bấm dồn 5 lần chỉ được trúng 1 lần, nhận ${hitsAdded}`);
  if (!(hpAfterSpam < hpCheck)) fail('đòn hợp lệ phải trừ máu B');
  ok('chống spam chiêu: bấm dồn 5 lần chỉ tính 1 đòn');

  // 11. Đánh đến khi B hết máu
  let guard = 0;
  while (!A.end && guard < 45) {
    guard++;
    await closeIn();
    A.room.send('skill', { i: 0 });
    await wait(650);
  }
  await until(() => A.end && B.end, 3000, 'nhận kết quả trận');
  if (A.end.winnerId !== A.room.sessionId) fail(`A phải thắng, winner=${A.end.winnerId}`);
  if (A.end.reason !== 'ko') fail(`lý do phải là ko, nhận ${A.end.reason}`);
  const bHpEnd = seatOf(lastSnap(A), seatB)[3];
  if (bHpEnd !== 0) fail(`B phải còn 0 máu, còn ${bHpEnd}`);
  ok(`A thắng B sau ${guard} đòn, kết thúc lúc ${A.end.timeSec.toFixed(1)}s`);

  // 12. Đấu lại: A bấm Đấu lại → về sảnh, A sẵn sàng; B sẵn sàng; A bắt đầu
  const lobby1A = A.lobby;
  const lobby1B = B.lobby;
  A.room.send('again', { ready: true });
  await until(
    () => A.lobby !== lobby1A && B.lobby !== lobby1B && A.lobby.phase === 'lobby' && B.lobby.phase === 'lobby',
    3000,
    'về sảnh chờ',
  );
  const rA = A.lobby.players.find((p) => p.id === A.room.sessionId);
  if (!rA.ready) fail('A phải đang sẵn sàng sau khi bấm Đấu lại');
  B.room.send('ready', { value: true });
  await until(() => A.lobby.players.every((p) => p.ready), 3000, 'B sẵn sàng');
  const start1A = A.start;
  const start1B = B.start;
  A.room.send('start', {});
  await until(() => A.start !== start1A && B.start !== start1B, 3000, 'ván 2 bắt đầu');
  await wait(200);
  const hp2 = seatOf(lastSnap(A), seatB)[3];
  if (hp2 !== wB.stats.hp) fail(`ván 2 phải hồi đầy máu B (${hp2}/${wB.stats.hp})`);
  ok('ván 2 bắt đầu, máu hồi đầy');

  // 13. B rời phòng giữa trận → A thắng, lý do forfeit
  await B.room.leave();
  await until(() => A.end && A.end.reason === 'forfeit', 4000, 'nhận kết quả bỏ trận');
  if (A.end.winnerId !== A.room.sessionId) fail('A phải thắng khi B rời');
  ok('B rời phòng: A thắng (forfeit)');

  // 14. Rời phòng, phòng tự dọn
  await A.room.leave();
  await wait(400);
  const gone = await fetch(`${BASE}/api/rooms/${code}`);
  if (gone.status !== 404) fail('phòng rỗng phải tự hủy và mã phải hết hiệu lực');
  ok('phòng rỗng tự hủy');

  // 15. Phòng thử Cung thủ + Hải vương (đinh ba): bắn tên, lộn né, mưa tên, chiêu cuối
  {
    const C = connect(BASE);
    C.attach(await C.client.create('duel', { name: 'Cung' }));
    await until(() => C.lobby && C.lobby.code, 4000, 'C nhận mã phòng');
    const code2 = C.lobby.code;
    const info2 = await fetch(`${BASE}/api/rooms/${code2}`).then((r) => r.json());
    const D = connect(BASE);
    D.attach(await D.client.joinById(info2.roomId, { name: 'Hải vương' }));
    await until(() => D.lobby && D.lobby.players.length === 2, 4000, 'D vào phòng');
    C.room.send('weapon', { data: makeWeapon(8, 60, [240, 150, 60]), kind: 'bow' });
    D.room.send('weapon', { data: makeWeapon(6, 70, [80, 200, 220]), kind: 'trident' });
    await until(() => C.lobby.players.every((p) => p.weapon), 4000, 'cả hai có vũ khí');
    const wC = C.lobby.players.find((p) => p.id === C.room.sessionId).weapon;
    const wD = C.lobby.players.find((p) => p.id === D.room.sessionId).weapon;
    if (wC.kind !== 'bow' || wD.kind !== 'trident') fail('loại vũ khí phải được giữ đúng');
    if (wC.stats.hp !== Math.round(120 * 0.85)) fail(`máu cung thủ phải là 102, nhận ${wC.stats.hp}`);
    if (wD.stats.hp !== Math.round(120 * 1.05)) fail(`máu hải vương phải là 126, nhận ${wD.stats.hp}`);
    ok(`loại vũ khí: cung (máu ${wC.stats.hp}), đinh ba (máu ${wD.stats.hp})`);

    C.room.send('ready', { value: true });
    D.room.send('ready', { value: true });
    await until(() => C.lobby.players.every((p) => p.ready), 3000, 'cả hai sẵn sàng');
    C.room.send('start', {});
    await until(() => C.start && D.start, 3000, 'trận cung thủ bắt đầu');
    await until(() => C.snaps.length >= 3, 2000, 'có gói trạng thái');
    const seatC = C.start.players.find((p) => p.id === C.room.sessionId).seat;
    const seatD = D.start.players.find((p) => p.id === D.room.sessionId).seat;

    // Lại gần nhau cho vừa tầm bắn (cung đã giảm tầm nên cần gần hơn)
    const tw = Date.now();
    while (Date.now() - tw < 1300) {
      C.room.send('input', { x: 1, y: 0 });
      D.room.send('input', { x: -1, y: 0 });
      await wait(50);
    }
    C.room.send('input', { x: 0, y: 0 });
    D.room.send('input', { x: 0, y: 0 });
    await wait(250);
    // Bắn tên: trúng và trừ máu D
    const dHp0 = seatOf(lastSnap(C), seatD)[3];
    C.room.send('skill', { i: 0 });
    await until(() => C.events.some((e) => e.k === 'shot'), 1000, 'có sự kiện bắn tên');
    await until(() => C.events.some((e) => e.k === 'hit' && e.target === seatD), 2500, 'tên trúng D');
    await until(() => seatOf(lastSnap(C), seatD)[3] < dHp0, 1500, 'máu D giảm');
    const dHp1 = seatOf(lastSnap(C), seatD)[3];
    ok(`cung bắn tên trúng: D ${dHp0} → ${dHp1} máu`);

    // Lộn né: lùi về sau (x giảm)
    await wait(150);
    const cX0 = seatOf(lastSnap(C), seatC)[0];
    C.room.send('skill', { i: 1 });
    await until(() => C.events.filter((e) => e.k === 'dash').length >= 1, 1000, 'có sự kiện lộn né');
    await wait(350);
    const cX1 = seatOf(lastSnap(C), seatC)[0];
    if (!(cX1 < cX0 - 30)) fail(`lộn né phải lùi về sau (${cX0} -> ${cX1})`);
    ok(`lộn né lùi: ${cX0.toFixed(0)} → ${cX1.toFixed(0)}`);

    // Mưa tên: rơi sau 0.45s vào chỗ D
    const dHp2 = seatOf(lastSnap(C), seatD)[3];
    C.room.send('skill', { i: 2 });
    await until(() => C.events.some((e) => e.k === 'rain'), 1000, 'có sự kiện mưa tên');
    await wait(750);
    const dHp3 = seatOf(lastSnap(C), seatD)[3];
    if (!(dHp3 < dHp2)) fail(`mưa tên phải trúng D (${dHp2} -> ${dHp3})`);
    ok(`mưa tên trúng: D ${dHp2} → ${dHp3} máu`);

    // Chiêu cuối cung: Xuyên Vân Tiễn (xuyên qua, bay xa)
    C.room.send('input', { x: 0, y: 0 });
    C.room.send('skill', { i: 3 });
    await until(() => C.events.some((e) => e.k === 'shot' && e.ult === true), 1000, 'có chiêu cuối Xuyên Vân Tiễn');
    await wait(900);
    const dHp4 = seatOf(lastSnap(C), seatD)[3];
    if (!(dHp4 < dHp3)) fail(`Xuyên Vân Tiễn phải trúng D (${dHp3} -> ${dHp4})`);
    ok(`Xuyên Vân Tiễn trúng: D ${dHp3} → ${dHp4} máu`);
    const cShot = C.events.find((e) => e.k === 'shot' && e.ult === true);
    if (!cShot.pierce) fail('Xuyên Vân Tiễn phải xuyên qua');
    // Bắn liền lần nữa không được vì đang hồi chiêu cuối
    C.room.send('skill', { i: 3 });
    await wait(120);
    if (C.events.filter((e) => e.k === 'shot' && e.ult === true).length !== 1) fail('chiêu cuối đang hồi không được bắn tiếp');
    ok('Xuyên Vân Tiễn: xuyên, hồi 22s');

    // Hải vương: Đâm ba mũi + chiêu cuối Hải Triều Nộ
    D.room.send('input', { x: -1, y: 0 });
    await wait(500);
    D.room.send('input', { x: 0, y: 0 });
    await wait(120);
    D.room.send('skill', { i: 0 });
    await until(() => D.events.some((e) => e.k === 'thrust'), 1000, 'có sự kiện đâm ba mũi');
    await wait(200);
    D.room.send('skill', { i: 3 });
    await until(() => D.events.some((e) => e.k === 'slam' && e.ult === true), 1000, 'có Hải Triều Nộ');
    await wait(400);
    ok('Hải vương: đâm ba mũi + Hải Triều Nộ (slam)');

    await C.room.leave();
    await D.room.leave();
    await wait(300);
  }

  // 16. Phòng thử Trọng kích + Ngựa đồng
  {
    const E = connect(BASE);
    E.attach(await E.client.create('duel', { name: 'Trọng binh' }));
    await until(() => E.lobby && E.lobby.code, 4000, 'E nhận mã phòng');
    const info3 = await fetch(`${BASE}/api/rooms/${E.lobby.code}`).then((r) => r.json());
    const F = connect(BASE);
    F.attach(await F.client.joinById(info3.roomId, { name: 'Kỵ sĩ' }));
    await until(() => F.lobby && F.lobby.players.length === 2, 4000, 'F vào phòng');
    E.room.send('weapon', { data: makeWeapon(10, 70, [170, 180, 210]), kind: 'mace' });
    F.room.send('weapon', { data: makeWeapon(6, 58, [200, 150, 70]), kind: 'horse' });
    await until(() => E.lobby.players.every((p) => p.weapon), 4000, 'cả hai có vũ khí');
    const wE = E.lobby.players.find((p) => p.id === E.room.sessionId).weapon;
    const wF = F.lobby.players.find((p) => p.id === F.room.sessionId).weapon;
    if (wE.kind !== 'mace' || wF.kind !== 'horse') fail('loại vũ khí mới phải được giữ đúng');
    if (wE.stats.hp !== Math.round(120 * 1.15)) fail(`máu trọng kích phải là 138, nhận ${wE.stats.hp}`);
    if (wF.stats.hp !== 120) fail(`máu ngựa đồng phải là 120, nhận ${wF.stats.hp}`);
    ok(`loại mới: trọng kích (máu ${wE.stats.hp}), ngựa đồng (máu ${wF.stats.hp})`);

    E.room.send('ready', { value: true });
    F.room.send('ready', { value: true });
    await until(() => E.lobby.players.every((p) => p.ready), 3000, 'cả hai sẵn sàng');
    E.room.send('start', {});
    await until(() => E.start && F.start, 3000, 'trận mới bắt đầu');
    await until(() => E.snaps.length >= 3, 2000, 'có gói trạng thái');
    const seatE = E.start.players.find((p) => p.id === E.room.sessionId).seat;
    const seatF = F.start.players.find((p) => p.id === F.room.sessionId).seat;

    // Ngựa đồng chạy nhanh hơn trọng kích
    const e0 = lastSnap(E);
    const dxE0 = seatOf(e0, seatE)[0];
    const dxF0 = seatOf(e0, seatF)[0];
    const tw2 = Date.now();
    while (Date.now() - tw2 < 700) {
      E.room.send('input', { x: -1, y: 0 });
      F.room.send('input', { x: -1, y: 0 });
      await wait(40);
    }
    E.room.send('input', { x: 0, y: 0 });
    F.room.send('input', { x: 0, y: 0 });
    await wait(180);
    const e1 = lastSnap(E);
    const moveE = dxE0 - seatOf(e1, seatE)[0];
    const moveF = dxF0 - seatOf(e1, seatF)[0];
    if (!(moveF > moveE + 1)) fail(`ngựa đồng phải chạy nhanh hơn (trọng kích ${moveE.toFixed(1)}, ngựa ${moveF.toFixed(1)})`);
    ok(`ngựa đồng chạy nhanh hơn: ${moveF.toFixed(0)} px so với ${moveE.toFixed(0)} px`);

    // Trọng kích: Đập búa + chiêu cuối Thiên Thạch Kích (slam)
    E.room.send('skill', { i: 0 });
    await until(() => E.events.some((e) => e.k === 'slash'), 1000, 'có Đập búa');
    await wait(150);
    E.room.send('skill', { i: 3 });
    await until(() => E.events.some((e) => e.k === 'slam' && e.ult === true), 1000, 'có Thiên Thạch Kích');
    ok('Trọng kích: Đập búa + Thiên Thạch Kích (slam)');

    // Ngựa đồng: Húc đồng, Phi nước đại, Vó ngựa sắt, Vạn Mã Bôn Đằng (lao xuyên)
    F.room.send('skill', { i: 0 });
    await until(() => F.events.some((e) => e.k === 'thrust'), 1000, 'có Húc đồng');
    await wait(650);
    F.room.send('skill', { i: 1 });
    await until(() => F.events.some((e) => e.k === 'dash'), 1000, 'có Phi nước đại');
    await wait(250);
    F.room.send('skill', { i: 2 });
    await until(() => F.events.some((e) => e.k === 'spin'), 1000, 'có Vó ngựa sắt');
    await wait(250);
    F.room.send('skill', { i: 3 });
    await until(() => F.events.some((e) => e.k === 'dash' && e.ult === true), 1000, 'có Vạn Mã Bôn Đằng');
    ok('Ngựa đồng: Húc đồng, Phi nước đại, Vó ngựa sắt, Vạn Mã Bôn Đằng');

    await E.room.leave();
    await F.room.leave();
    await wait(300);
  }

  // 16b. Pháp sư: cầu lửa xuyên, dịch chuyển, vòng băng, thiên thạch
  {
    const M = connect(BASE);
    M.attach(await M.client.create('duel', { name: 'Pháp sư' }));
    await until(() => M.lobby && M.lobby.code, 4000, 'M nhận mã phòng');
    const infoM = await fetch(`${BASE}/api/rooms/${M.lobby.code}`).then((r) => r.json());
    const N = connect(BASE);
    N.attach(await N.client.joinById(infoM.roomId, { name: 'Mục tiêu' }));
    await until(() => N.lobby && N.lobby.players.length === 2, 4000, 'N vào phòng');
    // Mực đặc biệt: M chọn Lửa, N gửi mã lạ (máy chủ phải đưa về Thường)
    // Phù phép: M gửi mã lạ (về null), N gửi Bền bỉ +10% máu (120 → 132)
    M.room.send('weapon', {
      data: makeWeapon(6, 68, [180, 120, 240]),
      kind: 'mage',
      effect: 'fire',
      enchant: { stat: 'luck', value: 99 },
    });
    N.room.send('weapon', {
      data: makeWeapon(10, 70, [180, 180, 190]),
      kind: 'sword',
      effect: 'bogus',
      enchant: { stat: 'hp', value: 10 },
    });
    await until(() => M.lobby.players.every((p) => p.weapon), 4000, 'cả hai có vũ khí');
    const wM = M.lobby.players.find((p) => p.id === M.room.sessionId).weapon;
    const wN = M.lobby.players.find((p) => p.id === N.room.sessionId).weapon;
    if (wM.kind !== 'mage' || wM.stats.hp !== Math.round(120 * 0.9)) {
      fail(`pháp sư phải giữ đúng loại và máu 108, nhận ${wM.kind}/${wM.stats.hp}`);
    }
    if (wM.effect !== 'fire') fail(`mực đặc biệt của M phải là fire, nhận ${wM.effect}`);
    if (wN.effect !== 'none') fail(`mực lạ phải về none, nhận ${wN.effect}`);
    if (wM.enchant !== null) fail(`phù phép lạ phải về null, nhận ${JSON.stringify(wM.enchant)}`);
    if (!wN.enchant || wN.enchant.stat !== 'hp' || wN.enchant.value !== 10) {
      fail(`phù phép của N phải là hp +10, nhận ${JSON.stringify(wN.enchant)}`);
    }
    if (wN.stats.hp !== 132) fail(`phù phép +10% máu phải cho 132 máu, nhận ${wN.stats.hp}`);
    ok('mực đặc biệt: giữ đúng Lửa, mã lạ về Thường');
    ok('phù phép: mã lạ về null, Bền bỉ +10% nâng máu kiếm 120 → 132');
    M.room.send('ready', { value: true });
    N.room.send('ready', { value: true });
    await until(() => M.lobby.players.every((p) => p.ready), 3000, 'cả hai sẵn sàng');
    M.room.send('start', {});
    await until(() => M.start && N.start, 3000, 'trận pháp sư bắt đầu');
    await until(() => M.snaps.length >= 3, 2000, 'có gói trạng thái');
    const startM = M.start.players.find((p) => p.id === M.room.sessionId);
    const startN = N.start.players.find((p) => p.id === N.room.sessionId);
    if (startM.weapon.effect !== 'fire') fail(`trận phải giữ mực đặc biệt, nhận ${startM.weapon.effect}`);
    if (startN.maxHp !== 132) fail(`trận phải dùng máu đã phù phép 132, nhận ${startN.maxHp}`);
    const seatM = startM.seat;
    const seatN = startN.seat;

    const twM = Date.now();
    while (Date.now() - twM < 1500) {
      M.room.send('input', { x: 1, y: 0 });
      N.room.send('input', { x: -1, y: 0 });
      await wait(50);
    }
    M.room.send('input', { x: 0, y: 0 });
    N.room.send('input', { x: 0, y: 0 });
    await wait(220);
    const nHp0 = seatOf(lastSnap(M), seatN)[3];
    M.room.send('skill', { i: 0 }); // Cầu lửa
    await until(() => M.events.some((e) => e.k === 'shot' && e.pierce === true), 1200, 'có Cầu lửa xuyên');
    await until(() => M.events.some((e) => e.k === 'hit' && e.target === seatN), 2500, 'Cầu lửa trúng N');
    await until(() => seatOf(lastSnap(M), seatN)[3] < nHp0, 1500, 'máu N giảm');
    const nHp1 = seatOf(lastSnap(M), seatN)[3];
    ok(`pháp sư Cầu lửa xuyên trúng: N ${nHp0} → ${nHp1} máu`);

    // Cầu lửa đẩy N ra xa: lại gần cho N vào tầm Vòng băng
    const speedM = M.start.players.find((p) => p.id === M.room.sessionId).stats.speed;
    for (let step = 0; step < 12; step++) {
      const s = lastSnap(M);
      const a = seatOf(s, seatM);
      const b = seatOf(s, seatN);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dist = Math.hypot(dx, dy);
      if (dist <= 36) break;
      const ms = Math.min(650, Math.max(50, ((dist - 28) / speedM) * 1000));
      const tw = Date.now();
      while (Date.now() - tw < ms) {
        M.room.send('input', { x: Math.sign(dx), y: Math.sign(dy) });
        await wait(40);
      }
      M.room.send('input', { x: 0, y: 0 });
      await wait(90);
    }

    M.room.send('skill', { i: 2 }); // Vòng băng
    await until(() => M.events.some((e) => e.k === 'spin'), 1200, 'có Vòng băng');
    await wait(350);
    const nHp2 = seatOf(lastSnap(M), seatN)[3];
    if (!(nHp2 < nHp1)) fail(`Vòng băng phải trúng N (${nHp1} -> ${nHp2})`);
    ok(`pháp sư Vòng băng trúng: N ${nHp1} → ${nHp2} máu`);

    M.room.send('skill', { i: 3 }); // Thiên thạch
    await until(() => M.events.some((e) => e.k === 'rain'), 1200, 'có Thiên thạch');
    await wait(700);
    const nHp3 = seatOf(lastSnap(M), seatN)[3];
    if (!(nHp3 < nHp2)) fail(`Thiên thạch phải trúng N (${nHp2} -> ${nHp3})`);
    ok(`pháp sư Thiên thạch trúng: N ${nHp2} → ${nHp3} máu`);

    M.room.send('skill', { i: 1 }); // Dịch chuyển
    await until(() => M.events.some((e) => e.k === 'dash'), 1200, 'có Dịch chuyển');
    ok('pháp sư Dịch chuyển: có sự kiện dash');

    await M.room.leave();
    await N.room.leave();
    await wait(300);
  }

  // 17. Cấp độ nhân vật + đạo cụ (Né, Núp, Thuốc)
  {
    const G = connect(BASE);
    G.attach(
      await G.client.create('duel', {
        name: 'Cấp 3',
        level: 3,
        // Cố tình gửi vượt giới hạn mang theo: máy chủ phải kẹp lại (Né 1, Núp 1, Thuốc 2).
        items: { dodge: 9, hide: 9, potion: 9 },
      }),
    );
    await until(() => G.lobby && G.lobby.code, 4000, 'G nhận mã phòng');
    const info4 = await fetch(`${BASE}/api/rooms/${G.lobby.code}`).then((r) => r.json());
    const H = connect(BASE);
    H.attach(
      await H.client.joinById(info4.roomId, {
        name: 'Cấp 1',
        level: 1,
        items: { dodge: 1, hide: 0, potion: 0 },
      }),
    );
    await until(() => H.lobby && H.lobby.players.length === 2, 4000, 'H vào phòng');
    await until(() => G.lobby.players.length === 2, 3000, 'G thấy đủ 2 người');
    const gMe = G.lobby.players.find((p) => p.id === G.room.sessionId);
    const hMe = G.lobby.players.find((p) => p.id === H.room.sessionId);
    if (gMe.level !== 3 || hMe.level !== 1) fail(`cấp nhân vật sai: G=${gMe.level}, H=${hMe.level}`);
    G.room.send('weapon', { data: makeWeapon(10, 70, [170, 180, 210]), kind: 'sword' });
    H.room.send('weapon', { data: makeWeapon(10, 70, [200, 150, 70]), kind: 'sword' });
    await until(() => G.lobby.players.every((p) => p.weapon), 4000, 'cả hai có vũ khí');
    G.room.send('ready', { value: true });
    H.room.send('ready', { value: true });
    await until(() => G.lobby.players.every((p) => p.ready), 3000, 'cả hai sẵn sàng');
    G.room.send('start', {});
    await until(() => G.start && H.start, 3000, 'trận cấp độ bắt đầu');
    await until(() => G.snaps.length >= 3, 2000, 'có gói trạng thái');
    const startG = G.start.players.find((p) => p.id === G.room.sessionId);
    const startH = H.start.players.find((p) => p.id === H.room.sessionId);
    const seatG = startG.seat;
    if (startG.maxHp !== Math.round(120 * 1.04)) fail(`máu tối đa Lv.3 phải là 125, nhận ${startG.maxHp}`);
    if (startH.maxHp !== 120) fail(`máu tối đa Lv.1 phải là 120, nhận ${startH.maxHp}`);
    if (startG.items.dodge !== 1 || startG.items.hide !== 1 || startG.items.potion !== 2) {
      fail(`giới hạn đạo cụ mỗi trận sai: ${JSON.stringify(startG.items)}`);
    }
    if (startH.items.dodge !== 1) fail('H phải mang đúng 1 Né');
    await wait(120);
    const initG = seatOf(lastSnap(G), seatG);
    if (initG[12] !== 1 || initG[13] !== 1 || initG[14] !== 2) {
      fail(`gói trạng thái phải có đúng đạo cụ đã kẹp (${initG[12]}/${initG[13]}/${initG[14]})`);
    }
    ok(`cấp nhân vật: Lv.3 máu ${startG.maxHp}, Lv.1 máu ${startH.maxHp}`);
    ok('giới hạn đạo cụ mỗi trận: Né 1, Núp 1, Thuốc 2 (kể cả khi túi có 9)');

    // Hết Núp thì bấm không có tác dụng
    H.room.send('item', { id: 'hide' });
    await wait(220);
    if (H.events.some((e) => e.k === 'item' && e.item === 'hide')) fail('hết Núp thì không được dùng');
    if (H.events.some((e) => e.k === 'item')) fail('H không có đạo cụ nào thì không được dùng đạo cụ');

    // Thuốc: có sự kiện, trừ túi
    G.room.send('item', { id: 'potion' });
    await until(() => G.events.some((e) => e.k === 'item' && e.item === 'potion'), 1000, 'có sự kiện Thuốc');
    await wait(160);
    if (seatOf(lastSnap(G), seatG)[14] !== 1) fail('Thuốc phải bị trừ 1 sau khi dùng (2 → 1)');

    // Núp: ẩn mình, ra chiêu thì hiện hình
    G.room.send('item', { id: 'hide' });
    await until(() => seatOf(lastSnap(G), seatG)[10] === 1, 1000, 'Núp làm nhân vật ẩn mình');
    G.room.send('skill', { i: 0 });
    await until(() => seatOf(lastSnap(G), seatG)[10] === 0, 1000, 'ra chiêu thì hiện hình');

    // Né: sự kiện, bất tử tạm thời, trừ túi (mang tối đa 1)
    G.room.send('item', { id: 'dodge' });
    await until(() => G.events.some((e) => e.k === 'item' && e.item === 'dodge'), 1000, 'có sự kiện Né');
    await until(() => seatOf(lastSnap(G), seatG)[11] === 1, 1000, 'Né cho bất tử tạm thời');
    await until(() => seatOf(lastSnap(G), seatG)[12] === 0, 1000, 'Né bị trừ 1 sau khi dùng');
    // Hết hạn mức Né: chờ hồi chiêu rồi dùng lại cũng không có tác dụng
    await wait(6300);
    const dodgeCount = G.events.filter((e) => e.k === 'item' && e.item === 'dodge').length;
    G.room.send('item', { id: 'dodge' });
    await wait(300);
    if (G.events.filter((e) => e.k === 'item' && e.item === 'dodge').length !== dodgeCount) {
      fail('hết Né mang theo thì không được dùng thêm');
    }
    ok('đạo cụ: Né (bất tử, tối đa 1/trận), Núp (ẩn mình, ra chiêu hiện hình), Thuốc (trừ túi), hết hạn mức thì không dùng');

    await G.room.leave();
    await H.room.leave();
    await wait(300);
  }

  console.log('\nTẤT CẢ ĐỀU QUA');
  process.exit(0);
}

main().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
