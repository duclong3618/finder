// Nhiệm vụ hằng ngày: theo dõi tiến độ trên máy, tự thưởng xu khi xong. Đổi ngày thì làm lại từ đầu.

export type QuestId = 'onlineWin' | 'offlineWin' | 'forge';

export interface QuestDef {
  id: QuestId;
  label: string;
  target: number;
  coins: number;
}

export const QUEST_DEFS: readonly QuestDef[] = [
  { id: 'onlineWin', label: 'Thắng 2 trận online', target: 2, coins: 40 },
  { id: 'offlineWin', label: 'Thắng 3 trận offline', target: 3, coins: 30 },
  { id: 'forge', label: 'Rèn phù phép 1 lần', target: 1, coins: 20 },
];

interface QuestState {
  date: string;
  progress: Record<QuestId, number>;
  claimed: Record<QuestId, boolean>;
}

const KEY = 'sd4n_quests_v1';

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function fresh(): QuestState {
  return {
    date: today(),
    progress: { onlineWin: 0, offlineWin: 0, forge: 0 },
    claimed: { onlineWin: false, offlineWin: false, forge: false },
  };
}

export function loadQuests(): QuestState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw) as Partial<QuestState>;
      if (o && o.date === today()) {
        const s = fresh();
        for (const def of QUEST_DEFS) {
          const p = Math.floor(Number(o.progress?.[def.id]));
          s.progress[def.id] = Number.isFinite(p) ? Math.max(0, Math.min(def.target, p)) : 0;
          s.claimed[def.id] = o.claimed?.[def.id] === true;
        }
        return s;
      }
    }
  } catch {
    /* bỏ qua */
  }
  const s = fresh();
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* bỏ qua */
  }
  return s;
}

function save(s: QuestState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* bỏ qua */
  }
}

/** Ghi thêm 1 lần làm nhiệm vụ. */
export function trackQuest(id: QuestId): void {
  const s = loadQuests();
  const def = QUEST_DEFS.find((d) => d.id === id);
  if (!def || s.claimed[id]) return;
  s.progress[id] = Math.min(def.target, (s.progress[id] ?? 0) + 1);
  save(s);
}

/** Nhận thưởng cho mọi nhiệm vụ đã xong mà chưa nhận. */
export function takeClaimable(): { coins: number; ids: QuestId[] } {
  const s = loadQuests();
  let coins = 0;
  const ids: QuestId[] = [];
  for (const def of QUEST_DEFS) {
    if (!s.claimed[def.id] && (s.progress[def.id] ?? 0) >= def.target) {
      s.claimed[def.id] = true;
      coins += def.coins;
      ids.push(def.id);
    }
  }
  if (ids.length) save(s);
  return { coins, ids };
}

/** Vẽ bảng nhiệm vụ vào phần tử cho trước. */
export function renderQuests(el: HTMLElement): void {
  const s = loadQuests();
  el.innerHTML = '';
  const title = document.createElement('h3');
  title.textContent = '📅 Nhiệm vụ hằng ngày';
  el.appendChild(title);
  for (const def of QUEST_DEFS) {
    const done = (s.progress[def.id] ?? 0) >= def.target;
    const row = document.createElement('div');
    row.className = 'hint';
    row.textContent =
      `${s.claimed[def.id] ? '✅' : done ? '🎁' : '▫'} ${def.label} · ` +
      `${s.progress[def.id] ?? 0}/${def.target} · thưởng ${def.coins} xu` +
      (done ? (s.claimed[def.id] ? ' (đã nhận)' : ' (xong!)') : '');
    el.appendChild(row);
  }
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = 'Nhiệm vụ làm mới mỗi ngày. Xong nhiệm vụ thì xu tự cộng.';
  el.appendChild(note);
}
