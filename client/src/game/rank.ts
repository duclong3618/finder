// Bảng xếp hạng chế độ Đánh quái, lưu trên máy (top 10).
export interface Run { name: string; cls: string; weapon: string; wave: number; kills: number; date: string }
const KEY = 'sd4n_rank_v1';

export function loadRank(): Run[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? (v as Run[]).filter((r) => r && Number.isFinite(r.wave)).slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function addRun(run: Omit<Run, 'name' | 'date'>): void {
  let name = '';
  try { name = localStorage.getItem('sd4n_name_v1') ?? ''; } catch { /* bỏ qua */ }
  const list = [...loadRank(), { ...run, name: name || 'Bạn', date: new Date().toLocaleDateString('vi-VN') }]
    .sort((a, b) => b.wave - a.wave || b.kills - a.kills)
    .slice(0, 10);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* bỏ qua */ }
}

function showRank(): void {
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;inset:0;z-index:999;background:#100c1f;color:#f4eeff;overflow:auto;padding:max(16px, env(safe-area-inset-top)) 12px max(16px, env(safe-area-inset-bottom));text-align:center';
  const title = document.createElement('h2');
  title.textContent = '🏆 Bảng xếp hạng';
  title.style.cssText = 'color:#f5c95f;margin:0 0 12px';
  const table = document.createElement('table');
  table.style.cssText = 'margin:0 auto 16px;border-spacing:10px 6px;font-size:13px;max-width:100%;display:block;overflow-x:auto';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'max-width:100%;overflow-x:auto';
  wrap.appendChild(table);
  const row = (cells: (string | number)[]) => {
    const tr = table.insertRow();
    cells.forEach((c) => (tr.insertCell().textContent = String(c)));
  };
  const list = loadRank();
  if (list.length) {
    row(['#', 'Tên', 'Nghề', 'Vũ khí', 'Đợt', 'Hạ', 'Ngày']);
    list.forEach((r, i) => row([i + 1, r.name, r.cls, r.weapon, r.wave, r.kills, r.date]));
  } else row(['Chưa có trận nào. Vào "Đánh quái" để ghi điểm!']);
  const close = document.createElement('button');
  close.className = 'btn';
  close.textContent = 'Đóng';
  close.onclick = () => box.remove();
  box.append(title, wrap, close);
  document.body.appendChild(box);
}

const btn = document.createElement('button');
btn.className = 'btn big';
btn.textContent = '🏆 Xếp hạng';
btn.onclick = showRank;
document.querySelector('.lobby-actions')?.appendChild(btn);
