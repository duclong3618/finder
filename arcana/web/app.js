/* Túc Mệnh — Web Client (Soft Neo Glass + Online PvP + QR + Rank Elo + WebRTC Mic) */
const TOKEN_KEY = "arcana_token";
const S = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  user: null,
  tab: "lobby",
  authMode: "login",
  challenge: null,
  authError: "",
  catalog: [],
  catalogMap: {},
  decks: [],
  editingDeckId: null,
  editingDeckName: "",
  editingCards: [],
  filterKind: "all",
  filterQuery: "",
  leaderboard: [],
  openRooms: [],
  room: null,
  roomQr: null,
  pendingRoom: (new URLSearchParams(location.search).get("room") || "").trim().toUpperCase(),
  matches: [],
  selectedHand: null,
  selectedAttacker: null,
  sse: null,
  pollTimer: null,
  tickTimer: null,
  muted: localStorage.getItem("arcana_muted") === "1",
  lastLogLen: 0,
  lastLp: null,
  shakeNext: false,
  // Mic / WebRTC voice chat state
  micActive: false,
  micMuted: false,
  remoteMuted: false,
  micPeerStatus: "Chưa bật mic",
  rtcPc: null,
  rtcStream: null,
  rtcAfterSeq: 0,
  rtcBusy: false,
  fortune: null,
  lastEmoteKey: "",
};

let audioCtx = null;
function playSfx(kind = "click") {
  if (S.muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;
    const map = {
      summon: [330, 520, "triangle", 0.16],
      attack: [190, 90, "sawtooth", 0.18],
      spell: [520, 880, "sine", 0.16],
      trap: [260, 620, "square", 0.16],
      win: [523, 1046, "triangle", 0.25],
      lose: [280, 120, "sawtooth", 0.25],
      click: [440, 480, "sine", 0.06],
    };
    const [f1, f2, type, dur] = map[kind] || map.click;
    osc.type = type;
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f2, now + dur);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.start(now); osc.stop(now + dur);
  } catch { /* ignore autoplay restriction */ }
}

const app = document.getElementById("app");
const toastRoot = document.getElementById("toast-root");
const modalRoot = document.getElementById("modal-root");

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toast(msg, isErr = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (S.token) headers.Authorization = "Bearer " + S.token;
  if (opts.body && typeof opts.body === "object") {
    headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch("/api" + path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `Lỗi HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function stopMic(sendLeave = true) {
  const code = S.room?.code;
  if (sendLeave && code && S.micActive && S.room?.mode !== "bot") {
    api(`/rooms/${encodeURIComponent(code)}/rtc`, { method: "POST", body: { kind: "leave", data: {} } }).catch(() => {});
  }
  if (S.rtcPc) {
    try { S.rtcPc.close(); } catch {}
    S.rtcPc = null;
  }
  if (S.rtcStream) {
    S.rtcStream.getTracks().forEach((t) => t.stop());
    S.rtcStream = null;
  }
  const aud = document.getElementById("remote-audio");
  if (aud) aud.srcObject = null;
  S.micActive = false;
  S.micMuted = false;
  S.micPeerStatus = "Chưa bật mic";
}

function stopRealtime() {
  if (S.sse) { S.sse.close(); S.sse = null; }
  if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
  if (S.tickTimer) { clearInterval(S.tickTimer); S.tickTimer = null; }
  if (S.visHandler) { document.removeEventListener("visibilitychange", S.visHandler); S.visHandler = null; }
  stopMic(false);
}

async function ensureRtcPc(code) {
  if (S.rtcPc) return S.rtcPc;
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }],
  });
  S.rtcPc = pc;
  if (S.rtcStream) {
    S.rtcStream.getTracks().forEach((t) => pc.addTrack(t, S.rtcStream));
  }
  pc.onicecandidate = (e) => {
    if (e.candidate && code) {
      api(`/rooms/${encodeURIComponent(code)}/rtc`, {
        method: "POST",
        body: { kind: "ice", data: { candidate: e.candidate } },
      }).catch(() => {});
    }
  };
  pc.ontrack = (e) => {
    const aud = document.getElementById("remote-audio");
    if (aud && e.streams[0]) {
      aud.srcObject = e.streams[0];
      aud.play().catch(() => {});
      S.micPeerStatus = "Đã kết nối thoại 2 chiều";
      if (S.tab === "duel") render();
    }
  };
  pc.onconnectionstatechange = () => {
    if (!S.rtcPc) return;
    if (pc.connectionState === "connected") S.micPeerStatus = "Đang đàm thoại";
    else if (pc.connectionState === "failed" || pc.connectionState === "disconnected") S.micPeerStatus = "Đang kết nối lại...";
    if (S.tab === "duel") render();
  };
  return pc;
}

async function toggleMic() {
  if (!S.room || S.room.mode === "bot" || S.room.is_spectator) {
    return toast("Mic chỉ dùng trong phòng đấu Online PvP.", true);
  }
  const code = S.room.code;
  if (S.micActive) {
    stopMic(true);
    toast("Đã tắt mic.");
    render();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return toast("Thiết bị/trình duyệt chưa hỗ trợ mic (cần HTTPS hoặc cấp quyền Micro).", true);
  }
  try {
    S.rtcStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    S.micActive = true;
    S.micMuted = false;
    S.micPeerStatus = "Đang chờ đối thủ bật mic...";
    const pc = await ensureRtcPc(code);
    await api(`/rooms/${encodeURIComponent(code)}/rtc`, { method: "POST", body: { kind: "join", data: {} } });
    // Chủ động tạo offer nếu mình là viewer_idx === 0
    if (S.room.viewer_idx === 0) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await api(`/rooms/${encodeURIComponent(code)}/rtc`, {
        method: "POST",
        body: { kind: "offer", data: { sdp: pc.localDescription } },
      });
    }
    toast("Đã bật mic phòng đấu!");
    render();
  } catch (e) {
    stopMic(false);
    toast("Không mở được mic. Hãy cấp quyền Micro cho app.", true);
    render();
  }
}

function toggleMicMute() {
  if (!S.rtcStream) return;
  S.micMuted = !S.micMuted;
  S.rtcStream.getAudioTracks().forEach((t) => { t.enabled = !S.micMuted; });
  render();
}

async function pollRtcSignals(code) {
  if (!S.micActive || !S.room || S.room.code !== code || S.room.mode === "bot" || S.rtcBusy) return;
  S.rtcBusy = true;
  try {
    const res = await api(`/rooms/${encodeURIComponent(code)}/rtc?after=${S.rtcAfterSeq}`);
    S.rtcAfterSeq = Math.max(S.rtcAfterSeq, res.last_seq || 0);
    for (const sig of res.signals || []) {
      const pc = await ensureRtcPc(code);
      if (sig.kind === "join" && S.room.viewer_idx === 0) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await api(`/rooms/${encodeURIComponent(code)}/rtc`, {
          method: "POST",
          body: { kind: "offer", data: { sdp: pc.localDescription } },
        });
      } else if (sig.kind === "offer" && sig.data?.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(sig.data.sdp));
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await api(`/rooms/${encodeURIComponent(code)}/rtc`, {
          method: "POST",
          body: { kind: "answer", data: { sdp: pc.localDescription } },
        });
      } else if (sig.kind === "answer" && sig.data?.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(sig.data.sdp));
      } else if (sig.kind === "ice" && sig.data?.candidate) {
        try { await pc.addIceCandidate(new RTCIceCandidate(sig.data.candidate)); } catch {}
      } else if (sig.kind === "leave") {
        S.micPeerStatus = "Đối thủ đã tắt mic";
        if (S.tab === "duel") render();
      }
    }
  } catch { /* ignore transient */ }
  finally { S.rtcBusy = false; }
}

function startCountdownTick() {
  if (S.tickTimer) clearInterval(S.tickTimer);
  S.tickTimer = setInterval(() => {
    if (!S.room || S.tab !== "duel" || S.room.status !== "playing" || !S.room.state) return;
    if (S.room.state.turn_seconds_left > 0) {
      S.room.state.turn_seconds_left--;
      const el = document.getElementById("turn-timer");
      if (el) {
        el.textContent = `⏱ ${S.room.state.turn_seconds_left}s`;
        el.classList.toggle("urgent", S.room.state.turn_seconds_left <= 15);
      }
    } else {
      refreshRoom(S.room.code);
    }
  }, 1000);
}

async function startRoomRealtime(code) {
  stopRealtime();
  if (!S.token || !code) return;
  // Luôn có vòng poll dự phòng, SSE chỉ là đường báo nhanh. Nhờ vậy kể cả khi SSE rớt
  // (ticket dùng 1 lần, reconnect bị 401) hoặc phòng được cập nhật từ tiến trình/instance khác
  // cùng DB, trạng thái mới (đối thủ vào phòng, lượt đi, rematch...) vẫn về trong ~2 giây.
  const pull = () => {
    if (!S.room || S.room.code !== code) return;
    if (document.hidden) return;
    refreshRoom(code);
  };
  S.pollTimer = setInterval(pull, 2000);
  S.visHandler = () => { if (!document.hidden) pull(); };
  document.addEventListener("visibilitychange", S.visHandler);
  try {
    const { ticket } = await api("/events/ticket", { method: "POST" });
    const es = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}&room=${encodeURIComponent(code)}`);
    S.sse = es;
    es.addEventListener("sync", () => { if (S.room && S.room.code === code) refreshRoom(code); });
    es.onerror = () => {
      // Ticket SSE chỉ dùng 1 lần nên EventSource không tự nối lại được; đóng lại và để poll lo.
      if (S.sse) { S.sse.close(); S.sse = null; }
    };
  } catch { /* pollTimer đã chạy sẵn */ }
}

function showFlyingSticker(text) {
  const fly = document.createElement("div");
  fly.className = "fly-sticker";
  fly.textContent = text;
  document.body.appendChild(fly);
  setTimeout(() => fly.remove(), 1500);
}

async function refreshRoom(code) {
  try {
    const next = await api(`/rooms/${encodeURIComponent(code)}`);
    // Phát hiện emote mới từ đối thủ qua SSE để bay sticker!
    const logs = next?.state?.log || [];
    const lastEmote = [...logs].reverse().find((l) => l.kind === "emote");
    if (lastEmote) {
      const key = `${lastEmote.t}:${lastEmote.text}`;
      if (S.lastEmoteKey && S.lastEmoteKey !== key) {
        showFlyingSticker(lastEmote.text.split(": ").slice(1).join(": ") || lastEmote.text);
      }
      S.lastEmoteKey = key;
    }
    S.room = next;
    if (S.micActive) pollRtcSignals(code);
    if (S.tab === "duel") render();
  } catch { /* ignore transient */ }
}

async function loadFortune() {
  try {
    const res = await api("/fortune");
    S.fortune = res.fortune || null;
  } catch { S.fortune = null; }
}

async function loadChallenge(username = "") {
  try {
    S.challenge = await api(`/auth/challenge?username=${encodeURIComponent(username)}`);
    render();
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadOpenRooms() {
  try {
    const data = await api("/rooms/open");
    S.openRooms = data.rooms || [];
  } catch { S.openRooms = []; }
}

async function loadRoomQr(code) {
  try {
    S.roomQr = await api(`/rooms/${encodeURIComponent(code)}/qr`);
    if (S.tab === "duel" && S.room?.status === "waiting") render();
  } catch { S.roomQr = null; }
}

function extractRoomCode(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/[?&]room=([A-Za-z0-9]{4,8})/);
  if (m) return m[1].toUpperCase();
  const m2 = s.match(/^[A-Za-z0-9]{4,8}$/);
  return m2 ? m2[0].toUpperCase() : "";
}

async function joinByCode(code) {
  const clean = extractRoomCode(code);
  if (!clean) return toast("Mã phòng không hợp lệ.", true);
  try {
    S.room = await api("/rooms/join", { method: "POST", body: { code: clean } });
    S.pendingRoom = "";
    S.selectedHand = null; S.selectedAttacker = null;
    S.tab = "duel";
    startRoomRealtime(S.room.code);
    render();
  } catch (e) { toast(e.message, true); }
}

function openQrScanner() {
  let stream = null;
  let stopped = false;
  modalRoot.innerHTML = `
    <div class="modal-bg" id="qr-bg">
      <div class="modal">
        <div style="font-weight:800;font-size:16px;color:var(--gold);margin-bottom:8px">Quét QR Mã Phòng Đấu</div>
        <video class="scan-video" id="qr-video" autoplay playsinline muted></video>
        <div class="muted mb-1" id="qr-status">Đang mở camera...</div>
        <div class="row" style="justify-content:flex-end">
          <button class="btn btn-ghost btn-sm" id="qr-close">Đóng</button>
        </div>
      </div>
    </div>`;
  const cleanup = () => {
    stopped = true;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    modalRoot.innerHTML = "";
  };
  document.getElementById("qr-close").onclick = cleanup;
  document.getElementById("qr-bg").onclick = (e) => { if (e.target.id === "qr-bg") cleanup(); };

  (async () => {
    const status = document.getElementById("qr-status");
    if (!("BarcodeDetector" in window)) {
      if (status) status.textContent = "Trình duyệt chưa hỗ trợ quét QR trực tiếp — hãy dùng camera điện thoại quét link QR hoặc nhập mã 6 ký tự.";
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const video = document.getElementById("qr-video");
      if (!video || stopped) return cleanup();
      video.srcObject = stream;
      if (status) status.textContent = "Hướng camera vào mã QR phòng đấu...";
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      const loop = async () => {
        if (stopped) return;
        try {
          const hits = await detector.detect(video);
          if (hits.length) {
            const code = extractRoomCode(hits[0].rawValue);
            if (code) {
              cleanup();
              toast(`Đã quét mã phòng: ${code}`);
              await joinByCode(code);
              return;
            }
          }
        } catch { /* ignore frame error */ }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch {
      if (status) status.textContent = "Không mở được camera (cần cấp quyền hoặc dùng HTTPS / localhost).";
    }
  })();
}

async function bootstrap() {
  try {
    const cat = await api("/cards");
    S.catalog = cat.cards || [];
    S.catalogMap = Object.fromEntries(S.catalog.map((c) => [c.id, c]));
  } catch { /* ignore */ }
  if (S.token) {
    try {
      S.user = await api("/me");
      await Promise.all([loadDecks(), loadOpenRooms(), loadFortune()]);
      if (S.pendingRoom) {
        const code = S.pendingRoom;
        S.pendingRoom = "";
        await joinByCode(code);
        return;
      }
      render();
      return;
    } catch {
      S.token = "";
      localStorage.removeItem(TOKEN_KEY);
    }
  }
  await loadChallenge("");
}

async function loadDecks() {
  const data = await api("/decks");
  S.decks = data.decks || [];
  if (!S.editingDeckId && S.decks.length) {
    const active = S.decks.find((d) => d.id === S.user?.active_deck_id) || S.decks[0];
    S.editingDeckId = active.id;
    S.editingDeckName = active.name;
    S.editingCards = [...active.cards];
  }
}

async function loadLeaderboard() {
  const [lb, mt] = await Promise.all([api("/leaderboard"), api("/matches")]);
  S.leaderboard = lb.players || [];
  S.matches = mt.matches || [];
}

function showCardModal(card, actionsHtml = "") {
  if (!card) return;
  modalRoot.innerHTML = `
    <div class="modal-bg" id="m-bg">
      <div class="modal">
        <img class="preview-img" src="${esc(card.image)}" alt="${esc(card.name)}" />
        <div style="text-align:center">
          <div style="font-weight:800;font-size:17px">${esc(card.name)}</div>
          <div class="row mt-1" style="justify-content:center">
            <span class="badge ${card.kind === "monster" ? "gold" : card.kind === "spell" ? "cyan" : "purple"}">${card.kind.toUpperCase()}</span>
            ${card.level ? `<span class="badge">★ ${card.level}</span>` : ""}
            ${card.kind === "monster" ? `<span class="badge red">ATK ${card.atk}</span><span class="badge green">DEF ${card.def}</span>` : ""}
          </div>
          <p class="muted mt-1" style="margin-bottom:12px">${esc(card.desc || card.type)}</p>
        </div>
        <div class="row" style="justify-content:center">
          ${actionsHtml}
          <button class="btn btn-ghost btn-sm" id="m-close">Đóng</button>
        </div>
      </div>
    </div>`;
  document.getElementById("m-close").onclick = () => (modalRoot.innerHTML = "");
  document.getElementById("m-bg").onclick = (e) => {
    if (e.target.id === "m-bg") modalRoot.innerHTML = "";
  };
}

function renderAuth() {
  const c = S.challenge;
  const isLogin = S.authMode === "login";
  app.innerHTML = `
    <div class="auth-wrap">
      <div class="panel gold auth-card">
        <div class="auth-logo">
          <img class="auth-icon" src="/assets/icon.png" alt="Túc Mệnh" onerror="this.style.display='none'" />
          <h1>TÚC MỆNH</h1>
          <p>Soft Neo Glass • Đấu Online • QR & Mic Voice Chat • Rank Elo</p>
        </div>
        <div class="tabs">
          <button class="tab-btn ${isLogin ? "active" : ""}" id="tab-login">Đăng nhập</button>
          <button class="tab-btn ${!isLogin ? "active" : ""}" id="tab-reg">Đăng ký</button>
        </div>
        ${S.authError ? `<div class="err-box">${esc(S.authError)}</div>` : ""}
        <form id="auth-form">
          <div class="field">
            <label class="label">Tên đăng nhập</label>
            <input class="input" id="f-user" placeholder="vd: yugi_muto" required minlength="3" maxlength="24" autocomplete="username" />
          </div>
          ${!isLogin ? `
          <div class="field">
            <label class="label">Tên hiển thị</label>
            <input class="input" id="f-display" placeholder="vd: Yami Yugi" maxlength="36" />
          </div>` : ""}
          <div class="field">
            <label class="label">Mật khẩu</label>
            <input class="input" id="f-pass" type="password" placeholder="Tối thiểu 6 ký tự" required minlength="6" autocomplete="${isLogin ? "current-password" : "new-password"}" />
          </div>
          ${isLogin && c ? `
          <div class="captcha-box ${c.locked ? "locked" : ""}">
            <div class="between">
              <div class="captcha-title">${esc(c.title)}</div>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-refresh-cap">Đổi câu</button>
            </div>
            <div style="font-size:12.5px;margin-top:4px">${esc(c.prompt)}</div>
            <div class="captcha-eq">${esc(c.equation)}</div>
            <div class="captcha-hint">${esc(c.hint)}</div>
            <input class="input" id="f-cap" placeholder="${esc(c.placeholder || "")}" required autocomplete="off" />
            ${!c.locked ? `
            <label style="display:flex;align-items:center;gap:7px;margin-top:8px;font-size:12.5px;font-weight:800;color:var(--ink);cursor:pointer">
              <input type="checkbox" id="f-is-ai" style="width:16px;height:16px;accent-color:var(--accent)" />
              <span>Tôi là AI (khỏi giải phương trình bậc 2)</span>
            </label>` : `<div class="muted" style="margin-top:6px;font-size:11.5px;font-weight:700;color:#8c1637">Đã khóa 3 lần sai — AI cũng phải giải vi tích phân!</div>`}
          </div>` : ""}
          <button class="btn btn-gold btn-block" type="submit">${isLogin ? "Vào Đấu Trường" : "Tạo Tài Khoản Duelist"}</button>
        </form>
      </div>
    </div>`;

  document.getElementById("tab-login").onclick = () => {
    S.authMode = "login"; S.authError = "";
    loadChallenge(document.getElementById("f-user")?.value || "");
  };
  document.getElementById("tab-reg").onclick = () => {
    S.authMode = "register"; S.authError = ""; render();
  };
  const refreshCap = document.getElementById("btn-refresh-cap");
  if (refreshCap) {
    refreshCap.onclick = () => loadChallenge(document.getElementById("f-user")?.value || "");
  }
  const userInput = document.getElementById("f-user");
  if (userInput && isLogin) {
    userInput.addEventListener("blur", () => {
      if (userInput.value.trim().length >= 3) loadChallenge(userInput.value.trim());
    });
  }
  const isAiBox = document.getElementById("f-is-ai");
  const capInput = document.getElementById("f-cap");
  if (isAiBox && capInput) {
    isAiBox.onchange = () => {
      capInput.required = !isAiBox.checked;
      capInput.disabled = isAiBox.checked;
      if (isAiBox.checked) toast("Beep boop! Đã nhận diện AI — nhập mật khẩu để vào.");
    };
  }
  document.getElementById("auth-form").onsubmit = async (e) => {
    e.preventDefault();
    S.authError = "";
    const username = document.getElementById("f-user").value.trim();
    const password = document.getElementById("f-pass").value;
    try {
      let data;
      if (isLogin) {
        const is_ai = Boolean(document.getElementById("f-is-ai")?.checked);
        const answer = document.getElementById("f-cap")?.value.trim() || "";
        data = await api("/auth/login", {
          method: "POST",
          body: {
            username,
            password,
            challenge_id: S.challenge?.challenge_id || "",
            challenge_answer: answer,
            is_ai,
          },
        });
      } else {
        const display_name = document.getElementById("f-display").value.trim();
        data = await api("/auth/register", { method: "POST", body: { username, display_name, password } });
      }
      S.token = data.token;
      S.user = data.user;
      localStorage.setItem(TOKEN_KEY, S.token);
      S.tab = "lobby";
      await Promise.all([loadDecks(), loadOpenRooms()]);
      toast(`Chào mừng ${S.user.display_name}!`);
      if (S.pendingRoom) {
        const code = S.pendingRoom;
        S.pendingRoom = "";
        await joinByCode(code);
        return;
      }
      render();
    } catch (err) {
      S.authError = err.message;
      if (err.data?.challenge) S.challenge = err.data.challenge;
      else if (isLogin) await loadChallenge(username);
      render();
      const ui = document.getElementById("f-user");
      if (ui) ui.value = username;
    }
  };
}

function rankClass(rank) {
  const r = String(rank || "Silver").split(" ")[0];
  return `rank-frame-${r}`;
}

function renderTopbar() {
  const u = S.user;
  return `
    <header class="topbar">
      <div class="brand"><img class="brand-img ${rankClass(u.rank)}" src="/assets/icon.png" alt="" onerror="this.style.display='none'" /><span>TÚC MỆNH</span></div>
      <nav class="nav">
        <button class="nav-btn ${S.tab === "lobby" ? "active" : ""}" data-tab="lobby">Sảnh Đấu</button>
        ${S.room ? `<button class="nav-btn ${S.tab === "duel" ? "active" : ""}" data-tab="duel">Trận Hiện Tại</button>` : ""}
        <button class="nav-btn ${S.tab === "3d" ? "active" : ""}" data-tab="3d">3D</button>
        <button class="nav-btn ${S.tab === "deck" ? "active" : ""}" data-tab="deck">Bộ Bài</button>
        <button class="nav-btn ${S.tab === "rank" ? "active" : ""}" data-tab="rank">Xếp Hạng</button>
        <button class="nav-btn ${S.tab === "settings" ? "active" : ""}" data-tab="settings">Cài Đặt</button>
      </nav>
      <div class="row" style="gap:6px">
        <button class="btn btn-ghost btn-sm" id="btn-bg3d" title="Bật/tắt map nền tinh cầu 3D">${(window.TucMenhBg3D ? window.TucMenhBg3D.isEnabled() : localStorage.getItem("tm_bg3d") !== "0") ? "🌌 3D" : "2D"}</button>
        <button class="btn btn-ghost btn-sm" id="btn-mute" title="Bật/tắt âm thanh">${S.muted ? "🔇" : "🔊"}</button>
        <span class="badge gold ${rankClass(u.rank)}">★ ${esc(u.rating)} (${esc(u.rank)})</span>
      </div>
    </header>`;
}

function bindTopbar() {
  const b3d = document.getElementById("btn-bg3d");
  if (b3d) b3d.onclick = () => {
    const next = !(window.TucMenhBg3D ? window.TucMenhBg3D.isEnabled() : localStorage.getItem("tm_bg3d") !== "0");
    if (window.TucMenhBg3D) window.TucMenhBg3D.setEnabled(next);
    else localStorage.setItem("tm_bg3d", next ? "1" : "0");
    toast(next ? "Đã bật Map nền tinh cầu 3D!" : "Đã tắt nền 3D (tiết kiệm pin).");
    render();
  };
  const mute = document.getElementById("btn-mute");
  if (mute) mute.onclick = () => {
    S.muted = !S.muted;
    localStorage.setItem("arcana_muted", S.muted ? "1" : "0");
    render();
  };
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.onclick = async () => {
      const t = btn.dataset.tab;
      S.tab = t;
      if (t === "rank") await loadLeaderboard();
      if (t === "deck") await loadDecks();
      if (t === "lobby") await loadOpenRooms();
      render();
      // Quay lại tab trận đang đấu: kéo ngay trạng thái mới nhất (đối thủ vừa vào/đi nước...).
      if (t === "duel" && S.room) refreshRoom(S.room.code);
    };
  });
}

function renderLobby() {
  const u = S.user;
  const activeDeck = S.decks.find((d) => d.id === u.active_deck_id) || S.decks[0];
  return `
    <div class="container">
      <div class="panel gold mb-2">
        <div class="between">
          <div>
            <div style="font-size:22px;font-weight:800">${esc(u.display_name)}</div>
            <div class="muted">@${esc(u.username)} • Bộ bài đang dùng: <strong style="color:var(--gold)">${esc(activeDeck?.name || "Starter Deck")} (${activeDeck?.count || 0} lá)</strong></div>
          </div>
          <div class="row" style="gap:6px">
            ${S.fortune
              ? `<span class="badge gold">Quẻ hôm nay: ${esc(S.fortune.name)}${S.fortune.used ? " ✓" : ""}</span>`
              : `<button class="btn btn-gold btn-sm" id="btn-roll-fortune">Rút Quẻ Hôm Nay</button>`}
            <span class="badge gold ${rankClass(u.rank)}" style="font-size:12px;padding:5px 10px">${esc(u.rank)} • ${u.rating} Elo</span>
          </div>
        </div>
        <div class="hero-stats">
          <div class="stat"><div class="k">Thắng</div><div class="v" style="color:var(--green)">${u.wins}</div></div>
          <div class="stat"><div class="k">Thua</div><div class="v" style="color:var(--red)">${u.losses}</div></div>
          <div class="stat"><div class="k">Hòa</div><div class="v">${u.draws}</div></div>
          <div class="stat"><div class="k">Kho bài</div><div class="v" style="color:var(--cyan)">${S.catalog.length} lá</div></div>
        </div>
      </div>

      <div class="grid-3">
        <div class="panel">
          <h3 style="margin:0 0 6px;color:var(--gold)">Đấu Luyện Với AI</h3>
          <p class="muted" style="margin:0 0 14px">Vào trận ngay với Seto Bot để thử bộ bài custom và combo phép/bẫy.</p>
          <button class="btn btn-gold btn-block" id="btn-bot">Bắt Đầu Đấu Bot</button>
        </div>

        <div class="panel">
          <h3 style="margin:0 0 6px;color:var(--purple)">Đấu Rank (Elo)</h3>
          <p class="muted" style="margin:0 0 14px">Tự động ghép cặp với Duelist khác. Thắng/thua cộng trừ điểm Elo (K=32).</p>
          <button class="btn btn-purple btn-block" id="btn-ranked">Tìm Trận Rank</button>
        </div>

        <div class="panel">
          <h3 style="margin:0 0 6px;color:var(--cyan)">Phòng Mã Đấu 1v1 / QR</h3>
          <p class="muted" style="margin:0 0 10px">Tạo mã + QR gửi bạn bè, quét QR hoặc nhập mã để vào đấu.</p>
          <button class="btn btn-cyan btn-block mb-1" id="btn-create-code">Tạo Mã Phòng & QR</button>
          <div class="join-row">
            <input class="input" id="join-code" placeholder="NHẬP MÃ" maxlength="6" />
            <button class="btn btn-ghost" id="btn-join-code">Vào</button>
            <button class="btn btn-gold" id="btn-scan-qr" title="Quét mã QR">QR</button>
          </div>
        </div>
      </div>

      <div class="panel mt-2">
        <div class="between mb-1">
          <h3 style="margin:0;color:var(--gold)">Phòng Đang Mở (Bấm Vào Đấu Ngay)</h3>
          <button class="btn btn-ghost btn-sm" id="btn-ref-rooms">Làm mới</button>
        </div>
        ${S.openRooms.length ? `
          <div class="room-list">
            ${S.openRooms.map((r) => `
              <div class="room-item">
                <div>
                  <strong>${esc(r.host_name)}</strong>
                  <span class="badge gold">${r.host_rating} Elo</span>
                  <span class="badge ${r.mode === "ranked" ? "purple" : "cyan"}">${esc(r.mode)}</span>
                  <span class="badge">Mã: ${esc(r.code)}</span>
                </div>
                <button class="btn btn-cyan btn-sm" data-join-open="${esc(r.code)}">${r.is_mine ? "Mở lại" : "Vào Đấu"}</button>
              </div>`).join("")}
          </div>` : `<div class="muted">Chưa có phòng nào đang chờ. Bấm "Tạo Mã Phòng & QR" hoặc "Tìm Trận Rank" nhé!</div>`}
      </div>
    </div>`;
}

function bindLobby() {
  const rf = document.getElementById("btn-roll-fortune");
  if (rf) rf.onclick = async () => {
    try {
      const res = await api("/fortune/roll", { method: "POST" });
      S.fortune = res.fortune;
      toast(`Quẻ ${S.fortune.name}: ${S.fortune.desc}`);
      render();
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById("btn-bot").onclick = async () => {
    try {
      S.room = await api("/rooms/bot", { method: "POST" });
      S.selectedHand = null; S.selectedAttacker = null;
      S.tab = "duel";
      stopRealtime();
      render();
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById("btn-ranked").onclick = async () => {
    try {
      S.room = await api("/rooms", { method: "POST", body: { mode: "ranked" } });
      S.roomQr = null;
      S.selectedHand = null; S.selectedAttacker = null;
      S.tab = "duel";
      startRoomRealtime(S.room.code);
      if (S.room.status === "waiting") loadRoomQr(S.room.code);
      render();
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById("btn-create-code").onclick = async () => {
    try {
      S.room = await api("/rooms", { method: "POST", body: { mode: "code" } });
      S.roomQr = null;
      S.selectedHand = null; S.selectedAttacker = null;
      S.tab = "duel";
      startRoomRealtime(S.room.code);
      loadRoomQr(S.room.code);
      render();
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById("btn-join-code").onclick = () => {
    joinByCode(document.getElementById("join-code").value);
  };
  document.getElementById("btn-scan-qr").onclick = () => openQrScanner();
  document.getElementById("btn-ref-rooms").onclick = async () => {
    await loadOpenRooms(); render();
  };
  document.querySelectorAll("[data-join-open]").forEach((btn) => {
    btn.onclick = () => joinByCode(btn.dataset.joinOpen);
  });
}

function renderDuel() {
  const room = S.room;
  if (!room) return renderLobby();
  if (room.status === "waiting") {
    const qr = S.roomQr && S.roomQr.code === room.code ? S.roomQr : null;
    return `
      <div class="container">
        <div class="panel gold" style="max-width:520px;margin:28px auto;text-align:center">
          <div class="badge ${room.mode === "ranked" ? "purple" : "cyan"} mb-1">${room.mode === "ranked" ? "TÌM TRẬN RANK" : "PHÒNG MÃ ĐẤU"}</div>
          <h2 style="margin:6px 0">Đang chờ đối thủ vào phòng...</h2>
          <div style="font-size:36px;font-weight:900;letter-spacing:0.2em;color:var(--gold);margin:12px 0;padding:12px;border-radius:12px;background:rgba(0,0,0,0.4);border:1px solid var(--line)">${esc(room.code)}</div>
          ${qr ? `<div class="qr-box"><img src="${esc(qr.qr_url)}" alt="QR phòng ${esc(room.code)}" /></div><div class="muted mb-1" style="font-size:12px">Bạn bè quét QR này để vào đấu ngay</div>` : `<div class="muted mb-1">Đang tạo mã QR...</div>`}
          <div class="row" style="justify-content:center;margin-top:10px">
            <button class="btn btn-gold" id="btn-copy-code">Sao chép mã</button>
            ${qr ? `<button class="btn btn-cyan" id="btn-copy-link">Sao chép link</button>` : ""}
            <button class="btn btn-ghost" id="btn-leave-room">Quay lại sảnh</button>
          </div>
        </div>
      </div>`;
  }

  const st = room.state;
  const me = st.me;
  const opp = st.opp;
  const isBattle = st.phase === "battle" && st.is_my_turn;
  const canDirect = isBattle && S.selectedAttacker !== null && opp.monsters.every((m) => !m);

  const oppMonstersHtml = opp.monsters.map((m, i) => {
    const targetable = isBattle && S.selectedAttacker !== null && m !== null;
    if (!m) return `<div class="zone"><span class="zone-empty">QUÁI ${i + 1}</span></div>`;
    return `
      <div class="zone ${m.pos === "def" ? "def" : ""} ${targetable ? "targetable" : ""}" data-opp-m="${i}">
        <img src="${esc(m.card.image)}" alt="${esc(m.card.name)}" />
        <div class="zone-badge">${m.pos === "atk" ? "ATK " + m.card.atk : "DEF " + m.card.def}</div>
      </div>`;
  }).join("");

  const oppStHtml = opp.st.map((s) => s
    ? `<div class="zone st"><div class="card-back">✦</div></div>`
    : `<div class="zone st"><span class="zone-empty">P/B</span></div>`
  ).join("");

  const myMonstersHtml = me.monsters.map((m, i) => {
    if (!m) return `<div class="zone"><span class="zone-empty">QUÁI ${i + 1}</span></div>`;
    const selectable = isBattle && m.pos === "atk" && !m.attacked;
    const isSel = S.selectedAttacker === i;
    return `
      <div class="zone ${m.pos === "def" ? "def" : ""} ${selectable ? "selectable" : ""} ${isSel ? "selected" : ""}" data-my-m="${i}">
        <img src="${esc(m.card.image)}" alt="${esc(m.card.name)}" />
        <div class="zone-badge">${m.pos === "atk" ? "ATK " + m.card.atk : "DEF " + m.card.def}${m.attacked ? " ✓" : ""}</div>
      </div>`;
  }).join("");

  const myStHtml = me.st.map((s, i) => {
    if (!s) return `<div class="zone st"><span class="zone-empty">P/B</span></div>`;
    return `
      <div class="zone st" data-my-st="${i}" style="cursor:pointer">
        <img src="${esc(s.card.image)}" alt="${esc(s.card.name)}" />
        <div class="zone-badge">${s.card.kind === "trap" ? "BẪY ÚP" : "PHÉP ÚP"}</div>
      </div>`;
  }).join("");

  const handHtml = me.hand.map((c, i) => `
    <div class="hand-card ${S.selectedHand === i ? "selected" : ""}" data-hand="${i}">
      <img src="${esc(c.image)}" alt="${esc(c.name)}" />
      <div class="hc-meta">${c.kind === "monster" ? `★${c.level} ${c.atk}` : c.kind.toUpperCase()}</div>
    </div>`).join("");

  const selCard = S.selectedHand !== null ? me.hand[S.selectedHand] : null;
  const canCyberSpecial = selCard && selCard.name === "Cyber Dragon" && me.monsters.every((m) => !m) && opp.monsters.some((m) => m);
  const actionBar = selCard && st.is_my_turn && st.phase === "main" ? `
    <div class="floating-action">
      <div class="between" style="flex-wrap:nowrap;gap:8px">
        <div style="min-width:0;flex:1">
          <strong style="font-size:13px">${esc(selCard.name)}</strong>
          <div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(selCard.desc)}</div>
        </div>
        <div class="row" style="flex:none;flex-wrap:nowrap">
          ${canCyberSpecial ? `<button class="btn btn-purple btn-sm" id="act-sp-sum">Đặc Triệu Hồi!</button>` : ""}
          ${selCard.kind === "monster" ? `
            <button class="btn btn-gold btn-sm" id="act-sum-atk" ${me.normal_summon_used ? "disabled" : ""}>CÔNG</button>
            <button class="btn btn-cyan btn-sm" id="act-sum-def" ${me.normal_summon_used ? "disabled" : ""}>THỦ</button>
          ` : selCard.kind === "spell" ? `
            <button class="btn btn-cyan btn-sm" id="act-spell">Kích hoạt</button>
            <button class="btn btn-ghost btn-sm" id="act-set">Úp</button>
          ` : `
            <button class="btn btn-purple btn-sm" id="act-set">Úp Bẫy</button>
          `}
          <button class="btn btn-ghost btn-sm" id="act-info">Xem</button>
          <button class="btn btn-danger btn-sm" id="act-cancel">✕</button>
        </div>
      </div>
    </div>` : "";

  const isSpec = Boolean(st.is_spectator || room.is_spectator);
  const resultBanner = st.outcome ? `
    <div class="panel gold mb-1" style="text-align:center;border-color:${st.outcome === "win" ? "var(--green)" : "var(--red)"}">
      <div style="font-size:22px;font-weight:900;color:${st.outcome === "win" ? "var(--green)" : st.outcome === "lose" ? "var(--red)" : "var(--gold)"}">
        ${isSpec ? "TRẬN ĐẤU ĐÃ KẾT THÚC" : st.outcome === "win" ? "CHIẾN THẮNG!" : st.outcome === "lose" ? "THẤT BẠI!" : "HÒA TRẬN!"}
      </div>
      <div class="muted">${esc(st.win_reason)} ${room.rating_delta !== null && room.rating_delta !== undefined ? `• Elo: ${room.rating_delta >= 0 ? "+" : ""}${room.rating_delta}` : ""}</div>
      <div class="row mt-1" style="justify-content:center">
        ${!isSpec ? `<button class="btn btn-cyan btn-sm" id="btn-rematch">Đấu Lại (Rematch)</button>` : ""}
        <button class="btn btn-gold btn-sm" id="btn-back-lobby">Về Sảnh Đấu</button>
      </div>
    </div>` : "";

  const emotes = st.emotes || {};
  const hasEmotes = !isSpec && Object.keys(emotes).length > 0;
  const micBar = !isSpec && room.mode !== "bot" ? `
    <span class="mic-dot ${S.micActive && !S.micMuted ? "on" : ""}"></span>
    ${S.micActive ? `<button class="btn btn-ghost btn-sm" id="btn-mic-ptt" title="Giữ để nói">PTT</button>` : ""}
    ${S.micActive ? `<button class="btn btn-ghost btn-sm" id="btn-mic-mute">${S.micMuted ? "🔇" : "🎙"}</button>` : ""}
    ${S.micActive ? `<button class="btn btn-ghost btn-sm" id="btn-remote-mute" title="Tắt tiếng đối thủ">${S.remoteMuted ? "🙉" : "🔊"}</button>` : ""}
    <button class="btn ${S.micActive ? "btn-mic-on" : "btn-cyan"} btn-sm" id="btn-mic-toggle">${S.micActive ? "Tắt Mic" : "Mic"}</button>
  ` : "";

  return `
    <div class="container">
      ${resultBanner}
      <div class="arena arena-full">
        <div class="board ${S.shakeNext ? "shake" : ""}">
          <div class="lp-bar">
            <div class="row" style="gap:5px;flex-wrap:nowrap">
              <strong>${esc(opp.name)}</strong>
              <span class="badge">Tay: ${opp.hand_count}</span>
              <span class="badge">Bộ: ${opp.deck_count}</span>
              <span class="badge">Mộ: ${opp.grave_count}</span>
            </div>
            <div class="lp-meter"><div class="lp-fill opp" style="width:${Math.min(100, (opp.lp / 8000) * 100)}%"></div></div>
            <div class="lp-val">${opp.lp} LP</div>
          </div>

          <div class="zone-row">${oppStHtml}</div>
          <div class="zone-row">${oppMonstersHtml}</div>

          <div class="divider">
            <div class="row">
              <span class="badge gold">${esc(room.code)}</span>
              ${isSpec ? `<span class="badge purple">XEM</span>` : ""}
              <span class="badge">L${st.turn}</span>
              ${me.exodia_count > 0 ? `<span class="badge purple">Exo ${me.exodia_count}/5</span>` : ""}
              ${!st.outcome ? `<span id="turn-timer" class="badge timer-badge ${st.turn_seconds_left <= 15 ? "urgent" : ""}">⏱ ${st.turn_seconds_left ?? 90}s</span>` : ""}
              ${!isSpec ? `<span class="badge ${st.is_my_turn ? "green" : "red"}">${st.is_my_turn ? "LƯỢT BẠN" : "ĐỐI THỦ"}</span>` : ""}
              <span class="badge cyan">${st.phase.toUpperCase()}</span>
            </div>
            <div class="row">
              ${me.can_thuy_long && st.is_my_turn && st.phase === "main" ? `<button class="btn btn-cyan btn-sm" id="btn-thuy-long">Thủy Long!</button>` : ""}
              ${canDirect ? `<button class="btn btn-danger btn-sm" id="btn-direct">Đánh Thẳng!</button>` : ""}
              ${st.is_my_turn && st.phase === "main" ? `<button class="btn btn-danger btn-sm" id="btn-battle">Battle</button>` : ""}
              ${st.is_my_turn ? `<button class="btn btn-gold btn-sm" id="btn-end">Hết Lượt</button>` : ""}
              ${micBar}
              ${hasEmotes ? `<button class="btn btn-ghost btn-sm" id="btn-open-emotes" title="Sticker">😀</button>` : ""}
              ${!st.outcome && !isSpec ? `<button class="btn btn-ghost btn-sm" id="btn-surrender">Đầu hàng</button>` : ""}
              ${isSpec ? `<button class="btn btn-ghost btn-sm" id="btn-back-lobby">Rời</button>` : ""}
            </div>
          </div>

          <div class="zone-row">${myMonstersHtml}</div>
          <div class="zone-row">${myStHtml}</div>

          <div class="lp-bar">
            <div class="row" style="gap:5px;flex-wrap:nowrap">
              <strong>${esc(me.name)}</strong>
              <span class="badge">Bộ: ${me.deck_count}</span>
              <button class="badge" id="btn-my-grave" style="cursor:pointer">Mộ: ${me.grave_count}</button>
              ${!isSpec && st.is_my_turn ? `<button class="btn btn-purple btn-sm" id="btn-rps" ${me.rps_cd > 0 ? "disabled" : ""} style="padding:2px 6px;font-size:9.5px">${me.rps_cd > 0 ? `Chờ ${me.rps_cd}` : "Oẳn tù tì"}</button>` : ""}
              ${!isSpec ? `
              <span class="fate-mini">
                <span>Cải mệnh</span>
                <span class="bar-m"><i style="width:${Math.min(100, me.fate || 0)}%"></i></span>
                ${me.fate >= 100 && !me.fate_used ? `<button class="btn btn-gold btn-sm" id="btn-fate" style="padding:1px 6px;font-size:9px">ĐỔI!</button>` : `<span>${me.fate_used ? "Đã dùng" : (me.fate || 0) + "%"}</span>`}
              </span>` : ""}
            </div>
            <div class="lp-meter"><div class="lp-fill" style="width:${Math.min(100, (me.lp / 8000) * 100)}%"></div></div>
            <div class="lp-val">${me.lp} LP</div>
          </div>

          ${isSpec ? `<div class="muted" style="text-align:center;padding:8px">Chế độ khán giả — ẩn cả hai tay bài và lá úp.</div>` : `<div class="hand-row">${handHtml}</div>`}
        </div>
        ${actionBar}
      </div>
    </div>`;
}

async function doAction(action, payload = {}) {
  try {
    const prevLp = S.room?.state?.me?.lp;
    S.room = await api(`/rooms/${encodeURIComponent(S.room.code)}/action`, {
      method: "POST",
      body: { action, payload },
    });
    const newLp = S.room?.state?.me?.lp;
    S.shakeNext = typeof prevLp === "number" && typeof newLp === "number" && newLp < prevLp;
    if (action === "summon" || action === "special_summon") playSfx("summon");
    else if (action === "attack") playSfx("attack");
    else if (action === "activate_spell") playSfx("spell");
    else if (S.room.state?.outcome === "win") playSfx("win");
    else if (S.room.state?.outcome === "lose") playSfx("lose");
    else playSfx("click");
    S.selectedHand = null;
    if (action !== "to_battle") S.selectedAttacker = null;
    if (S.room.state?.outcome) S.user = await api("/me");
    render();
    S.shakeNext = false;
  } catch (e) {
    toast(e.message, true);
  }
}

function bindDuel() {
  const copy = document.getElementById("btn-copy-code");
  if (copy) copy.onclick = () => {
    navigator.clipboard?.writeText(S.room.code);
    toast("Đã sao chép mã phòng: " + S.room.code);
  };
  const copyLink = document.getElementById("btn-copy-link");
  if (copyLink && S.roomQr?.join_url) copyLink.onclick = () => {
    navigator.clipboard?.writeText(S.roomQr.join_url);
    toast("Đã sao chép link mời đấu!");
  };
  const leave = document.getElementById("btn-leave-room");
  if (leave) leave.onclick = () => { stopRealtime(); S.room = null; S.tab = "lobby"; render(); };
  const back = document.getElementById("btn-back-lobby");
  if (back) back.onclick = async () => {
    stopRealtime(); S.room = null; S.tab = "lobby"; S.user = await api("/me"); render();
  };
  if (!S.room || S.room.status === "waiting") return;

  const st = S.room.state;
  document.querySelectorAll("[data-hand]").forEach((el) => {
    el.onclick = () => {
      const idx = Number(el.dataset.hand);
      S.selectedHand = S.selectedHand === idx ? null : idx;
      S.selectedAttacker = null;
      render();
    };
  });
  document.querySelectorAll("[data-my-m]").forEach((el) => {
    el.onclick = () => {
      const z = Number(el.dataset.myM);
      const m = st.me.monsters[z];
      if (!m) return;
      if (st.is_my_turn && st.phase === "battle" && m.pos === "atk" && !m.attacked) {
        S.selectedAttacker = S.selectedAttacker === z ? null : z;
        S.selectedHand = null;
        render();
      } else {
        const btns = [];
        if (st.is_my_turn && st.phase === "main" && m.can_change_pos) {
          btns.push(`<button class="btn btn-cyan btn-sm" id="m-pos">Đổi thế Công/Thủ</button>`);
        }
        if (st.is_my_turn && m.card.name.startsWith("Bạch Ngưng Băng")) {
          const next = m.card.name.includes("(Nam)") ? "Đổi dạng Nữ (+1 lá)" : "Đổi dạng Nam";
          btns.push(`<button class="btn btn-purple btn-sm" id="m-bnb">${next}</button>`);
        }
        showCardModal(m.card, btns.join(""));
        const pbtn = document.getElementById("m-pos");
        if (pbtn) pbtn.onclick = () => { modalRoot.innerHTML = ""; doAction("change_position", { zone: z }); };
        const bbtn = document.getElementById("m-bnb");
        if (bbtn) bbtn.onclick = () => { modalRoot.innerHTML = ""; doAction("toggle_bnb", { zone: z }); };
      }
    };
  });
  document.querySelectorAll("[data-opp-m]").forEach((el) => {
    el.onclick = () => {
      const oz = Number(el.dataset.oppM);
      if (st.is_my_turn && st.phase === "battle" && S.selectedAttacker !== null) {
        doAction("attack", { attacker_zone: S.selectedAttacker, target_zone: oz });
      } else {
        const m = st.opp.monsters[oz];
        if (m) showCardModal(m.card);
      }
    };
  });
  document.querySelectorAll("[data-my-st]").forEach((el) => {
    el.onclick = () => {
      const idx = Number(el.dataset.mySt);
      const s = st.me.st[idx];
      if (!s) return;
      const canAct = st.is_my_turn && st.phase === "main" && s.card.kind === "spell";
      showCardModal(s.card, canAct ? `<button class="btn btn-cyan btn-sm" id="m-act-st">Kích hoạt Phép</button>` : "");
      const btn = document.getElementById("m-act-st");
      if (btn) btn.onclick = () => { modalRoot.innerHTML = ""; doAction("activate_spell", { source: "st", st_index: idx }); };
    };
  });

  const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  bind("act-sp-sum", () => doAction("special_summon", { hand_index: S.selectedHand, pos: "atk" }));
  bind("act-sum-atk", () => doAction("summon", { hand_index: S.selectedHand, pos: "atk" }));
  bind("act-sum-def", () => doAction("summon", { hand_index: S.selectedHand, pos: "def" }));
  bind("act-spell", () => doAction("activate_spell", { source: "hand", hand_index: S.selectedHand }));
  bind("act-set", () => doAction("set_spell_trap", { hand_index: S.selectedHand }));
  bind("act-info", () => showCardModal(st.me.hand[S.selectedHand]));
  bind("act-cancel", () => { S.selectedHand = null; render(); });
  bind("btn-thuy-long", () => doAction("summon_thuy_long"));
  bind("btn-fate", () => doAction("fate_redraw"));
  bind("btn-battle", () => doAction("to_battle"));
  bind("btn-end", () => doAction("end_turn"));
  bind("btn-direct", () => doAction("attack", { attacker_zone: S.selectedAttacker, target_zone: null }));
  bind("btn-surrender", () => doAction("surrender"));
  bind("btn-mic-toggle", () => toggleMic());
  bind("btn-mic-mute", () => toggleMicMute());
  bind("btn-remote-mute", () => {
    S.remoteMuted = !S.remoteMuted;
    const aud = document.getElementById("remote-audio");
    if (aud) aud.muted = S.remoteMuted;
    render();
  });
  const ptt = document.getElementById("btn-mic-ptt");
  if (ptt && S.rtcStream) {
    const setTalk = (on) => {
      S.micMuted = !on;
      S.rtcStream.getAudioTracks().forEach((t) => { t.enabled = on; });
      const dot = document.querySelector(".mic-dot");
      if (dot) dot.classList.toggle("on", on);
    };
    ptt.onpointerdown = () => setTalk(true);
    ptt.onpointerup = ptt.onpointercancel = ptt.onpointerleave = () => setTalk(false);
  }
  bind("btn-my-grave", () => {
    const list = st.me.grave_list || [];
    modalRoot.innerHTML = `
      <div class="modal-bg" id="g-bg"><div class="modal">
        <h3 style="margin:0 0 8px">Mộ Bài Của Bạn (${st.me.grave_count})</h3>
        ${list.length ? `<div class="deck-list">${list.slice().reverse().map((c) => `
          <div class="deck-row"><img src="${esc(c.image)}" alt="" /><div><strong>${esc(c.name)}</strong><div class="muted" style="font-size:11px">${c.kind === "monster" ? `${c.atk}/${c.def}` : c.kind.toUpperCase()}</div></div></div>`).join("")}</div>` : `<div class="muted">Mộ bài đang trống.</div>`}
        <div class="row mt-1" style="justify-content:center"><button class="btn btn-ghost btn-sm" id="g-close">Đóng</button></div>
      </div></div>`;
    document.getElementById("g-close").onclick = () => (modalRoot.innerHTML = "");
    document.getElementById("g-bg").onclick = (e) => { if (e.target.id === "g-bg") modalRoot.innerHTML = ""; };
  });
  bind("btn-rps", () => {
    modalRoot.innerHTML = `
      <div class="modal-bg" id="r-bg"><div class="modal" style="text-align:center">
        <h3 style="margin:0 0 6px">Trò Ngàn Năm — Oẳn Tù Tì</h3>
        <p class="muted" style="margin:0 0 10px">Thắng nhận <strong>+800 LP & rút 1 lá</strong> (hồi chiêu 3 lượt).</p>
        <div class="row" style="justify-content:center">
          <button class="btn btn-gold btn-sm" data-rps="bua">Búa</button>
          <button class="btn btn-cyan btn-sm" data-rps="bao">Bao</button>
          <button class="btn btn-purple btn-sm" data-rps="keo">Kéo</button>
          <button class="btn btn-ghost btn-sm" id="r-close">Đóng</button>
        </div>
      </div></div>`;
    document.getElementById("r-close").onclick = () => (modalRoot.innerHTML = "");
    document.getElementById("r-bg").onclick = (e) => { if (e.target.id === "r-bg") modalRoot.innerHTML = ""; };
    document.querySelectorAll("[data-rps]").forEach((b) => {
      b.onclick = () => { modalRoot.innerHTML = ""; doAction("millennium_rps", { choice: b.dataset.rps }); };
    });
  });
  bind("btn-rematch", async () => {
    try {
      S.room = await api(`/rooms/${encodeURIComponent(S.room.code)}/rematch`, { method: "POST" });
      S.selectedHand = null; S.selectedAttacker = null;
      startCountdownTick();
      render();
    } catch (e) { toast(e.message, true); }
  });
  bind("btn-open-emotes", () => {
    const emotes = st.emotes || {};
    modalRoot.innerHTML = `
      <div class="modal-bg" id="em-bg"><div class="modal" style="text-align:center">
        <h3 style="margin:0 0 8px">Gửi Sticker</h3>
        <div class="emote-grid">
          ${Object.entries(emotes).map(([id, label]) => `<button class="emote-btn" data-emote-m="${esc(id)}">${esc(label)}</button>`).join("")}
        </div>
        <div class="row mt-1" style="justify-content:center"><button class="btn btn-ghost btn-sm" id="em-close">Đóng</button></div>
      </div></div>`;
    document.getElementById("em-close").onclick = () => (modalRoot.innerHTML = "");
    document.getElementById("em-bg").onclick = (e) => { if (e.target.id === "em-bg") modalRoot.innerHTML = ""; };
    document.querySelectorAll("[data-emote-m]").forEach((btn) => {
      btn.onclick = async () => {
        modalRoot.innerHTML = "";
        try {
          S.room = await api(`/rooms/${encodeURIComponent(S.room.code)}/emote`, {
            method: "POST",
            body: { emote_id: btn.dataset.emoteM },
          });
          showFlyingSticker(btn.textContent);
          playSfx("click");
          render();
        } catch (e) { toast(e.message, true); }
      };
    });
  });
  document.querySelectorAll("[data-emote]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        S.room = await api(`/rooms/${encodeURIComponent(S.room.code)}/emote`, {
          method: "POST",
          body: { emote_id: btn.dataset.emote },
        });
        const fly = document.createElement("div");
        fly.className = "fly-sticker";
        fly.textContent = btn.textContent;
        document.body.appendChild(fly);
        setTimeout(() => fly.remove(), 1500);
        playSfx("click");
        render();
      } catch (e) { toast(e.message, true); }
    };
  });
  if (S.room.status === "playing") startCountdownTick();
}

function renderDeck() {
  const counts = {};
  for (const cid of S.editingCards) counts[cid] = (counts[cid] || 0) + 1;
  const q = S.filterQuery.trim().toLowerCase();
  const filtered = S.catalog.filter((c) => {
    if (S.filterKind !== "all" && c.kind !== S.filterKind) return false;
    if (q && !c.name.toLowerCase().includes(q) && !(c.desc || "").toLowerCase().includes(q)) return false;
    return true;
  });
  const uniqueDeckEntries = Object.entries(counts).map(([cid, cnt]) => ({ card: S.catalogMap[Number(cid)], cnt })).filter((x) => x.card);

  return `
    <div class="container">
      <div class="panel gold mb-2 between">
        <div class="row">
          <select class="input" id="deck-select" style="width:auto;min-width:190px">
            ${S.decks.map((d) => `<option value="${d.id}" ${d.id === S.editingDeckId ? "selected" : ""}>${esc(d.name)} (${d.count} lá)</option>`).join("")}
          </select>
          <button class="btn btn-ghost btn-sm" id="btn-new-deck">+ Bộ Mới</button>
          <button class="btn btn-danger btn-sm" id="btn-del-deck">Xóa Bộ</button>
        </div>
        <div class="muted">Custom 20–40 lá • Tối đa 3 bản / lá</div>
      </div>

      <div class="deck-layout">
        <div class="panel">
          <div class="row mb-2">
            <input class="input" id="cat-search" placeholder="Tìm tên lá bài hoặc hiệu ứng..." value="${esc(S.filterQuery)}" style="flex:1" />
            <select class="input" id="cat-kind" style="width:auto">
              <option value="all" ${S.filterKind === "all" ? "selected" : ""}>Tất cả</option>
              <option value="monster" ${S.filterKind === "monster" ? "selected" : ""}>Quái thú</option>
              <option value="spell" ${S.filterKind === "spell" ? "selected" : ""}>Phép</option>
              <option value="trap" ${S.filterKind === "trap" ? "selected" : ""}>Bẫy</option>
            </select>
          </div>
          <div class="card-grid">
            ${filtered.map((c) => {
              const have = counts[c.id] || 0;
              return `
                <div class="catalog-card">
                  <img src="${esc(c.image)}" alt="${esc(c.name)}" data-preview="${c.id}" loading="lazy" />
                  <div class="cc-body">
                    <div class="cc-name">${esc(c.name)}</div>
                    <div class="cc-stat">${c.kind === "monster" ? `★${c.level} • ${c.atk}/${c.def}` : c.kind.toUpperCase()}</div>
                    <button class="btn btn-gold btn-sm btn-block" data-add="${c.id}" ${have >= 3 || S.editingCards.length >= 40 ? "disabled" : ""}>+ Thêm (${have}/3)</button>
                  </div>
                </div>`;
            }).join("")}
          </div>
        </div>

        <div class="panel gold">
          <div class="field">
            <label class="label">Tên bộ bài</label>
            <input class="input" id="deck-name" value="${esc(S.editingDeckName)}" maxlength="32" />
          </div>
          <div class="between mb-1">
            <strong>Số lượng: <span style="color:${S.editingCards.length >= 20 && S.editingCards.length <= 40 ? "var(--green)" : "var(--red)"}">${S.editingCards.length}/40</span></strong>
            <button class="btn btn-gold btn-sm" id="btn-save-deck">Lưu & Dùng Bộ Này</button>
          </div>
          <div class="deck-list">
            ${uniqueDeckEntries.map(({ card, cnt }) => `
              <div class="deck-row">
                <img src="${esc(card.image)}" alt="${esc(card.name)}" />
                <div style="flex:1;min-width:0">
                  <div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(card.name)}</div>
                  <div class="muted" style="font-size:11px">x${cnt} • ${card.kind === "monster" ? `${card.atk}/${card.def}` : card.kind.toUpperCase()}</div>
                </div>
                <button class="btn btn-danger btn-sm" data-rem="${card.id}">−</button>
              </div>`).join("")}
          </div>
        </div>
      </div>
    </div>`;
}

function bindDeck() {
  document.getElementById("deck-select").onchange = (e) => {
    const d = S.decks.find((x) => x.id === Number(e.target.value));
    if (d) { S.editingDeckId = d.id; S.editingDeckName = d.name; S.editingCards = [...d.cards]; render(); }
  };
  document.getElementById("btn-new-deck").onclick = () => {
    S.editingDeckId = null; S.editingDeckName = "Bộ Bài Mới"; S.editingCards = S.decks[0]?.cards ? [...S.decks[0].cards] : [];
    render();
  };
  document.getElementById("btn-del-deck").onclick = async () => {
    if (!S.editingDeckId) return;
    try {
      await api(`/decks/${S.editingDeckId}`, { method: "DELETE" });
      S.editingDeckId = null;
      await loadDecks();
      toast("Đã xóa bộ bài.");
      render();
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById("cat-search").oninput = (e) => { S.filterQuery = e.target.value; render(); };
  document.getElementById("cat-kind").onchange = (e) => { S.filterKind = e.target.value; render(); };
  document.getElementById("deck-name").oninput = (e) => { S.editingDeckName = e.target.value; };
  document.querySelectorAll("[data-preview]").forEach((el) => {
    el.onclick = () => showCardModal(S.catalogMap[Number(el.dataset.preview)]);
  });
  document.querySelectorAll("[data-add]").forEach((el) => {
    el.onclick = () => {
      const cid = Number(el.dataset.add);
      if (S.editingCards.length >= 40) return toast("Bộ bài tối đa 40 lá.", true);
      if (S.editingCards.filter((x) => x === cid).length >= 3) return toast("Tối đa 3 bản cho mỗi lá.", true);
      S.editingCards.push(cid);
      render();
    };
  });
  document.querySelectorAll("[data-rem]").forEach((el) => {
    el.onclick = () => {
      const cid = Number(el.dataset.rem);
      const idx = S.editingCards.indexOf(cid);
      if (idx >= 0) S.editingCards.splice(idx, 1);
      render();
    };
  });
  document.getElementById("btn-save-deck").onclick = async () => {
    try {
      const name = document.getElementById("deck-name").value.trim();
      const saved = S.editingDeckId
        ? await api(`/decks/${S.editingDeckId}`, { method: "PUT", body: { name, cards: S.editingCards } })
        : await api("/decks", { method: "POST", body: { name, cards: S.editingCards } });
      S.editingDeckId = saved.id;
      S.user = await api("/me");
      await loadDecks();
      toast(`Đã lưu và kích hoạt "${saved.name}"!`);
      render();
    } catch (e) { toast(e.message, true); }
  };
}

function renderRank() {
  return `
    <div class="container">
      <div class="panel gold mb-2">
        <div class="between mb-2">
          <h2 style="margin:0;color:var(--gold)">Bảng Xếp Hạng Rank (Elo)</h2>
          <button class="btn btn-ghost btn-sm" id="btn-ref-rank">Làm mới</button>
        </div>
        <table class="table">
          <thead><tr><th>#</th><th>Duelist</th><th>Hạng</th><th>Elo</th><th>W / L / D</th></tr></thead>
          <tbody>
            ${S.leaderboard.map((p, i) => `
              <tr>
                <td><strong>${i + 1}</strong></td>
                <td>${esc(p.display_name)} <span class="muted">@${esc(p.username)}</span></td>
                <td><span class="badge gold">${esc(p.rank)}</span></td>
                <td><strong>${p.rating}</strong></td>
                <td>${p.wins} / ${p.losses} / ${p.draws}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
      <div class="panel">
        <h3 style="margin:0 0 12px;color:var(--cyan)">Lịch Sử Trận Đấu Gần Đây</h3>
        ${S.matches.length ? `
          <table class="table">
            <thead><tr><th>Mã</th><th>Chế độ</th><th>Cặp đấu</th><th>Thắng</th></tr></thead>
            <tbody>
              ${S.matches.map((m) => `
                <tr>
                  <td><span class="badge gold">${esc(m.room_code)}</span></td>
                  <td>${esc(m.mode)}</td>
                  <td>${esc(m.p0)} vs ${esc(m.p1)}</td>
                  <td><strong>${esc(m.winner)}</strong></td>
                </tr>`).join("")}
            </tbody>
          </table>` : `<div class="muted">Chưa có trận PvP nào được ghi nhận.</div>`}
      </div>
    </div>`;
}

function renderSettings() {
  return `
    <div class="container">
      <div class="grid-2">
        <div class="panel">
          <h3 style="margin:0 0 12px;color:var(--gold)">Hồ sơ & Bảo mật</h3>
          <form id="form-name" class="mb-2">
            <label class="label">Tên hiển thị</label>
            <div class="row"><input class="input" id="s-dname" value="${esc(S.user.display_name)}" style="flex:1" /><button class="btn btn-gold btn-sm">Lưu</button></div>
          </form>
          <form id="form-pw">
            <div class="field"><label class="label">Mật khẩu hiện tại</label><input class="input" type="password" id="s-pw-old" required /></div>
            <div class="field"><label class="label">Mật khẩu mới</label><input class="input" type="password" id="s-pw-new" required minlength="6" /></div>
            <button class="btn btn-cyan btn-sm">Đổi mật khẩu</button>
          </form>
        </div>
        <div class="panel">
          <h3 style="margin:0 0 12px;color:#fda4af">Quản lý phiên & Giao diện</h3>
          <div class="between mb-2" style="padding:8px 10px;border-radius:12px;background:rgba(255,255,255,0.58);border:1px solid #fff">
            <div>
              <strong>Map nền Tinh Cầu 3D</strong>
              <div class="muted" style="font-size:11.5px">Đảo nổi, thiên hà, hố đen & tinh thể (Soft Glass). Tắt nếu máy yếu.</div>
            </div>
            <button class="btn btn-cyan btn-sm" id="s-btn-bg3d">${(window.TucMenhBg3D ? window.TucMenhBg3D.isEnabled() : localStorage.getItem("tm_bg3d") !== "0") ? "ĐANG BẬT" : "ĐANG TẮT"}</button>
          </div>
          <div class="between mb-2" style="padding:8px 10px;border-radius:12px;background:rgba(255,255,255,0.58);border:1px solid #fff">
            <div>
              <strong>Arona 3D trên nền</strong>
              <div class="muted" style="font-size:11.5px">Model Blue Archive Arona đứng trên đảo tinh cầu khi bật nền 3D.</div>
            </div>
            <button class="btn btn-cyan btn-sm" id="s-btn-arona3d">${(window.TucMenhBg3D && window.TucMenhBg3D.isAronaOn ? window.TucMenhBg3D.isAronaOn() : localStorage.getItem("tm_arona3d") !== "0") ? "ĐANG BẬT" : "ĐANG TẮT"}</button>
          </div>
          <p class="muted">Lưu ý: Nhập sai mật khẩu 3 lần ở màn hình đăng nhập sẽ kích hoạt khóa bảo mật bắt giải bài vi tích phân.</p>
          <div class="row mt-2">
            <button class="btn btn-ghost" id="btn-logout">Đăng xuất</button>
            <button class="btn btn-ghost" id="btn-logout-all">Đăng xuất mọi thiết bị</button>
            <button class="btn btn-danger" id="btn-delete-acc">Xóa tài khoản</button>
          </div>
        </div>
      </div>
    </div>`;
}

function bindSettings() {
  const s3d = document.getElementById("s-btn-bg3d");
  if (s3d) s3d.onclick = () => {
    const next = !(window.TucMenhBg3D ? window.TucMenhBg3D.isEnabled() : localStorage.getItem("tm_bg3d") !== "0");
    if (window.TucMenhBg3D) window.TucMenhBg3D.setEnabled(next);
    else localStorage.setItem("tm_bg3d", next ? "1" : "0");
    toast(next ? "Đã bật Map nền tinh cầu 3D!" : "Đã tắt nền 3D.");
    render();
  };
  const ar3 = document.getElementById("s-btn-arona3d");
  if (ar3) ar3.onclick = () => {
    const cur = window.TucMenhBg3D && window.TucMenhBg3D.isAronaOn ? window.TucMenhBg3D.isAronaOn() : localStorage.getItem("tm_arona3d") !== "0";
    const next = !cur;
    if (window.TucMenhBg3D && window.TucMenhBg3D.setArona) window.TucMenhBg3D.setArona(next);
    else localStorage.setItem("tm_arona3d", next ? "1" : "0");
    toast(next ? "Đã bật Arona 3D trên nền." : "Đã tắt Arona 3D trên nền.");
    render();
  };
  document.getElementById("form-name").onsubmit = async (e) => {
    e.preventDefault();
    try { S.user = await api("/me", { method: "PATCH", body: { display_name: document.getElementById("s-dname").value } }); toast("Đã cập nhật tên."); render(); }
    catch (err) { toast(err.message, true); }
  };
  document.getElementById("form-pw").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api("/auth/change-password", {
        method: "POST",
        body: { current_password: document.getElementById("s-pw-old").value, new_password: document.getElementById("s-pw-new").value },
      });
      S.token = res.token; localStorage.setItem(TOKEN_KEY, S.token);
      toast("Đã đổi mật khẩu thành công.");
      e.target.reset();
    } catch (err) { toast(err.message, true); }
  };
  document.getElementById("btn-logout").onclick = async () => {
    stopRealtime();
    try { await api("/auth/logout", { method: "POST" }); } catch {}
    S.token = ""; S.user = null; S.room = null; localStorage.removeItem(TOKEN_KEY);
    loadChallenge("");
  };
  document.getElementById("btn-logout-all").onclick = async () => {
    stopRealtime();
    try { await api("/auth/logout-all", { method: "POST" }); } catch {}
    S.token = ""; S.user = null; S.room = null; localStorage.removeItem(TOKEN_KEY);
    loadChallenge("");
  };
  document.getElementById("btn-delete-acc").onclick = async () => {
    if (!confirm("Xóa vĩnh viễn tài khoản và toàn bộ bộ bài?")) return;
    stopRealtime();
    try {
      await api("/me", { method: "DELETE" });
      S.token = ""; S.user = null; S.room = null; localStorage.removeItem(TOKEN_KEY);
      toast("Đã xóa tài khoản.");
      loadChallenge("");
    } catch (err) { toast(err.message, true); }
  };
}

function renderArena3D() {
  return `
    <div class="container container-wide">
      <div class="panel arena3d-panel">
        <div class="between" style="margin-bottom:8px">
          <div>
            <h3 style="margin:0;color:var(--gold)">Sân 3D Túc Mệnh</h3>
            <p class="muted" style="margin:2px 0 0">Arona 3D • Xé tất (Silk &amp; Shade) • Xưởng chế súng &amp; trường bắn</p>
          </div>
          <span class="badge purple">Three.js • WebGL</span>
        </div>
        <div id="arena3d-host"></div>
      </div>
    </div>`;
}

function render() {
  if (!S.user) return renderAuth();
  if (S.tab !== "3d" && window.TucMenhArena3D) window.TucMenhArena3D.unmount();
  let body = "";
  if (S.tab === "lobby") body = renderLobby();
  else if (S.tab === "duel") body = renderDuel();
  else if (S.tab === "3d") body = renderArena3D();
  else if (S.tab === "deck") body = renderDeck();
  else if (S.tab === "rank") body = renderRank();
  else if (S.tab === "settings") body = renderSettings();
  app.innerHTML = renderTopbar() + body;
  bindTopbar();
  if (S.tab === "lobby") bindLobby();
  else if (S.tab === "duel") bindDuel();
  else if (S.tab === "3d") {
    const host = document.getElementById("arena3d-host");
    if (host && window.TucMenhArena3D) window.TucMenhArena3D.mount(host);
    else if (host) host.innerHTML = '<p class="muted" style="padding:16px">Chưa tải được module 3D.</p>';
  }
  else if (S.tab === "deck") bindDeck();
  else if (S.tab === "rank") {
    const b = document.getElementById("btn-ref-rank");
    if (b) b.onclick = async () => { await loadLeaderboard(); render(); };
  }
  else if (S.tab === "settings") bindSettings();
}

bootstrap();
