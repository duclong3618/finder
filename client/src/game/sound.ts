// Âm thanh tổng hợp bằng WebAudio (không cần tệp âm thanh ngoài).
export type Sfx =
  | 'slash' | 'thrust' | 'spin' | 'slam' | 'shot' | 'fireball' | 'frost' | 'meteor' | 'rain' | 'hit'
  | 'ultHit' | 'dodge' | 'hide' | 'potion' | 'ult' | 'win' | 'lose'
  | 'count' | 'whoosh' | 'boom' | 'levelup' | 'forge' | 'forgeCommon' | 'forgeRare' | 'forgeEpic';

const KEY = 'sd4n_mute_v1';
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = false;
/** Từng nhịp đếm số để tiếng cao dần lên. */
let countStep = 0;
let countAt = 0;
const last: Partial<Record<Sfx, number>> = {};

try {
  muted = localStorage.getItem(KEY) === '1';
} catch {
  /* bỏ qua */
}

function unlock(): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain();
      out.gain.value = 0.35;
      out.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') void ctx.resume();
  } catch {
    /* trình duyệt không hỗ trợ thì chơi không tiếng */
  }
}

function envelope(vol: number, start: number, dur: number): GainNode {
  const g = ctx!.createGain();
  g.gain.setValueAtTime(vol, start);
  g.gain.exponentialRampToValueAtTime(0.001, start + dur);
  g.connect(out!);
  return g;
}

/** Nốt trượt từ tần số f0 đến f1. */
function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
  const t = ctx!.currentTime + delay;
  const o = ctx!.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(envelope(vol, t, dur));
  o.start(t);
  o.stop(t + dur);
}

/** Tiếng xé gió / nổ: nhiễu trắng qua bộ lọc trượt. */
function noise(f0: number, f1: number, dur: number, vol: number, delay = 0): void {
  const t = ctx!.currentTime + delay;
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx!.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  s.connect(f);
  f.connect(envelope(vol, t, dur));
  s.start(t);
  s.stop(t + dur);
}

const SOUNDS: Record<Sfx, () => void> = {
  slash: () => noise(3200, 700, 0.14, 0.8),
  thrust: () => noise(900, 3600, 0.1, 0.8),
  spin: () => {
    noise(500, 2600, 0.18, 0.7);
    noise(2600, 500, 0.18, 0.7, 0.16);
  },
  slam: () => {
    tone('sine', 150, 38, 0.35, 1);
    noise(500, 80, 0.3, 0.9);
  },
  shot: () => {
    tone('triangle', 520, 130, 0.09, 0.6);
    noise(4000, 1500, 0.08, 0.35);
  },
  fireball: () => {
    tone('sawtooth', 260, 110, 0.2, 0.42);
    noise(1400, 380, 0.18, 0.5);
  },
  frost: () => {
    [880, 1180, 1560].forEach((f, i) => tone('sine', f, f * 1.08, 0.16, 0.3, i * 0.04));
    noise(5200, 2400, 0.16, 0.28);
  },
  meteor: () => {
    tone('sawtooth', 700, 90, 0.42, 0.45);
    noise(2600, 320, 0.4, 0.55, 0.06);
    for (let i = 0; i < 4; i++) noise(4200, 900, 0.09, 0.35, 0.2 + i * 0.07);
  },
  rain: () => {
    for (let i = 0; i < 6; i++) noise(4500, 900, 0.09, 0.4, i * 0.07);
  },
  hit: () => {
    tone('square', 220, 70, 0.09, 0.4);
    noise(1200, 300, 0.07, 0.6);
  },
  ultHit: () => {
    tone('square', 260, 55, 0.18, 0.5);
    tone('sawtooth', 130, 40, 0.22, 0.3, 0.02);
    noise(2200, 220, 0.2, 0.8);
  },
  dodge: () => noise(600, 2400, 0.12, 0.6),
  hide: () => tone('sine', 700, 180, 0.35, 0.4),
  potion: () => [520, 660, 880].forEach((f, i) => tone('sine', f, f * 1.05, 0.14, 0.45, i * 0.08)),
  ult: () => {
    tone('sawtooth', 90, 420, 0.4, 0.35);
    tone('sine', 120, 35, 0.6, 0.9, 0.12);
    noise(2500, 100, 0.55, 0.7, 0.12);
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, 0.22, 0.25, i * 0.13)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.97, 0.28, 0.45, i * 0.17)),
  // Tiếng đếm số ngắn, cao dần theo từng nhịp khi số thưởng nhảy lên.
  count: () => {
    const now = ctx!.currentTime;
    if (now - countAt > 0.6) countStep = 0;
    countAt = now;
    const f = 560 * Math.pow(2, Math.min(5, countStep) / 12);
    countStep++;
    tone('triangle', f, f * 0.96, 0.045, 0.28);
    tone('sine', f * 2, f * 1.9, 0.03, 0.09);
  },
  // Tiếng gió lướt qua khi chuyển cảnh: nhẹ và êm, không gắt.
  whoosh: () => {
    noise(260, 1200, 0.28, 0.55);
    noise(1300, 300, 0.3, 0.42, 0.11);
  },
  // Tiếng trầm lớn lúc cao trào (hạ gục): mạnh gần bằng chiêu cuối, không chói.
  boom: () => {
    tone('sine', 105, 34, 0.55, 1);
    tone('triangle', 78, 44, 0.35, 0.38, 0.02);
    noise(360, 60, 0.4, 0.55);
    noise(1600, 260, 0.14, 0.2, 0.01);
  },
  levelup: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone('square', f, f * 1.01, 0.16, 0.24, i * 0.075)),
  // Gõ búa rèn: tiếng kim loại chạm rồi rít nhẹ.
  forge: () => {
    noise(2600, 900, 0.12, 0.55);
    tone('triangle', 620, 320, 0.12, 0.4, 0.02);
  },
  forgeCommon: () => tone('triangle', 440, 540, 0.1, 0.38),
  forgeRare: () => [659, 880, 1175].forEach((f, i) => tone('triangle', f, f * 1.02, 0.12, 0.34, i * 0.07)),
  forgeEpic: () => {
    tone('sine', 130, 42, 0.42, 0.8);
    [523, 659, 784, 1047, 1568].forEach((f, i) => tone('square', f, f, 0.2, 0.22, 0.14 + i * 0.075));
  },
};

/** Phát một hiệu ứng; bỏ qua nếu vừa phát cùng tiếng đó (tránh chồng âm). */
export function sfx(name: Sfx): void {
  if (muted || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (now - (last[name] ?? -1) < 0.06) return;
  last[name] = now;
  SOUNDS[name]();
}

if (typeof document !== 'undefined') {
  // Điện thoại chỉ cho phát tiếng sau khi người chơi chạm hoặc bấm phím.
  for (const ev of ['pointerdown', 'pointerup', 'keydown']) {
    window.addEventListener(ev, unlock, { capture: true });
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small';
  btn.style.cssText =
    'position:fixed;left:50%;transform:translateX(-50%);bottom:max(4px, env(safe-area-inset-bottom));z-index:1000;min-width:36px;min-height:32px;opacity:0.7';
  const paint = (): void => {
    btn.textContent = muted ? '🔇' : '🔊';
    btn.setAttribute('aria-label', muted ? 'Bật âm thanh' : 'Tắt âm thanh');
  };
  btn.onclick = () => {
    muted = !muted;
    try {
      localStorage.setItem(KEY, muted ? '1' : '0');
    } catch {
      /* bỏ qua */
    }
    paint();
    btn.blur();
  };
  paint();
  document.body.appendChild(btn);
}
