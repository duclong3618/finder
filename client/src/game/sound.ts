// Âm thanh tổng hợp bằng WebAudio (không cần tệp âm thanh ngoài), có nhạc nền và nút chỉnh âm lượng.
export type Sfx =
  | 'slash' | 'thrust' | 'spin' | 'slam' | 'shot' | 'fireball' | 'frost' | 'meteor' | 'rain' | 'hit'
  | 'ultHit' | 'dodge' | 'hide' | 'potion' | 'ult' | 'win' | 'lose'
  | 'count' | 'whoosh' | 'boom' | 'levelup' | 'forge' | 'forgeCommon' | 'forgeRare' | 'forgeEpic'
  | 'step' | 'dash' | 'heavy';

const KEY = 'sd4n_mute_v1';
const VOL_KEY = 'sd4n_vol_v1';
const DEFAULT_VOL = 0.7;

let ctx: AudioContext | null = null;
/** Nút âm thanh chung: nối giọng hiệu ứng và nhạc nền, chỉnh theo âm lượng người chơi. */
let master: GainNode | null = null;
/** Bus tiếng động trong trận. */
let out: GainNode | null = null;
/** Bus nhạc nền. */
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = false;
/** Âm lượng chung 0..1 (lưu trên máy). */
let vol = DEFAULT_VOL;
/** Từng nhịp đếm số để tiếng cao dần lên. */
let countStep = 0;
let countAt = 0;
const last: Partial<Record<Sfx, number>> = {};

/* ---------- Nhạc nền ---------- */

/** Ba bản nhạc: sảnh, sân đấu và đánh quái. */
export type MusicTrack = 'lobby' | 'arena' | 'adventure';

interface Track {
  /** Mỗi nhịp dài bao nhiêu giây. */
  step: number;
  lead: OscillatorType;
  bassKind: OscillatorType;
  /** Giai điệu (nốt MIDI, null = nghỉ). */
  melody: readonly (number | null)[];
  /** Nốt trầm, lặp lại. */
  bass: readonly (number | null)[];
  leadLevel: number;
  bassLevel: number;
}

const TRACKS: Record<MusicTrack, Track> = {
  // Sảnh: nhẹ nhàng, chậm, âm giai La thứ.
  lobby: {
    step: 0.24,
    lead: 'triangle',
    bassKind: 'sine',
    leadLevel: 0.5,
    bassLevel: 0.62,
    melody: [
      69, null, 72, 74, 76, null, 74, 72,
      69, null, 67, 69, 72, null, 69, null,
      76, null, 79, 76, 74, null, 72, 74,
      76, null, 72, 69, 67, null, 69, null,
    ],
    bass: [
      45, null, 45, null, 43, null, 43, null,
      41, null, 41, null, 43, null, 43, null,
    ],
  },
  // Sân đấu: nhanh, dồn dập, âm giai Rê thứ.
  arena: {
    step: 0.19,
    lead: 'square',
    bassKind: 'sawtooth',
    leadLevel: 0.3,
    bassLevel: 0.42,
    melody: [
      62, 65, 69, 62, 67, 65, 69, 65,
      62, 65, 69, 72, 70, 69, 67, 65,
      65, 69, 72, 65, 70, 69, 72, 69,
      65, 69, 72, 74, 72, 70, 69, 67,
    ],
    bass: [
      38, 38, 50, 38, 36, 36, 48, 36,
      34, 34, 46, 34, 36, 36, 48, 36,
    ],
  },
  // Đánh quái: lạ mắt, dò dẫm, thang ngũ cung.
  adventure: {
    step: 0.28,
    lead: 'sine',
    bassKind: 'triangle',
    leadLevel: 0.46,
    bassLevel: 0.5,
    melody: [
      64, null, 67, null, 69, 67, null, 64,
      62, null, 64, null, 67, null, 62, null,
      71, null, 69, 67, null, 64, null, 67,
      69, null, 67, 64, 62, null, 64, null,
    ],
    bass: [
      40, null, null, 40, 38, null, 38, null,
      43, null, null, 43, 40, null, 38, null,
    ],
  },
};

let trackName: MusicTrack = 'lobby';
let musicIdx = 0;
let nextNoteAt = 0;
let musicTimer: ReturnType<typeof setInterval> | null = null;

try {
  muted = localStorage.getItem(KEY) === '1';
  const savedVol = Number(localStorage.getItem(VOL_KEY));
  if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) vol = savedVol;
} catch {
  /* bỏ qua */
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Một nốt nhạc nền: lên nhanh, tắt dần. */
function musicNote(type: OscillatorType, midi: number, at: number, dur: number, level: number): void {
  if (!ctx || !musicBus) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(midiToFreq(midi), at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.025);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(musicBus);
  o.start(at);
  o.stop(at + dur + 0.03);
}

/** Xếp lịch nốt nhạc nền trước một chút để tiếng liền mạch. */
function scheduleMusic(): void {
  if (!ctx || !musicBus) return;
  if (musicTimer === null) {
    nextNoteAt = ctx.currentTime + 0.1;
    musicTimer = setInterval(scheduleMusic, 80);
  }
  if (ctx.state !== 'running') return;
  const tr = TRACKS[trackName];
  while (nextNoteAt < ctx.currentTime + 0.25) {
    const mel = tr.melody[musicIdx % tr.melody.length];
    if (mel !== null) musicNote(tr.lead, mel, nextNoteAt, tr.step * 1.9, tr.leadLevel);
    const bass = tr.bass[musicIdx % tr.bass.length];
    if (bass !== null) musicNote(tr.bassKind, bass, nextNoteAt, tr.step * 3.4, tr.bassLevel);
    musicIdx++;
    nextNoteAt += tr.step;
  }
}

/** Đổi bản nhạc theo màn hình: sảnh, sân đấu hoặc đánh quái. */
export function setMusic(track: MusicTrack): void {
  if (trackName === track) return;
  trackName = track;
  musicIdx = 0;
  // Nốt cũ đã xếp lịch sẽ tự tắt; bắt đầu bản mới ngay sau đó một chút.
  if (ctx) nextNoteAt = ctx.currentTime + 0.06;
}

function applyGain(): void {
  if (!master || !ctx) return;
  const target = muted ? 0 : vol;
  master.gain.setTargetAtTime(target, ctx.currentTime, 0.02);
}

function unlock(): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : vol;
      master.connect(ctx.destination);
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(master);
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.2;
      musicBus.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') void ctx.resume();
    scheduleMusic();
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
  // Tiếng bước chân nhẹ khi đi lại.
  step: () => {
    noise(520, 220, 0.045, 0.22);
    tone('sine', 120, 70, 0.04, 0.14);
  },
  // Tiếng gió lướt khi lao người / lộn né.
  dash: () => {
    noise(700, 2600, 0.16, 0.5);
    noise(2000, 500, 0.14, 0.28, 0.07);
  },
  // Tiếng trúng đòn nặng (chiêu cuối, rìu, búa).
  heavy: () => {
    tone('sine', 150, 40, 0.24, 0.85);
    noise(900, 160, 0.2, 0.6);
    tone('square', 90, 60, 0.12, 0.25, 0.02);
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

/** Đặt âm lượng chung 0..1 (từ 0 đến 1); 0 là im lặng. */
export function setVolume(value: number): void {
  if (!Number.isFinite(value)) return;
  vol = Math.max(0, Math.min(1, value));
  applyGain();
  try {
    localStorage.setItem(VOL_KEY, String(vol));
  } catch {
    /* bỏ qua */
  }
}

export function getVolume(): number {
  return vol;
}

export function isMuted(): boolean {
  return muted;
}

/** Bật/tắt tiếng (tắt cả nhạc nền và tiếng động). */
export function setMuted(value: boolean): void {
  muted = value;
  applyGain();
  try {
    localStorage.setItem(KEY, muted ? '1' : '0');
  } catch {
    /* bỏ qua */
  }
}

if (typeof document !== 'undefined') {
  // Điện thoại chỉ cho phát tiếng sau khi người chơi chạm hoặc bấm phím.
  for (const ev of ['pointerdown', 'pointerup', 'keydown']) {
    window.addEventListener(ev, unlock, { capture: true });
  }

  // Nút loa + thanh trượt âm lượng ở cạnh dưới.
  const wrap = document.createElement('div');
  wrap.className = 'vol-control';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '5';
  slider.value = String(Math.round(vol * 100));
  slider.setAttribute('aria-label', 'Âm lượng');
  slider.title = 'Âm lượng';
  const paint = (): void => {
    const silent = muted || vol <= 0;
    btn.textContent = silent ? '🔇' : vol < 0.4 ? '🔉' : '🔊';
    btn.setAttribute('aria-label', silent ? 'Bật âm thanh' : 'Tắt âm thanh');
  };
  btn.onclick = () => {
    // Đang im vì kéo thanh trượt về 0 thì bấm loa để bật lại âm lượng vừa dùng.
    if (!muted && vol <= 0) {
      setMuted(false);
      setVolume(DEFAULT_VOL);
      slider.value = String(Math.round(vol * 100));
    } else {
      setMuted(!muted);
    }
    paint();
    btn.blur();
  };
  slider.addEventListener('input', () => {
    if (muted) setMuted(false);
    setVolume(Number(slider.value) / 100);
    paint();
  });
  wrap.append(btn, slider);
  paint();
  document.body.appendChild(wrap);
}
