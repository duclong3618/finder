/* Túc Mệnh Arena 3D — Nhân vật (Arona CC-BY-4.0 cataverage8; Vivi, Base_Female CC0 VRoid Project),
 * Xé tất (port từ LcL-SilkAndShade, MIT), Xưởng chế súng + trường bắn, Đấu Boss, Đấu Rank.
 * Dùng Three.js r128 + GLTFLoader local.
 */
(function () {
  const CHARS = [
    { id: "arona", name: "Arona", url: "/assets/models/blue-archive-arona_shadeless.glb", height: 3.15, credit: "Arona — cataverage8 (Sketchfab), CC-BY-4.0" },
    { id: "vivi", name: "Vivi", url: "/assets/models/vivi.vrm", height: 3.0, credit: "Vivi (VRoid AvatarSample_E) — VRoid Project, CC0" },
    { id: "base", name: "Base-Female", url: "/assets/models/base-female.vrm", height: 3.0, credit: "Base_Female (VRoid) — VRoid Project, CC0" },
  ];
  const CHAR_BY_ID = {};
  CHARS.forEach((c) => { CHAR_BY_ID[c.id] = c; });
  const TEARS = 6;
  const C = 30.0, H = 42.0; // chart cm (vòng chân, dài tất)

  const A = {
    host: null, renderer: null, scene: null, camera: null, canvas: null,
    raf: 0, running: false, last: 0, t: 0,
    mode: "arona", gunMode: "build",
    arona: null, aronaGroup: null, aronaBase: null, aronaBones: null, charId: (localStorage.getItem("tm_char3d") || "arona"), charFacing: 1,
    fight: null,
    legGroup: null, stockMeshes: [], stockMats: [],
    stock: { records: [], style: 0, dragging: false, dragRec: null, dirtyDrag: false, pinchU: 0.5, pinchV: 0.5, pinchAmt: 0, leg: 0, pull: new THREE.Vector3(), strain: 0, mode: "", hem: 0, lastRustle: 0, hit: null, fx: [] },
    damages: [], damageTexs: [],
    pedestal: null, gunMesh: null, gun: null, gunStats: null,
    viewGun: null, range: null,
    orbit: { yaw: 0.5, pitch: 0.1, dist: 5.6, targetY: 1.55, drag: false, x: 0, y: 0 },
    touch: null,
    stars: null, audio: null,
  };
  const cfgDefault = () => ({
    name: "Arona Striker", color: 0, barrel: 0.5, mag: 0.5, scope: "reddot",
    stock: true, laser: false, suppressor: false, muzzle: "brake",
  });
  const PALETTES = [
    { name: "Tím thiên hà", body: 0x6c4cff, accent: 0x8ef0ff, trim: 0x2a2350 },
    { name: "Bạc sao", body: 0xc9d3e8, accent: 0x7ae2f5, trim: 0x4a5578 },
    { name: "Vàng vương", body: 0xd9a441, accent: 0xfff1c4, trim: 0x5a3f1a },
    { name: "Hắc ảnh", body: 0x23222e, accent: 0xff6fa3, trim: 0x3a3550 },
    { name: "Hồng Arona", body: 0xff7ab8, accent: 0xffe3f0, trim: 0x6e3b5c },
  ];
  const MUZZLES = [["brake", "Phanh nòng"], ["flare", "Loa kèn"], ["plasma", "Vòng plasma"], ["none", "Trơn"]];
  const SCOPES = [["none", "Không ngắm"], ["reddot", "Ngắm điểm đỏ"], ["scope", "Ống ngắm 3x"]];

  /* ---------------- helpers ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // Đọc một thành phần của BufferAttribute / InterleavedBufferAttribute theo chỉ số đỉnh.
  const attrComp = (a, i, k) => (k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i));
  const fmt = (n) => Math.round(n).toLocaleString("vi-VN");
  const isMuted = () => localStorage.getItem("arcana_muted") === "1";
  const RUSTLE_GAIN = 2.4; // âm lượng tổng của tiếng sột soạt (đo trên mô phỏng WebAudio: đỉnh ~0,12–0,22, RMS ~0,02–0,04)
  function audioCtx() {
    if (A.audio) return A.audio;
    try { A.audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { A.audio = null; }
    return A.audio;
  }
  function unlockAudio() {
    const ctx = audioCtx();
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
  }
  window.addEventListener("pointerdown", unlockAudio, { capture: true });
  window.addEventListener("keydown", unlockAudio, { capture: true });
  /* ---------------- nhạc nền 3D (tổng hợp bằng WebAudio) ---------------- */
  const MUSIC = { timer: 0, step: 0, next: 0, master: null };
  const MIDI_CHORDS = [[220, 277.18, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94]];
  const musicOn = () => !isMuted() && localStorage.getItem("tm_music3d") !== "0";
  function startMusic() {
    if (MUSIC.timer || !musicOn()) return;
    const ctx = audioCtx(); if (!ctx) return;
    if (!MUSIC.master) {
      const g = ctx.createGain(); g.gain.value = 0; g.connect(ctx.destination); MUSIC.master = g;
    }
    MUSIC.next = 0;
    MUSIC.timer = setInterval(musicTick, 120);
  }
  function stopMusic() {
    if (MUSIC.timer) { clearInterval(MUSIC.timer); MUSIC.timer = 0; }
    if (MUSIC.master) { try { MUSIC.master.gain.value = 0; } catch {} }
  }
  function musicTick() {
    const ctx = audioCtx(); if (!ctx || !MUSIC.master) return;
    if (ctx.state !== "running") { ctx.resume().catch(() => {}); MUSIC.master.gain.value = 0; return; }
    if (!musicOn() || !A.running) { MUSIC.master.gain.value = 0; return; }
    const now = ctx.currentTime;
    if (now < MUSIC.next) return;
    const fight = A.mode === "boss" || A.mode === "rank";
    const chordLen = fight ? 1.6 : 2.6;
    MUSIC.next = now + chordLen;
    const ch = MIDI_CHORDS[MUSIC.step % MIDI_CHORDS.length];
    MUSIC.step++;
    MUSIC.master.gain.setTargetAtTime(fight ? 0.12 : 0.075, now, 0.4);
    ch.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = f * (i === 0 ? 0.5 : 1);
      lp.type = "lowpass"; lp.frequency.value = fight ? 950 : 1400;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.42, now + chordLen * 0.35);
      g.gain.linearRampToValueAtTime(0, now + chordLen * 1.08);
      o.connect(lp); lp.connect(g); g.connect(MUSIC.master);
      o.start(now); o.stop(now + chordLen * 1.12);
    });
    if (fight || A.mode === "stocking") {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(84, now); o.frequency.exponentialRampToValueAtTime(46, now + 0.16);
      g.gain.setValueAtTime(0.5, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      o.connect(g); g.connect(MUSIC.master); o.start(now); o.stop(now + 0.22);
    }
  }
  function sfx(kind, o = {}) {
    if (isMuted()) return;
    const ctx = audioCtx();
    if (!ctx) return;
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    const t0 = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(ctx.destination);
    if (kind === "shoot") {
      const osc = ctx.createOscillator(), noise = ctx.createBufferSource();
      const buf = ctx.createBuffer(1, 2208, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      noise.buffer = buf;
      const ng = ctx.createGain(), ng2 = ctx.createGain();
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = o.suppressed ? 900 : 3200;
      osc.type = "triangle"; osc.frequency.setValueAtTime(o.plasma ? 720 : 210, t0);
      osc.frequency.exponentialRampToValueAtTime(o.plasma ? 140 : 55, t0 + 0.13);
      ng2.gain.setValueAtTime(o.suppressed ? 0.08 : 0.2, t0);
      ng2.gain.exponentialRampToValueAtTime(0.001, t0 + (o.suppressed ? 0.06 : 0.16));
      osc.connect(ng2); ng2.connect(g);
      ng.gain.setValueAtTime(o.suppressed ? 0.05 : 0.22, t0);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
      noise.connect(lp); lp.connect(ng); ng.connect(g);
      g.gain.value = 1;
      osc.start(t0); osc.stop(t0 + 0.2); noise.start(t0); noise.stop(t0 + 0.12);
      return;
    }
    if (kind === "rustle") {
      // Tiếng vải sột soạt khi kéo tất: nhiễu đã làm dịu (bớt dải cao gây chói), lọc băng tần trung,
      // đường bao vào/ra mềm, rung nhẹ như nếp vải cọ nhau; mỗi lần nghe một sắc khác nhẹ.
      const lvl = clamp(o.level || 0.3, 0, 1);
      const dur = 0.13 + 0.12 * lvl;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let lp = 0, prev = 0;
      const cutoff = 0.14 + 0.1 * lvl;            // lọc thấp một cực: kéo mạnh thì mở hơn chút
      const phase = Math.random() * 6.2831;
      const f1 = 11 + 9 * lvl, f2 = 31 + 17 * lvl; // tần số rung của nếp vải
      for (let i = 0; i < len; i++) {
        const k = i / len;
        const w = Math.random() * 2 - 1;
        lp += (w - lp) * cutoff;
        const clean = lp - prev * 0.92;            // bỏ thành phần trầm để không nghe "bụp"
        prev = lp;
        const t = k * dur;
        const env = Math.pow(Math.sin(Math.PI * Math.pow(k, 0.85)), 1.4); // vào mềm, ra mềm
        const fl = 0.74 + 0.18 * Math.sin(t * 6.2831 * f1 + phase) + 0.08 * Math.sin(t * 6.2831 * f2 + phase * 1.7);
        d[i] = clean * env * fl;
      }
      const src = ctx.createBufferSource(); src.buffer = buf;
      src.playbackRate.value = 0.92 + Math.random() * 0.16;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900 + 1200 * lvl; bp.Q.value = 0.6;
      const sh = ctx.createBiquadFilter(); sh.type = "lowpass"; sh.frequency.value = 2800 + 1600 * lvl; sh.Q.value = 0.5;
      const ng = ctx.createGain(); ng.gain.value = RUSTLE_GAIN * (0.8 + 0.2 * lvl);
      src.connect(bp); bp.connect(sh); sh.connect(ng); ng.connect(g);
      g.gain.value = 1;
      src.start(t0);
      return;
    }
    if (kind === "tap" || kind === "cloth" || kind === "hair") {
      // Tiếng chạm nhẹ: nhiễu lọc mềm rất ngắn (60–90 ms) cho da / vải / tóc.
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.075));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let lp = 0; const cut = kind === "hair" ? 0.26 : 0.12;
      for (let i = 0; i < len; i++) {
        const k = i / len; lp += ((Math.random() * 2 - 1) - lp) * cut;
        d[i] = lp * Math.sin(Math.PI * k) * (1 - k);
      }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const f = ctx.createBiquadFilter(); f.type = "bandpass";
      f.frequency.value = kind === "hair" ? 3400 : kind === "cloth" ? 1300 : 900; f.Q.value = 0.7;
      const ng = ctx.createGain(); ng.gain.value = (o.level != null ? o.level : 1) * (kind === "hair" ? 0.06 : 0.09);
      src.connect(f); f.connect(ng); ng.connect(g); g.gain.value = 1;
      src.start(t0);
      return;
    }
    if (kind === "drop" || kind === "step") {
      // Tiếng giầy chạm đất: cú trầm ngắn.
      const osc = ctx.createOscillator(), ng = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(kind === "drop" ? 190 : 150, t0);
      osc.frequency.exponentialRampToValueAtTime(55, t0 + 0.12);
      ng.gain.setValueAtTime(0.18, t0); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
      osc.connect(ng); ng.connect(g); g.gain.value = 1; osc.start(t0); osc.stop(t0 + 0.17);
      return;
    }
    if (kind === "hum" || kind === "ui" || kind === "o") {
      // Tiếng phản ứng ngắn tổng hợp bằng sine.
      const seq = kind === "hum" ? [[520, 0, 0.16], [620, 0.14, 0.2]]
        : kind === "ui" ? [[740, 0, 0.09], [560, 0.07, 0.14]]
        : [[440, 0, 0.06], [560, 0.06, 0.16]];
      seq.forEach(([fq, dl, dd]) => {
        const osc = ctx.createOscillator(), ng = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(fq, t0 + dl);
        osc.frequency.linearRampToValueAtTime(fq * 1.12, t0 + dl + dd * 0.4);
        osc.frequency.linearRampToValueAtTime(fq * 0.94, t0 + dl + dd);
        ng.gain.setValueAtTime(0, t0 + dl);
        ng.gain.linearRampToValueAtTime(0.07, t0 + dl + 0.02);
        ng.gain.exponentialRampToValueAtTime(0.001, t0 + dl + dd);
        osc.connect(ng); ng.connect(g); g.gain.value = 1; osc.start(t0 + dl); osc.stop(t0 + dl + dd + 0.02);
      });
      return;
    }
    const tones = {
      hit: [880, 0.06, "sine", 0.12], crit: [1320, 0.12, "triangle", 0.16],
      explode: [140, 0.25, "sawtooth", 0.16], reload: [320, 0.08, "square", 0.05],
      empty: [170, 0.05, "square", 0.05], tear: [420, 0.18, "sawtooth", 0.12], snap: [640, 0.1, "triangle", 0.12],
    };
    const [f, dur, type, vol] = tones[kind] || tones.hit;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, f * (kind === "tear" ? 0.25 : 0.5)), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  /* ---------------- Arona model ---------------- */
  function normalizeArona(root, targetHeight) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    const s = targetHeight / Math.max(0.001, size.y);
    root.scale.setScalar(s);
    root.position.y = -box.min.y * s;
    root.position.x = -(box.min.x + box.max.x) * 0.5 * s;
    root.position.z = -(box.min.z + box.max.z) * 0.5 * s;
    root.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => { if (m) { m.side = THREE.FrontSide; if (m.transparent) { m.depthWrite = false; } } });
      }
    });
    return s;
  }
  function collectAronaBones(root) {
    const out = { hips: null, spine: null, head: null, hair: [], arms: [], halo: null, rest: new Map() };
    root.traverse((o) => {
      if (!o.isBone) return;
      const n = o.name || "";
      out.rest.set(o, { q: o.quaternion.clone(), p: o.position.clone() });
      if (!out.hips && /hips/i.test(n)) out.hips = o;
      if (!out.spine && /spine/i.test(n) && !/twist/i.test(n)) out.spine = o;
      if (!out.head && /head/i.test(n)) out.head = o;
      if (/hair/i.test(n)) out.hair.push(o);
      if (/(upperarm|shoulder|arm)/i.test(n) && out.arms.length < 4) out.arms.push(o);
      if (/halo/i.test(n)) out.halo = o;
    });
    return out;
  }
  /* Ánh sáng mềm kiểu cel + viền sáng cho nhân vật (model gốc là unlit phẳng). */
  const CHAR_VERT = `
    #include <common>
    #include <skinning_pars_vertex>
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main(){
      vUv = uv;
      vec3 transformed = vec3(position);
      vec3 objectNormal = vec3(normal);
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <skinning_vertex>
      vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
      vN = normalize(normalMatrix * objectNormal);
      vV = -mvPosition.xyz;
      gl_Position = projectionMatrix * mvPosition;
    }`;
  const CHAR_FRAG = `
    precision highp float;
    uniform sampler2D uMap;
    uniform float uRim;
    uniform float uSpec;
    uniform vec3 uRimCol;
    uniform vec3 uTint;
    uniform float uAlphaTest;
    uniform float uFace;
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main(){
      vec4 base = texture2D(uMap, vUv);
      if (base.a < uAlphaTest) discard;
      vec3 n = normalize(vN);
      vec3 v = normalize(vV);
      vec3 l = normalize(vec3(0.35, 0.75, 0.55));
      float ndl = dot(n, l) * 0.5 + 0.5;
      // Hai tông mềm kiểu cel: vùng sáng rõ, chuyển tiếp êm.
      float band = smoothstep(0.24, 0.62, ndl);
      float shade = mix(0.64, 1.05, band);
      float fill = 0.5 + 0.5 * dot(n, normalize(vec3(-0.6, 0.25, 0.55)));
      shade += 0.08 * fill;
      vec3 col = base.rgb * shade * uTint;
      // Bóng tối ngả tím mát, sáng nhất mới pha màu ấm.
      vec3 cool = col * vec3(0.88, 0.86, 1.06);
      vec3 warm = col * vec3(1.04, 1.01, 0.97);
      col = mix(cool, warm, clamp(band * 0.75 + fill * 0.25, 0.0, 1.0));
      // Viền sáng mềm (fresnel) + tia sáng chéo.
      float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.3);
      col += uRimCol * fres * uRim * (0.35 + 0.65 * band);
      float spec = pow(clamp(dot(reflect(-l, n), v), 0.0, 1.0), 30.0);
      col += vec3(1.0, 0.96, 0.9) * spec * uSpec * (0.4 + 0.6 * band);
      // Mặt: giảm bóng, giữ da hồng tự nhiên.
      col = mix(col, col * vec3(1.02, 0.995, 0.99), uFace);
      gl_FragColor = vec4(col, base.a);
    }`;
  function stylizeMaterial(m, nodeName) {
    if (!m || !m.map) return m;
    const nm = (m.name || "") + " " + (nodeName || "");
    if (/halo/i.test(nm)) return m;
    const hair = /hair/i.test(nm);
    const face = /face|eye|brow/i.test(nm);
    const sm = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: m.map },
        uRim: { value: hair ? 0.36 : face ? 0.05 : 0.2 },
        uSpec: { value: hair ? 0.45 : face ? 0.03 : 0.16 },
        uRimCol: { value: new THREE.Color(0xc7d8ff) },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uAlphaTest: { value: m.alphaTest || 0 },
        uFace: { value: face ? 1 : 0 },
      },
      vertexShader: CHAR_VERT,
      fragmentShader: CHAR_FRAG,
      skinning: !!m.skinning,
      transparent: !!m.transparent,
      depthWrite: !m.transparent,
      side: THREE.FrontSide,
    });
    // Giữ tên vật liệu gốc: bakeLegGeometry cần tên để nhận ra lưới thân (Skin/Body).
    sm.name = nm;
    return sm;
  }
  function upgradeCharacterLook(root) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if (Array.isArray(o.material)) o.material = o.material.map((m) => stylizeMaterial(m, o.name));
      else o.material = stylizeMaterial(o.material, o.name);
    });
  }
  function makeContactShadow(radius) {
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const x = cv.getContext("2d");
    const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(0.55, "rgba(0,0,0,0.26)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.012;
    m.renderOrder = 1;
    return m;
  }
  function detectFacing(root) {
    const all = [];
    root.traverse((o) => { if (o.isBone) all.push(o); });
    const find = (re) => all.find((b) => re.test(b.name || ""));
    const toes = [find(/^left[ _]toe_|^j_bip_l_toebase/i), find(/^right[ _]toe_|^j_bip_r_toebase/i)].filter(Boolean);
    const feet = [find(/^left[ _]ankle_|^j_bip_l_foot/i), find(/^right[ _]ankle_|^j_bip_r_foot/i)].filter(Boolean);
    if (!toes.length || !feet.length) return 1;
    const z = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).z;
    const tz = toes.reduce((a, b) => a + z(b), 0) / toes.length;
    const fz = feet.reduce((a, b) => a + z(b), 0) / feet.length;
    return tz >= fz ? 1 : -1;
  }
  function loadCharacter(def, heightOverride) {
    return new Promise((resolve) => {
      if (typeof THREE === "undefined" || !THREE.GLTFLoader) return resolve(null);
      new THREE.GLTFLoader().load(def.url, (g) => {
        try {
          const root = g.scene;
          const s = normalizeArona(root, heightOverride || def.height || 3.15);
          const bones = collectAronaBones(root);
          root.updateMatrixWorld(true);
          const facing = detectFacing(root);
          if (facing < 0) { root.rotation.y = Math.PI; root.updateMatrixWorld(true); }
          upgradeCharacterLook(root);
          resolve({ root, scale: s, bones, def, facing });
        } catch (err) { console.error("[a3d] load character", err); resolve(null); }
      }, undefined, (err) => { console.error("[a3d] load character failed", def.url, err); resolve(null); });
    });
  }
  function animateArona(tt, dt) {
    if (!A.arona) return;
    const b = A.arona.bones;
    const rig = A.arona.root;
    // Đặt lại mọi xương về tư thế gốc mỗi khung để bộ phận thở và tương tác chạm không cộng dồn.
    b.rest.forEach((rest, bone) => { bone.quaternion.copy(rest.q); bone.position.copy(rest.p); });
    const apply = (bone, dx, dy, dz) => {
      const rest = b.rest.get(bone);
      if (!rest) return;
      const e = new THREE.Euler(dx, dy, dz);
      bone.quaternion.copy(rest.q).multiply(new THREE.Quaternion().setFromEuler(e));
    };
    if (b.hips) {
      const rest = b.rest.get(b.hips);
      if (rest) {
        b.hips.position.copy(rest.p);
        b.hips.position.x += Math.sin(tt * 0.8) * 0.012;
        b.hips.position.y += Math.sin(tt * 1.9) * 0.006;
        apply(b.hips, 0, Math.sin(tt * 0.8) * 0.045, Math.sin(tt * 1.6) * 0.02);
      }
    }
    if (b.spine) {
      apply(b.spine, Math.sin(tt * 1.15) * 0.025, Math.sin(tt * 0.6) * 0.05, Math.sin(tt * 0.8) * 0.02);
    }
    if (b.head) {
      apply(b.head, 0.03 + Math.sin(tt * 1.4) * 0.035, Math.sin(tt * 0.7 + 0.6) * 0.11, Math.sin(tt * 1.0) * 0.03);
    }
    b.arms.forEach((arm, i) => {
      apply(arm, 0, 0, Math.sin(tt * 1.1 + i * 1.3) * 0.04);
    });
    b.hair.forEach((h, i) => {
      apply(h, Math.sin(tt * 1.7 + i) * 0.03, Math.sin(tt * 1.3 + i * 0.7) * 0.045, 0);
    });
    if (b.halo) {
      const rest = b.rest.get(b.halo);
      if (rest) {
        b.halo.position.copy(rest.p);
        b.halo.position.y += Math.sin(tt * 1.6) * 0.03;
        apply(b.halo, 0, tt * 0.35, Math.sin(tt * 1.2) * 0.08);
      }
    }
    if (A.touch) {
      const add = (bone, x, y, z) => {
        if (!bone || !isFinite(x + y + z)) return;
        bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
      };
      applyTouchRotations(tt, add);
    }
    void rig; void dt;
  }

  /* ---------------- tương tác chạm (touch) ---------------- */
  const TOUCH_HINT = "Chạm: đầu • tóc mái • má • tay • vai • váy • chân • giầy — kéo để nắm";
  function pulseCurve(t, dur) { return t > 0 ? Math.sin(Math.PI * clamp(1 - t / dur, 0, 1)) : 0; }
  function makeTouchState() {
    return {
      bones: null, targets: [], height: 3.15,
      active: null, ray: null,
      pull: { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0 },
      head: { x: 0, y: 0, vx: 0, vy: 0 },
      pat: 0, patTilt: 0, lastRegion: "",
      cheek: { t: 0, side: 0, dur: 0.85 },
      hand: { t: 0, side: 0, dur: 0.9 },
      wave: { t: 0, side: 0, dur: 1.1 },
      shoulder: { t: 0, side: 0, dur: 0.9 },
      leg: { t: 0, side: 0, both: false, dur: 0.6 },
      skirt: { x: 0, z: 0, vx: 0, vz: 0, flare: 0 },
      face: { t: 0, dur: 0.9 },
      hairSpring: new Map(),
      shoes: { mode: "none", off: false, anim: 0, animDir: 0, t: 0, dur: 0.5, landed: false, parts: [], separate: [] },
    };
  }
  function resetTouchState() { if (A.touch) Object.assign(A.touch, makeTouchState()); }
  function touchBoneSide(n) {
    if (/^(left[ _]|l_|j_bip_l_)/i.test(n) || /_L(_|$)/.test(n) || /Left/.test(n)) return 0;
    if (/^(right[ _]|r_|j_bip_r_)/i.test(n) || /_R(_|$)/.test(n) || /Right/.test(n)) return 1;
    return -1;
  }
  function indexTouchBones(root) {
    const TB = { head: null, neck: null, spine: null, chest: null, sh: [null, null], arm: [null, null], elbow: [null, null], wrist: [null, null], fing: [[], []], leg: [null, null], knee: [null, null], ankle: [null, null], toe: [null, null], hair: [], hairFront: [], skirt: [], lids: [[], []], eyeball: [], mouth: [], all: [] };
    root.traverse((o) => {
      if (!o.isBone || !o.name) return;
      const n = o.name;
      TB.all.push(o);
      const side = touchBoneSide(n);
      if (/twist/i.test(n)) return;
      if (/skirt/i.test(n)) { TB.skirt.push(o); return; }
      if (/^hair|^bone0(3[4-9]|[45678]\d)/i.test(n)) {
        TB.hair.push(o);
        if (/^bone03[4-9]|^bone04|^bone05[01]/i.test(n)) TB.hairFront.push(o);
        return;
      }
      if (/shoulder/i.test(n) && side >= 0) { if (!TB.sh[side]) TB.sh[side] = o; return; }
      if (/elbow|lowerarm/i.test(n) && side >= 0) { if (!TB.elbow[side]) TB.elbow[side] = o; return; }
      if (/wrist|hand/i.test(n) && side >= 0) { if (!TB.wrist[side]) TB.wrist[side] = o; return; }
      if (/thumb|finger/i.test(n) && side >= 0) { TB.fing[side].push(o); return; }
      if ((/forearm|upperarm|(^|[ _])arm[_-]?\d*$/i.test(n)) && side >= 0) { if (!TB.arm[side]) TB.arm[side] = o; return; }
      if (/knee|lowerleg/i.test(n) && side >= 0) { if (!TB.knee[side]) TB.knee[side] = o; return; }
      if (/ankle|foot/i.test(n) && side >= 0) { if (!TB.ankle[side]) TB.ankle[side] = o; return; }
      if (/toe/i.test(n) && side >= 0) { if (!TB.toe[side]) TB.toe[side] = o; return; }
      if (/((^|[ _])leg[_-]?\d*$|upperleg)/i.test(n) && side >= 0) { if (!TB.leg[side]) TB.leg[side] = o; return; }
      if (/^eye[LR][ud]\d/i.test(n) && side >= 0) { TB.lids[side].push(o); return; }
      if (/^eye[_-][LR][_-]\d+/i.test(n) && side >= 0) { TB.eyeball.push(o); return; }
      if (/^(upl|upc|upr|downl|downc|downr)[_-]?\d*/i.test(n)) { TB.mouth.push(o); return; }
      if (/(^|[_ ])head[_-]?\d*$/i.test(n)) { if (!TB.head) TB.head = o; return; }
      if (/neck/i.test(n)) { if (!TB.neck) TB.neck = o; return; }
      if (/^spine/i.test(n)) { if (!TB.spine) TB.spine = o; return; }
      if (/chest/i.test(n) && !/upper/i.test(n)) { if (!TB.chest) TB.chest = o; return; }
    });
    return TB;
  }
  /* Tách lưới theo danh sách đỉnh tam giác (mảng phẳng [a,b,c, a,b,c...]). */
  function extractSubGeometry(src, triVerts) {
    const names = Object.keys(src.attributes);
    const remap = new Map(); const idx = [];
    const out = {};
    names.forEach((nm) => { out[nm] = { is: src.attributes[nm].itemSize, data: [] }; });
    for (let k = 0; k < triVerts.length; k++) {
      const vi = triVerts[k];
      let ni = remap.get(vi);
      if (ni === undefined) {
        ni = remap.size; remap.set(vi, ni);
        names.forEach((nm) => {
          const a = src.attributes[nm], is = a.itemSize;
          for (let c = 0; c < is; c++) out[nm].data.push(a.array[vi * is + c]);
        });
      }
      idx.push(ni);
    }
    const g = new THREE.BufferGeometry();
    names.forEach((nm) => g.setAttribute(nm, new THREE.Float32BufferAttribute(out[nm].data, out[nm].is)));
    g.setIndex(idx);
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  /* Bàn chân da tạo từ lưới giầy: thu gọn và vuốt mượt về trục bàn chân (bỏ dáng giầy thô). */
  function makeFootGeometry(shoeGeo) {
    const pos = shoeGeo.attributes.position, nrm = shoeGeo.attributes.normal;
    const n = pos.count;
    let yMin = 1e9, yMax = -1e9, bx = 0, bz = 0;
    for (let i = 0; i < n; i++) { const y = pos.getY(i); if (y < yMin) yMin = y; if (y > yMax) yMax = y; bx += pos.getX(i); bz += pos.getZ(i); }
    bx /= n; bz /= n;
    const span = Math.max(0.001, yMax - yMin);
    // Tâm trục ở mu bàn chân (dưới) và cổ chân (trên).
    const lowY = yMin + span * 0.45, highY = yMax - span * 0.25;
    let lx = 0, lz = 0, lc = 0, hx = 0, hz = 0, hc = 0;
    for (let i = 0; i < n; i++) {
      const y = pos.getY(i), x = pos.getX(i), z = pos.getZ(i);
      if (y <= lowY) { lx += x; lz += z; lc++; }
      if (y >= highY) { hx += x; hz += z; hc++; }
    }
    lx = lc ? lx / lc : bx; lz = lc ? lz / lc : bz;
    hx = hc ? hx / hc : bx; hz = hc ? hz / hc : bz;
    const outP = new Float32Array(n * 3), outN = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = clamp((y - yMin) / span, 0, 1);
      const e = t * t * (3 - 2 * t);
      const ax = lx + (hx - lx) * e, az = lz + (hz - lz) * e;
      const sx = 0.76 - 0.2 * t, sz = 0.93 - 0.16 * t;
      outP[i * 3] = ax + (x - ax) * sx;
      outP[i * 3 + 1] = yMin + (y - yMin) * 0.86;
      outP[i * 3 + 2] = az + (z - az) * sz;
      const nn = new THREE.Vector3().fromBufferAttribute(nrm, i);
      const nl = nn.length() || 1;
      outN[i * 3] = nn.x / nl; outN[i * 3 + 1] = nn.y / nl; outN[i * 3 + 2] = nn.z / nl;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(outP, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(outN, 3));
    g.setAttribute("uv", shoeGeo.attributes.uv.clone());
    g.setAttribute("skinIndex", shoeGeo.attributes.skinIndex.clone());
    g.setAttribute("skinWeight", shoeGeo.attributes.skinWeight.clone());
    g.setIndex(shoeGeo.index.clone());
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  /* Tạo bản sao tĩnh (không xương) của giầy trong không gian nhóm nhân vật để rơi / bay về. */
  function bakeStaticShoe(skinned, shoeMat, group) {
    try {
      skinned.updateMatrixWorld(true);
      if (skinned.skeleton && typeof skinned.skeleton.update === "function") skinned.skeleton.update();
      const g = skinned.geometry;
      const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
      const s = pos.count;
      const out = new Float32Array(s * 3);
      const v = new THREE.Vector3(), w = new THREE.Vector3();
      const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
      for (let i = 0; i < s; i++) {
        v.fromBufferAttribute(pos, i);
        if (typeof skinned.boneTransform === "function") skinned.boneTransform(i, v);
        w.copy(v).applyMatrix4(skinned.matrixWorld).applyMatrix4(inv);
        out[i * 3] = w.x; out[i * 3 + 1] = w.y; out[i * 3 + 2] = w.z;
      }
      const ng = new THREE.BufferGeometry();
      ng.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
      if (nrm) ng.setAttribute("normal", nrm.clone());
      if (uv) ng.setAttribute("uv", uv.clone());
      if (g.index) ng.setIndex(g.index.clone());
      ng.computeBoundingBox(); ng.computeBoundingSphere();
      const bb = ng.boundingBox, c = new THREE.Vector3(), sz = new THREE.Vector3();
      bb.getCenter(c); bb.getSize(sz);
      for (let i = 0; i < s; i++) { out[i * 3] -= c.x; out[i * 3 + 1] -= c.y; out[i * 3 + 2] -= c.z; }
      ng.computeBoundingBox(); ng.computeBoundingSphere();
      const map = shoeMat && shoeMat.uniforms && shoeMat.uniforms.uMap ? shoeMat.uniforms.uMap.value : (shoeMat && shoeMat.map ? shoeMat.map : null);
      const smat = new THREE.MeshStandardMaterial({ map, roughness: 0.72, metalness: 0.05, color: 0xffffff, side: THREE.FrontSide });
      const mesh = new THREE.Mesh(ng, smat);
      mesh.position.copy(c);
      mesh.frustumCulled = false;
      mesh.userData.center = c.clone();
      mesh.userData.size = sz.clone();
      return mesh;
    } catch (err) { console.warn("[a3d] bake shoe", err); return null; }
  }
  function splitAronaShoes(body, m, group) {
    const T = A.touch, geo = body.geometry;
    const pos = geo.attributes.position, sIdx = geo.attributes.skinIndex, sW = geo.attributes.skinWeight;
    if (!sIdx || !sW || !geo.attributes.normal || !geo.attributes.uv) return;
    const bones = body.skeleton.bones;
    const n = pos.count;
    const foot = new Uint8Array(n), sideOf = new Int8Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      let bk = 0;
      for (let k = 1; k < 4; k++) if (attrComp(sW, i, k) > attrComp(sW, i, bk)) bk = k;
      const bi = attrComp(sIdx, i, bk);
      const bn = (bones[bi] && bones[bi].name) || "";
      if (/ankle|toe|foot|toebase/i.test(bn)) {
        foot[i] = 1;
        sideOf[i] = touchBoneSide(bn) === 1 ? 1 : 0;
      }
    }
    const idx = geo.index;
    const triCount = idx ? idx.count / 3 : Math.floor(n / 3);
    const gv = (k) => (idx ? idx.getX(k) : k);
    const bodyTris = [], shoeTris = [[], []];
    for (let t = 0; t < triCount; t++) {
      const a = gv(t * 3), b = gv(t * 3 + 1), c = gv(t * 3 + 2);
      if (foot[a] && foot[b] && foot[c]) {
        const s0 = sideOf[a] === 1 ? 1 : 0;
        shoeTris[s0].push(a, b, c);
      } else bodyTris.push(a, b, c);
    }
    if (shoeTris[0].length + shoeTris[1].length < 30) return;
    const shoeMat = body.material;
    body.geometry = extractSubGeometry(geo, bodyTris);
    const skinTex = new THREE.DataTexture(new Uint8Array([250, 220, 212, 255]), 1, 1, THREE.RGBAFormat);
    skinTex.needsUpdate = true;
    const skinMat = stylizeMaterial({ map: skinTex, name: "Arona_Skin", skinning: true, transparent: false, alphaTest: 0 }, "Arona_Foot");
    if (skinMat && skinMat.uniforms) {
      skinMat.uniforms.uRim.value = 0.08; skinMat.uniforms.uSpec.value = 0.05; skinMat.uniforms.uFace.value = 1;
    }
    const addSkinned = (g, mat, name) => {
      const sm = new THREE.SkinnedMesh(g, mat);
      sm.name = name; sm.frustumCulled = false;
      sm.matrixAutoUpdate = false; sm.matrix.copy(body.matrix);
      body.parent.add(sm);
      sm.bind(body.skeleton, body.bindMatrix);
      return sm;
    };
    for (let s = 0; s < 2; s++) {
      if (!shoeTris[s].length) continue;
      const sg = extractSubGeometry(geo, shoeTris[s]);
      const shoeMesh = addSkinned(sg, shoeMat, "AronaShoe_" + s);
      shoeMesh.visible = true;
      const footMesh = addSkinned(makeFootGeometry(sg), skinMat, "AronaFoot_" + s);
      footMesh.visible = false;
      T.shoes.parts.push({ leg: s, shoeMesh, footMesh, staticMesh: null, shoeMat });
    }
    T.shoes.mode = "split";
    try { geo.dispose(); } catch {}
  }
  function setupTouchCharacter(m) {
    const T = A.touch, root = m.root, group = A.aronaGroup;
    if (!T || !root || !group) return;
    resetTouchState();
    T.bones = indexTouchBones(root);
    T.height = (m.def && m.def.height) || 3.15;
    root.updateMatrixWorld(true);
    group.updateMatrixWorld(true);
    // Tìm lưới giầy riêng (VRM/VRoid: vật liệu tên Shoes).
    const separate = [];
    let body = null, namedBest = -1, anyBest = -1, anyBody = null;
    root.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const nm = mats.map((x) => (x && x.name) || "").join(" ") + " " + (o.name || "");
      if (/halo/i.test(nm)) return;
      if (/shoe|boot|sneaker/i.test(nm)) { separate.push(o); return; }
      if (!o.isSkinnedMesh || !o.geometry || !o.skeleton) return;
      const a = o.geometry.attributes;
      if (!a.position || !a.skinIndex || !a.skinWeight) return;
      if (/hair|face|eye|brow/i.test(nm)) return;
      const cnt = a.position.count;
      if (/(skin|body)/i.test(nm)) { if (cnt > namedBest) { namedBest = cnt; body = o; } }
      else if (cnt > anyBest) { anyBest = cnt; anyBody = o; }
    });
    if (separate.length) {
      T.shoes.mode = "separate";
      T.shoes.separate = separate;
    } else {
      if (!body) body = anyBody;
      if (body) splitAronaShoes(body, m, group);
    }
    T.targets = [];
    root.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const nm = mats.map((x) => (x && x.name) || "").join(" ");
      if (/halo/i.test(nm)) return;
      T.targets.push(o);
    });
  }
  function toggleShoes(force, instant) {
    const T = A.touch, S = T && T.shoes;
    if (!T || !S || S.mode === "none") return;
    const next = force === undefined ? !S.off : !!force;
    if (next === S.off) return;
    S.off = next;
    if (S.mode === "separate") {
      S.separate.forEach((o) => { o.visible = !next; });
      sfx("rustle", { level: 0.3 });
      T.leg.t = 0.44; T.leg.both = true; T.leg.side = 0;
      updateTouchHud();
      return;
    }
    const group = A.aronaGroup;
    if (group) group.updateMatrixWorld(true);
    if (A.arona) A.arona.root.updateMatrixWorld(true);
    if (next) {
      S.parts.forEach((p) => {
        p.shoeMesh.visible = false; p.footMesh.visible = true;
        let sm = p.staticMesh;
        if (!sm && group) { sm = bakeStaticShoe(p.shoeMesh, p.shoeMat, group); if (sm) { group.add(sm); p.staticMesh = sm; } }
        if (!sm) return;
        sm.visible = true;
        const c = sm.userData.center, sz = sm.userData.size;
        const sign = c.x >= 0 ? 1 : -1;
        const halfMin = Math.max(0.03, Math.min(sz.x, sz.y, sz.z) * 0.5);
        p.from = { p: sm.position.clone(), q: sm.quaternion.clone() };
        p.to = {
          p: new THREE.Vector3(c.x + sign * 0.32, 0.03 + halfMin, c.z + 0.15),
          q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, sign * 0.8, sign * 1.3)),
        };
        sm.position.copy(p.from.p); sm.quaternion.copy(p.from.q);
        if (instant) { sm.position.copy(p.to.p); sm.quaternion.copy(p.to.q); }
      });
      if (!instant) {
        S.anim = 1; S.animDir = 1; S.t = 0; S.dur = 0.5; S.landed = false;
        sfx("drop");
        T.leg.t = 0.44; T.leg.both = true; T.leg.side = 0;
      } else S.anim = 0;
    } else {
      S.parts.forEach((p) => {
        p.footMesh.visible = false;
        const sm = p.staticMesh;
        if (!sm) { p.shoeMesh.visible = true; return; }
        p.shoeMesh.visible = false;
        p.from = { p: sm.position.clone(), q: sm.quaternion.clone() };
        p.to = { p: sm.userData.center.clone(), q: new THREE.Quaternion() };
        sm.position.copy(p.from.p); sm.quaternion.copy(p.from.q);
        if (instant) { sm.visible = false; p.shoeMesh.visible = true; p.footMesh.visible = false; }
      });
      if (!instant) {
        S.anim = 1; S.animDir = -1; S.t = 0; S.dur = 0.36; S.landed = false;
        sfx("rustle", { level: 0.35 });
        T.leg.t = 0.4; T.leg.both = true; T.leg.side = 0;
      } else S.anim = 0;
    }
    updateTouchHud();
  }
  function touchShoesTick(dt) {
    if (!A.touch) return;
    const S = A.touch.shoes;
    if (S.mode !== "split" || !S.anim) return;
    S.t += dt;
    if (S.animDir > 0) {
      const k = clamp(S.t / S.dur, 0, 1);
      S.parts.forEach((p) => {
        const sm = p.staticMesh; if (!sm || !p.from || !p.to) return;
        sm.position.x = p.from.p.x + (p.to.p.x - p.from.p.x) * k;
        sm.position.z = p.from.p.z + (p.to.p.z - p.from.p.z) * k;
        sm.position.y = p.from.p.y + (p.to.p.y - p.from.p.y) * (k * k);
        sm.quaternion.copy(p.from.q).slerp(p.to.q, clamp(k * 1.2, 0, 1));
      });
      if (!S.landed && S.t >= S.dur) { S.landed = true; sfx("step"); }
      if (S.landed) {
        const bt = S.t - S.dur;
        const hop = Math.abs(Math.sin(bt * 15)) * 0.05 * Math.exp(-bt * 8);
        S.parts.forEach((p) => { if (p.staticMesh && p.to) p.staticMesh.position.y = p.to.p.y + hop; });
        if (bt > 0.45) S.anim = 0;
      }
    } else {
      const k = clamp(S.t / S.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      S.parts.forEach((p) => {
        const sm = p.staticMesh; if (!sm || !p.from || !p.to) return;
        sm.position.lerpVectors(p.from.p, p.to.p, e);
        sm.quaternion.copy(p.from.q).slerp(p.to.q, e);
      });
      if (k >= 1) {
        S.parts.forEach((p) => {
          if (p.staticMesh) p.staticMesh.visible = false;
          p.shoeMesh.visible = true; p.footMesh.visible = false;
        });
        S.anim = 0;
      }
    }
  }
  function classifyHeadHit(hit) {
    const T = A.touch, B = T && T.bones;
    if (!B || !B.head || !A.aronaGroup) return "daut";
    const hp = new THREE.Vector3().setFromMatrixPosition(B.head.matrixWorld);
    const lp = A.aronaGroup.worldToLocal(hit.point.clone());
    const hpL = A.aronaGroup.worldToLocal(hp.clone());
    const H = T.height || 3.15;
    const above = (lp.y - hpL.y) / Math.max(0.05, H - hpL.y);
    const dx = lp.x - hpL.x;
    if (above > 0.66) return "daut";
    if (Math.abs(dx) > 0.045 * H) return "ma";
    if (above > 0.42 && Math.abs(dx) > 0.02 * H) return "ma";
    return "daut";
  }
  function classifyTouch(bn, bone, hit, obj) {
    const n = bn || "";
    const mats = obj ? (Array.isArray(obj.material) ? obj.material : [obj.material]).map((x) => (x && x.name) || "").join(" ") : "";
    if (/skirt/i.test(n) || /skirt/i.test(mats)) return "vay";
    if (/ankle|toe|foot|toebase/i.test(n)) return A.touch.shoes.mode !== "none" ? "giay" : "chan";
    if (/knee|leg|thigh|calf|lowerleg|upperleg/i.test(n)) return "chan";
    if (/shoulder/i.test(n)) return "vai";
    if (/wrist|hand|finger|thumb/i.test(n)) return "tay";
    if (/elbow|forearm|(^|[ _])(arm|upperarm)/i.test(n) && !/twist/i.test(n)) return "tay";
    if (/hair|^bone0(3[4-9]|[45678]\d)/i.test(n) || /hair/i.test(mats)) return "maitoc";
    if (/head|neck|eye|brow|face|mouth|teeth|up[lcrd]|down[lcrd]|holo|bone00|point0/i.test(n) || /face|eye|brow/i.test(mats)) return classifyHeadHit(hit);
    return "";
  }
  function touchPick(e) {
    const T = A.touch, c = A.canvas;
    if (!T || !A.arona || !A.camera || !c || !T.targets.length) return null;
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    if (!T.ray) T.ray = new THREE.Raycaster();
    T.ray.setFromCamera(ndc, A.camera);
    A.arona.root.updateMatrixWorld(true);
    const hits = T.ray.intersectObjects(T.targets, false);
    for (let hi = 0; hi < hits.length; hi++) {
      const hit = hits[hi];
      if (!hit.face || !hit.object.visible) continue;
      let vis = true, p = hit.object;
      while (p && p !== A.aronaGroup) { if (p.visible === false) { vis = false; break; } p = p.parent; }
      if (!vis) continue;
      const o = hit.object, geo = o.geometry;
      const tri = [hit.face.a, hit.face.b, hit.face.c];
      let bone = null, bn = "";
      const sI = geo.attributes.skinIndex, sW = geo.attributes.skinWeight, sk = o.skeleton;
      if (sI && sW && sk && sk.bones) {
        const totals = new Map();
        for (let t = 0; t < 3; t++) {
          const vi = tri[t];
          for (let k = 0; k < 4; k++) {
            const w = attrComp(sW, vi, k);
            if (w > 0.0001) {
              const bi = attrComp(sI, vi, k);
              totals.set(bi, (totals.get(bi) || 0) + w);
            }
          }
        }
        let bestBi = -1, bw = -1;
        totals.forEach((w, bi) => { if (w > bw) { bw = w; bestBi = bi; } });
        if (bestBi >= 0) bone = sk.bones[bestBi] || null;
        bn = (bone && bone.name) || "";
      }
      const vung = classifyTouch(bn, bone, hit, o);
      if (vung) return { vung, bone, side: touchBoneSide(bn), point: hit.point.clone(), object: o };
    }
    return null;
  }
  function hairImpulse(bone, ivx, ivy) {
    const T = A.touch, B = T && T.bones;
    if (!B) return;
    const list = [];
    if (bone) {
      list.push(bone);
      if (typeof bone.traverse === "function") bone.traverse((o) => { if (o.isBone && o !== bone && /hair|^bone0/i.test(o.name || "")) list.push(o); });
    }
    if (!list.length) B.hair.forEach((b) => list.push(b));
    list.forEach((b) => {
      let s = T.hairSpring.get(b);
      if (!s) { s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }; T.hairSpring.set(b, s); }
      const ph = 0.45 + Math.random() * 0.55;
      s.vx += ivx * ph; s.vy += ivy * ph; s.vz += (Math.random() - 0.5) * 1.5;
    });
  }
  function touchTrigger(vung, pick) {
    const T = A.touch, B = T && T.bones;
    if (!T || !B) return;
    T.lastRegion = vung;
    if (vung === "giay") { toggleShoes(); sfx("tap"); return; }
    if (vung === "daut") {
      T.pat = 0.9; T.face.t = 0.9; T.face.dur = 0.9;
      let dir = 0;
      if (B.head && pick && pick.point) {
        const hp = new THREE.Vector3().setFromMatrixPosition(B.head.matrixWorld);
        const lp = A.aronaGroup ? A.aronaGroup.worldToLocal(pick.point.clone()) : pick.point;
        const hpl = A.aronaGroup ? A.aronaGroup.worldToLocal(hp) : hp;
        dir = clamp((lp.x - hpl.x) * 2.2, -1, 1);
      }
      T.head.vy += dir * 1.8; T.head.y += dir * 0.1;
      T.patTilt = dir * 0.1;
      sfx("hum");
      return;
    }
    if (vung === "ma") {
      const side = pick && pick.side >= 0 ? pick.side : 0;
      T.cheek.t = 0.85; T.cheek.dur = 0.85; T.cheek.side = side;
      T.face.t = 0.85; T.face.dur = 0.85;
      sfx("ui");
      return;
    }
    if (vung === "tay") {
      const side = pick && pick.side >= 0 ? pick.side : 0;
      T.hand.t = 0.9; T.hand.side = side;
      sfx("tap");
      return;
    }
    if (vung === "vai") {
      const side = pick && pick.side >= 0 ? pick.side : 0;
      T.shoulder.t = 0.9; T.shoulder.side = side;
      sfx("o"); sfx("cloth", { level: 0.2 });
      return;
    }
    if (vung === "vay") {
      const side = pick && pick.side === 1 ? 1 : 0;
      T.skirt.vx += 3.2; T.skirt.vz += (side ? 1 : -1) * 0.8;
      T.skirt.flare = Math.min(1.2, T.skirt.flare + 0.7);
      sfx("cloth", { level: 0.35 });
      return;
    }
    if (vung === "chan") {
      T.leg.t = 0.6; T.leg.both = false; T.leg.side = pick && pick.side === 1 ? 1 : 0;
      sfx("cloth", { level: 0.25 });
      return;
    }
    if (vung === "maitoc") {
      hairImpulse(pick ? pick.bone : null, (Math.random() - 0.5) * 6, 2.4);
      sfx("hair");
      return;
    }
  }
  function touchAction(vung) {
    const T = A.touch;
    if (!T) return;
    if (vung === "giay") { toggleShoes(); return; }
    if (vung === "tay") { T.wave.t = 1.1; T.wave.side = 0; T.hand.t = 0.9; T.hand.side = 0; sfx("tap"); return; }
    if (vung === "vai") { T.shoulder.t = 0.9; T.shoulder.side = 0; sfx("o"); sfx("cloth", { level: 0.2 }); return; }
    if (vung === "vay") { T.skirt.vx += 3.4; T.skirt.flare = Math.min(1.2, T.skirt.flare + 0.8); sfx("cloth", { level: 0.35 }); return; }
    if (vung === "chan") { T.leg.t = 0.6; T.leg.both = false; T.leg.side = 0; sfx("cloth", { level: 0.25 }); return; }
    if (vung === "maitoc") { hairImpulse(null, 5, 2); sfx("hair"); return; }
    touchTrigger(vung, { side: 0, bone: null, point: null });
  }
  function touchDown(pick, e) {
    const T = A.touch;
    if (!T) return;
    T.active = { vung: pick.vung, bone: pick.bone, side: pick.side, x0: e.clientX, y0: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: 0 };
    T.pull.tx = 0; T.pull.ty = 0;
    touchTrigger(pick.vung, pick);
  }
  function touchMove(e) {
    const T = A.touch, act = T && T.active;
    if (!act) return;
    const dx = e.clientX - act.lastX, dy = e.clientY - act.lastY;
    act.lastX = e.clientX; act.lastY = e.clientY;
    act.moved += Math.abs(dx) + Math.abs(dy);
    const H = (A.host && A.host.clientHeight) || 500;
    if (act.vung === "ma" || act.vung === "tay" || act.vung === "chan" || act.vung === "vai") {
      T.pull.tx = clamp(T.pull.tx + dx / (H * 0.55), -1, 1);
      T.pull.ty = clamp(T.pull.ty + dy / (H * 0.55), -1, 1);
    } else if (act.vung === "daut") {
      T.head.vx += dx * 0.9; T.head.vy += dy * 0.9;
      T.pull.tx = clamp(T.pull.tx + dx / (H * 0.6), -1, 1);
    } else if (act.vung === "maitoc") {
      if (Math.abs(dx) + Math.abs(dy) > 1) hairImpulse(act.bone, dx * 0.45, dy * 0.45);
    } else if (act.vung === "vay") {
      T.skirt.vx += dx * 0.06; T.skirt.vz += dy * 0.05;
    }
  }
  function touchUp() {
    const T = A.touch;
    if (!T) return;
    T.active = null; T.pull.tx = 0; T.pull.ty = 0;
  }
  function updateTouch(dt, tt) {
    const T = A.touch;
    if (!T) return;
    touchShoesTick(dt);
    if (!T.bones) return;
    const P = T.pull;
    P.vx += ((P.tx - P.x) * 90 - P.vx * 12) * dt; P.x += P.vx * dt;
    P.vy += ((P.ty - P.y) * 90 - P.vy * 12) * dt; P.y += P.vy * dt;
    const H = T.head;
    const htx = P.x * 0.26, hty = -P.y * 0.16;
    H.vx += ((htx - H.x) * 120 - H.vx * 12) * dt; H.x += H.vx * dt;
    H.vy += ((hty - H.y) * 120 - H.vy * 12) * dt; H.y += H.vy * dt;
    if (T.pat > 0) T.pat = Math.max(0, T.pat - dt);
    if (T.cheek.t > 0) T.cheek.t = Math.max(0, T.cheek.t - dt);
    if (T.hand.t > 0) T.hand.t = Math.max(0, T.hand.t - dt);
    if (T.wave.t > 0) T.wave.t = Math.max(0, T.wave.t - dt);
    if (T.shoulder.t > 0) T.shoulder.t = Math.max(0, T.shoulder.t - dt);
    if (T.leg.t > 0) T.leg.t = Math.max(0, T.leg.t - dt);
    if (T.face.t > 0) T.face.t = Math.max(0, T.face.t - dt);
    const S = T.skirt;
    S.vx += ((-S.x) * 70 - S.vx * 6.5) * dt; S.x += S.vx * dt;
    S.vz += ((-S.z) * 70 - S.vz * 6.5) * dt; S.z += S.vz * dt;
    if (S.flare > 0) S.flare = Math.max(0, S.flare - dt * 2.2);
    T.hairSpring.forEach((s) => {
      s.vx += ((-s.x) * 85 - s.vx * 5.5) * dt; s.x += s.vx * dt;
      s.vy += ((-s.y) * 85 - s.vy * 5.5) * dt; s.y += s.vy * dt;
      s.vz += ((-s.z) * 85 - s.vz * 5.5) * dt; s.z += s.vz * dt;
    });
    void tt;
  }
  function applyTouchRotations(tt, add) {
    const T = A.touch, B = T && T.bones;
    if (!B) return;
    const P = T.pull, H = T.head;
    const pat = pulseCurve(T.pat, 0.9);
    const sh = pulseCurve(T.shoulder.t, T.shoulder.dur);
    const ss = T.shoulder.side === 1 ? 1 : 0;
    if (B.head) {
      const yawLook = sh > 0 ? (ss === 0 ? 1 : -1) * 0.2 * sh : 0;
      add(B.head, -0.1 * pat + H.y * 0.9, -H.x * 1.1 + yawLook, H.x * 0.8 + T.patTilt * pat);
    }
    if (B.neck) add(B.neck, -0.04 * pat, -H.x * 0.25, T.patTilt * pat * 0.4);
    const ch = pulseCurve(T.cheek.t, T.cheek.dur);
    if (ch > 0) {
      const cs = T.cheek.side === 1 ? 1 : 0;
      B.lids[cs].forEach((b) => add(b, 0.1 * ch, 0, 0));
      if (B.head) add(B.head, 0, 0, (cs === 1 ? -1 : 1) * 0.08 * ch);
    }
    const sm = Math.max(pat * 0.9, ch * 0.7);
    if (sm > 0) {
      B.mouth.forEach((b) => {
        const n = b.name || "";
        if (/^up/i.test(n)) add(b, 0.07 * sm, 0, 0);
        else if (/^down/i.test(n)) add(b, -0.05 * sm, 0, 0);
      });
      if (pat > 0.02) B.lids.forEach((arr) => arr.forEach((b) => add(b, 0.08 * pat, 0, 0)));
    }
    if (B.sh[ss]) add(B.sh[ss], 0, 0, (ss === 0 ? 1 : -1) * 0.22 * sh);
    if (B.spine) add(B.spine, 0, (ss === 0 ? -1 : 1) * 0.14 * sh, (ss === 0 ? -1 : 1) * 0.05 * sh);
    const hd = pulseCurve(T.hand.t, T.hand.dur), hs = T.hand.side === 1 ? 1 : 0;
    const wv = pulseCurve(T.wave.t, T.wave.dur), ws = T.wave.side === 1 ? 1 : 0;
    [0, 1].forEach((s) => {
      const sign = s === 0 ? 1 : -1;
      let ax = 0, ay = 0, az = 0, ex = 0;
      if (s === hs && hd > 0) { az += sign * 0.16 * hd; ay += sign * 0.05 * hd; }
      if (s === ws && wv > 0) {
        const osc = Math.sin(tt * 13) * wv;
        az += sign * (0.35 * wv + 0.22 * osc); ex += sign * 0.25 * wv;
      }
      if (T.active && T.active.vung === "tay" && s === (T.active.side === 1 ? 1 : 0)) {
        az += sign * 0.34 * P.x; ay += 0.28 * P.y; ax += 0.18 * P.y;
      }
      if (B.arm[s]) add(B.arm[s], ax, ay, az);
      if (B.elbow[s]) add(B.elbow[s], ex, 0, az * 0.5);
      if (s === hs && hd > 0) B.fing[s].forEach((b, i) => add(b, 0.12 * hd * (0.6 + 0.2 * (i % 3)), 0, 0));
    });
    const lg = pulseCurve(T.leg.t, T.leg.both ? 0.44 : 0.6);
    [0, 1].forEach((s) => {
      let kx = 0, lx = 0;
      if (lg > 0 && (T.leg.both || s === (T.leg.side === 1 ? 1 : 0))) { kx -= 0.26 * lg; lx -= 0.1 * lg; }
      if (T.active && T.active.vung === "chan" && s === (T.active.side === 1 ? 1 : 0)) { lx -= 0.16 * P.x; kx -= 0.2 * P.x; }
      if (B.leg[s]) add(B.leg[s], lx, 0, 0);
      if (B.knee[s]) add(B.knee[s], kx, 0, 0);
    });
    const SK = T.skirt;
    if (B.skirt.length) {
      B.skirt.forEach((b, i) => {
        const n = b.name || "";
        const rock = Math.sin(tt * 2.1 + i * 0.7) * 0.012;
        let fx = -SK.z * 0.55 - SK.flare * 0.22;
        let fz = SK.x * 0.5 + rock;
        if (/back/i.test(n)) fx = SK.z * 0.55 + SK.flare * 0.24;
        add(b, fx, 0, fz * 0.55);
      });
    }
    if (B.hair.length) {
      T.hairSpring.forEach((s, b) => {
        const front = B.hairFront.indexOf(b) >= 0 ? 1 : 0.55;
        add(b, s.y * 0.8 * front, s.x * 0.7 * front, s.z * 0.5 * front);
      });
    }
  }
  function updateTouchHud() {
    const T = A.touch, el = $("#a3d-panel");
    if (!T || !el || A.mode !== "touch") return;
    const B = T.bones || {};
    const S = T.shoes;
    const has = (cond, html) => (cond ? html : "");
    const shoesBtn = S.mode && S.mode !== "none" ? `<button class="a3d-btn primary" data-touch="giay">${S.off ? "Đi giầy lại" : "Tháo giầy"}</button>` : "";
    setPanel(`
      <div class="a3d-card">
        <b>Tương tác nhân vật</b>
        <p class="a3d-note">Chạm trực tiếp lên nhân vật, hoặc bấm nút thao tác nhanh:</p>
        <div class="a3d-row" style="margin-top:6px;justify-content:flex-start">
          ${shoesBtn}
          ${has(!!B.head, '<button class="a3d-btn" data-touch="daut">Xoa đầu</button><button class="a3d-btn" data-touch="ma">Véo má</button>')}
          ${has(B.hair && B.hair.length, '<button class="a3d-btn" data-touch="maitoc">Vuốt tóc mái</button>')}
          ${has(B.arm && (B.arm[0] || B.arm[1]), '<button class="a3d-btn" data-touch="tay">Vẫy tay</button>')}
          ${has(B.sh && (B.sh[0] || B.sh[1]), '<button class="a3d-btn" data-touch="vai">Chọc vai</button>')}
          ${has(B.skirt && B.skirt.length, '<button class="a3d-btn" data-touch="vay">Vung váy</button>')}
          ${has(B.leg && (B.leg[0] || B.leg[1]), '<button class="a3d-btn" data-touch="chan">Co chân</button>')}
        </div>
        <p class="a3d-note">Kéo má, tay, chân, tóc, váy để nắm theo con trỏ; thả ra lò xo trả về. Kéo ra ngoài nhân vật để xoay camera.</p>
      </div>`);
    el.querySelectorAll("[data-touch]").forEach((b) => {
      b.onclick = () => { sfx("click"); touchAction(b.dataset.touch); };
    });
  }

  /* ---------------- stocking (Xé tất) ---------------- */
  // 7 kiểu tất: nhuộm (dye), ren (trim), độ dày (density), độ bóng (gloss),
  // độ co giãn (elastic: càng lớn càng khó rách), cỡ vết rách (tearScale), hoa văn (pattern), cổ tất (cuff).
  const STOCK_STYLES = [
    { id: "sheer", name: "Đen mỏng", pattern: 0, cuff: 0, dye: 0x09080f, trim: 0x9fb6ff, density: 0.56, gloss: 0.75, elastic: 0.72, tearScale: 1.15, tint: "#221f2b" },
    { id: "opaque", name: "Đen dày", pattern: 0, cuff: 0, dye: 0x07070c, trim: 0x8d86b8, density: 0.94, gloss: 0.35, elastic: 1.05, tearScale: 0.9, tint: "#14131a" },
    { id: "net", name: "Lưới cá", pattern: 1, cuff: 0, dye: 0x12121b, trim: 0xd6c8ff, density: 0.85, gloss: 0.45, elastic: 1.0, tearScale: 0.9, net: true, tint: "#14141c" },
    { id: "lace", name: "Trắng ren", pattern: 0, cuff: 1, dye: 0xeeeef6, trim: 0xffffff, density: 0.84, gloss: 0.35, elastic: 0.95, tearScale: 0.95, tint: "#f4f2fa" },
    { id: "stripe", name: "Sọc đôi", pattern: 2, cuff: 0, dye: 0x14131c, trim: 0xf4f2ff, density: 0.55, gloss: 0.5, elastic: 0.8, tearScale: 1.05, tint: "#1c1a26" },
    { id: "dots", name: "Chấm bi", pattern: 3, cuff: 0, dye: 0x16141e, trim: 0xffd0e6, density: 0.55, gloss: 0.5, elastic: 0.8, tearScale: 1.05, tint: "#221f2c" },
    { id: "nude", name: "Da mỏng", pattern: 0, cuff: 0, dye: 0xc08a76, trim: 0xffe3d2, density: 0.17, gloss: 0.4, elastic: 0.62, tearScale: 1.25, tint: "#d7a58f" },
  ];
  function curStockStyle() { return STOCK_STYLES[A.stock.style] || STOCK_STYLES[0]; }
  const STOCK_VERT = `
    #include <common>
    #include <skinning_pars_vertex>
    uniform float uPinchU;
    uniform float uPinchV;
    uniform float uPinchAmt;
    uniform vec3 uPull;
    varying vec2 vUv;
    varying vec3 vNormal;
    varying vec3 vViewPos;
    void main(){
      vUv = uv;
      // Biến dạng theo xương chân (SkinnedMesh): tất bám đúng tư thế đang đứng, không lệch khỏi da.
      vec3 transformed = vec3( position );
      vec3 objectNormal = vec3( normal );
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <skinning_vertex>
      vec3 p = transformed;
      vec3 n = normalize(objectNormal);
      // Kéo giãn theo toạ độ uv của tất: dphi vòng quanh chân, dy dọc theo chân.
      float dphi = vUv.x - uPinchU;
      dphi -= floor(dphi + 0.5);
      float dx = dphi * 0.16;
      float dy = (vUv.y - uPinchV) * 1.56;
      float w = exp(-(dx * dx + dy * dy) / 0.0018);
      p += n * (w * uPinchAmt * 0.05) + uPull * (w * uPinchAmt);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vNormal = normalize(normalMatrix * n);
      vViewPos = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`;
  const STOCK_FRAG = `
    precision highp float;
    uniform float uTime;
    uniform sampler2D uDamage;
    uniform float uPattern;
    uniform float uDensity;
    uniform float uGloss;
    uniform float uCuff;
    uniform float uHem;
    uniform vec3 uDye;
    uniform vec3 uTrim;
    uniform vec3 uLight;
    varying vec2 vUv;
    varying vec3 vNormal;
    varying vec3 vViewPos;
    const float C = ${C.toFixed(1)};
    const float H = ${H.toFixed(1)};
    void main(){
      // Cổ tất bị kéo tụt xuống: cắt phần vải phía trên mép mới.
      float top = 1.0 - uHem * 0.42;
      if (vUv.y > top + 0.003) discard;
      vec2 chart = vec2(vUv.x * C, vUv.y * H);
      vec3 n = normalize(vNormal);
      vec3 v = normalize(vViewPos);
      vec3 l = normalize(uLight);
      float ndl = clamp(dot(n, l) * 0.5 + 0.5, 0.0, 1.0);
      float diff = 0.40 + 0.60 * ndl;
      float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 1.5);
      float rimF = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.4);
      float spec = pow(clamp(dot(reflect(-l, n), v), 0.0, 1.0), 18.0);
      // sợi dệt dọc + ngang + hạt vải li ti
      float rib = 0.5 + 0.5 * sin(vUv.x * 6.2831 * 110.0);
      float ribV = 0.5 + 0.5 * sin(vUv.y * H * 6.2831 * 2.6);
      float grain = 0.94 + 0.06 * sin(vUv.x * 610.0 + sin(vUv.y * 780.0) * 2.0);
      // tất lụa thật: nhìn thẳng thì mỏng (thấy da), nhìn nghiêng thì đậm dần; đùi đậm hơn cổ chân
      float thick = mix(0.84, 1.14, smoothstep(0.04, 0.78, vUv.y));
      float alpha = clamp(uDensity * thick + (1.0 - uDensity) * 0.6 * fres, 0.08, 1.0);
      vec3 fabric = uDye * diff * mix(0.86, 1.04, rib * 0.7 + ribV * 0.3) * grain;
      vec3 sheenCol = mix(vec3(1.0), uTrim, 0.3);
      fabric += sheenCol * (rimF * 0.16 + spec * (0.35 + 0.75 * uGloss));
      float openAmt = 0.0;
      // hoa văn theo kiểu tất
      if (uPattern > 0.5 && uPattern < 1.5) {
        // lưới cá: sợi chéo, khe hở là da
        float l1 = abs(fract((chart.x + chart.y) / 1.05) - 0.5);
        float l2 = abs(fract((chart.x - chart.y) / 1.05) - 0.5);
        float strand = 1.0 - smoothstep(0.055, 0.11, min(l1, l2));
        openAmt = max(openAmt, 1.0 - strand);
        fabric *= 0.88 + 0.22 * strand;
      } else if (uPattern > 1.5 && uPattern < 2.5) {
        // sọc đôi chạy dọc trước và sau chân (u = 0.5 là mặt trước, u = 0 là mặt sau)
        float d1 = abs(fract(vUv.x - 0.44 + 0.5) - 0.5);
        float d2 = abs(fract(vUv.x - 0.56 + 0.5) - 0.5);
        float d3 = abs(fract(vUv.x - 0.94 + 0.5) - 0.5);
        float d4 = abs(fract(vUv.x - 0.06 + 0.5) - 0.5);
        float band = 1.0 - smoothstep(0.028, 0.04, min(min(d1, d2), min(d3, d4)));
        fabric = mix(fabric, uTrim * (0.55 + 0.45 * diff), band * 0.92);
        alpha = mix(alpha, min(1.0, alpha + 0.35), band);
      } else if (uPattern > 2.5) {
        // chấm bi
        vec2 g = vec2(fract(vUv.x * 14.0 + 0.5) - 0.5, fract(vUv.y * 20.0 + 0.5) - 0.5);
        float dd = length(g * vec2(1.0, 0.72));
        float dot1 = 1.0 - smoothstep(0.19, 0.27, dd);
        fabric = mix(fabric, uTrim * (0.6 + 0.4 * diff), dot1 * 0.9);
        alpha = mix(alpha, min(1.0, alpha + 0.3), dot1);
      }
      // cổ tất: viền chun hoặc ren (răng cưa) ở mép trên
      float cy = top - vUv.y;
      // Dải chun ôm sát đùi kiểu tất cao thật: dày hơn, gân dệt dọc + ngang và đường may mảnh dưới mép.
      float bandW = 0.075;
      float thighBand = 1.0 - smoothstep(bandW - 0.014, bandW, cy);
      float bandEdge = smoothstep(bandW - 0.008, bandW, cy) * (1.0 - smoothstep(bandW, bandW + 0.007, cy));
      float bandRib = 0.5 + 0.5 * sin(cy * 230.0);
      float bandKnit = 0.5 + 0.5 * sin(vUv.x * 6.2831 * 120.0);
      float bandShade = 0.72 + 0.34 * bandRib * (0.55 + 0.45 * bandKnit);
      fabric = mix(fabric, uDye * bandShade * mix(0.78, 1.12, diff), thighBand);
      fabric += sheenCol * thighBand * (0.04 + 0.07 * bandRib) * (0.35 + 0.65 * diff);
      fabric *= 1.0 - 0.3 * bandEdge;
      alpha = mix(alpha, clamp(alpha + 0.55, 0.84, 1.0), thighBand);
      alpha = mix(alpha, 1.0, bandEdge * 0.7);
      if (uCuff > 0.5) {
        float sc = abs(fract(vUv.x * 14.0) - 0.5) * 2.0;
        float edge = 0.034 + 0.02 * (1.0 - sc);
        float lace = 1.0 - smoothstep(edge - 0.006, edge, cy);
        float holes = smoothstep(0.30, 0.45, abs(fract(vUv.x * 28.0 + 0.5) - 0.5)) * smoothstep(0.004, 0.012, cy) * (1.0 - smoothstep(edge - 0.014, edge - 0.006, cy));
        fabric = mix(fabric, uTrim * (0.62 + 0.38 * diff), lace * 0.92);
        alpha = mix(alpha, 1.0, lace);
        alpha *= 1.0 - holes * 0.85;
      } else {
        float band = 1.0 - smoothstep(0.026, 0.034, cy);
        fabric *= 1.0 - 0.22 * band;
        alpha = mix(alpha, min(1.0, alpha + 0.5), band);
      }
      // nếp gấp khi cổ tất bị kéo tụt
      if (uHem > 0.001) {
        float fb = smoothstep(top - 0.11, top - 0.005, vUv.y);
        float wav = 0.5 + 0.5 * sin((vUv.y - top) * 150.0 + sin(vUv.x * 28.0) * 1.6);
        fabric *= 1.0 - 0.26 * fb * (0.45 + 0.55 * wav);
        alpha = mix(alpha, min(1.0, alpha + 0.3), fb);
      }
      // Atlas vết rách port từ LcL-SilkAndShade (StockingDamage.cs):
      // R = lỗ thủng, G = viền nén, B = sợi ngang còn sót, A = áp lực vải.
      // Atlas tính theo mét vải (y = vUv.y * 42cm) đúng như StockingDamage.cs gốc.
      vec4 dmg = texture2D(uDamage, vec2(vUv.x, vUv.y * (H / 100.0)));
      float miss = smoothstep(0.35, 0.62, dmg.r);
      float edgeIn = smoothstep(0.30, 0.46, dmg.r) * (1.0 - miss);
      float rim = dmg.g * (1.0 - miss);
      float thread = dmg.b * (1.0 - miss);
      float pressure = dmg.a;
      float groove = smoothstep(0.22, 0.4, pressure) * (1.0 - smoothstep(0.46, 0.66, pressure));
      float dome = smoothstep(0.5, 0.95, pressure);
      fabric *= 1.0 - 0.4 * groove;
      fabric += mix(uTrim, vec3(1.0), 0.35) * dome * 0.14;
      openAmt = max(openAmt, miss);
      vec3 col = fabric * (1.0 - 0.25 * edgeIn);
      col = mix(col, mix(uTrim, vec3(1.0), 0.45), thread * 0.85);
      col = mix(col, mix(fabric, vec3(1.0), 0.55), rim * 0.6);
      alpha *= (1.0 - openAmt);
      if (alpha < 0.05) discard;
      gl_FragColor = vec4(col, alpha);
    }`;

  /* Tất mặc trên chân Arona: cắt lưới chân từ thân model (SkinnedMesh) theo xương chân,
   * rồi đắp tất lên đó. Lưới tĩnh trùng tư thế nghỉ vì chân Arona không cử động. */
  function bakeLegGeometry(root) {
    root.updateMatrixWorld(true);
    // Ưu tiên lưới có tên skin/body; model shadeless (Arona) không đặt tên vật liệu → lấy lưới da lớn nhất,
    // bỏ qua tóc / mặt / mắt / hào quang.
    let body = null, best = -1, named = null, namedBest = -1;
    root.traverse((o) => {
      if (!o.isSkinnedMesh || !o.material) return;
      const geo0 = o.geometry;
      if (!geo0 || !geo0.attributes.position || !geo0.attributes.skinIndex || !geo0.attributes.skinWeight) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const nm = mats.map((m) => (m && m.name) || "").join(" ") + " " + (o.name || "");
      if (/halo|hair|face|eye|brow/i.test(nm)) return;
      const n = geo0.attributes.position.count;
      if (/(skin|body)/i.test(nm)) { if (n > namedBest) { namedBest = n; named = o; } }
      else if (n > best) { best = n; body = o; }
    });
    body = named || body;
    if (!body) return null;
    const geo = body.geometry;
    const pos = geo.attributes.position, nrm = geo.attributes.normal;
    const sIdx = geo.attributes.skinIndex, sW = geo.attributes.skinWeight;
    const bones = body.skeleton.bones;
    const mw = body.matrixWorld.clone();
    const invMw = mw.clone().invert();
    const boneName = (bi) => (bones[bi] && bones[bi].name) || "";
    const findBone = (re) => bones.find((b) => re.test(b.name || ""));
    const hipL = findBone(/^left[ _]leg_|^j_bip_l_upperleg/i), ankleL = findBone(/^left[ _]ankle_|^j_bip_l_foot/i), kneeL = findBone(/^left[ _]knee_|^j_bip_l_lowerleg/i);
    const hipR = findBone(/^right[ _]leg_|^j_bip_r_upperleg/i), ankleR = findBone(/^right[ _]ankle_|^j_bip_r_foot/i), kneeR = findBone(/^right[ _]knee_|^j_bip_r_lowerleg/i);
    if (!hipL || !ankleL || !hipR || !ankleR) return null;
    const wp = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    const hips = [wp(hipL), wp(hipR)], ankles = [wp(ankleL), wp(ankleR)];
    const knees = [kneeL ? wp(kneeL) : null, kneeR ? wp(kneeR) : null];
    // Chỉ lấy vải từ đùi xuống hết mắt cá, KHÔNG lấy bàn chân / ngón chân: nếu lấy cả bàn chân
    // thì tất sẽ trùm lên giầy và che mất giầy.
    const isLegBone = /^(left|right)[ _](leg|knee)_|^[lr]_(thigh|calf)_twist|^j_bip_[lr]_(upperleg|lowerleg)$/i;
    const vCount = pos.count;
    const P = new Array(vCount), LP = new Array(vCount), LN = new Array(vCount), legOf = new Int8Array(vCount).fill(-1);
    const v = new THREE.Vector3();
    for (let i = 0; i < vCount; i++) {
      LP[i] = new THREE.Vector3().fromBufferAttribute(pos, i);
      LN[i] = new THREE.Vector3().fromBufferAttribute(nrm, i).normalize();
      P[i] = LP[i].clone().applyMatrix4(mw);
      let bk = 0;
      for (let k = 1; k < 4; k++) if (attrComp(sW, i, k) > attrComp(sW, i, bk)) bk = k;
      const bn = boneName(attrComp(sIdx, i, bk));
      if (isLegBone.test(bn)) legOf[i] = /^(left[ _]|l_|j_bip_l_)/i.test(bn) ? 0 : 1;
    }
    const out = [];
    for (let leg = 0; leg < 2; leg++) {
      let yMin = 1e9, yMaxAll = -1e9;
      for (let i = 0; i < vCount; i++) if (legOf[i] === leg) { yMin = Math.min(yMin, P[i].y); yMaxAll = Math.max(yMaxAll, P[i].y); }
      if (yMaxAll < yMin) { out.push(null); continue; }
      const hip = hips[leg], ankle = ankles[leg], knee = knees[leg];
      // Đỉnh tất nằm giữa đùi (dưới gấu váy) để lộ dải chun ôm đùi như tất cao thật.
      const cutY = knee ? clamp(knee.y + (hip.y - knee.y) * 0.34, yMin + 0.1, yMaxAll) : yMaxAll;
      const yMax = cutY;
      const sy = Math.abs(mw.elements[5]) > 1e-6 ? mw.elements[5] : 1;
      const localCutY = (cutY - mw.elements[13]) / sy;
      const axisA = ankle.clone().applyMatrix4(invMw), axisB = hip.clone().applyMatrix4(invMw);
      const bandH = 0.03; // bề rộng dải chun (đơn vị lưới gốc)
      const uvOf = (px, py, pz) => {
        const t = clamp((py - ankle.y) / Math.max(1e-4, hip.y - ankle.y), 0, 1);
        const cx = ankle.x + (hip.x - ankle.x) * t, cz = ankle.z + (hip.z - ankle.z) * t;
        let u = Math.atan2(px - cx, pz - cz) / (Math.PI * 2) + 0.5;
        u = ((u % 1) + 1) % 1;
        return [u, clamp((py - yMin) / Math.max(1e-4, yMax - yMin), 0, 1)];
      };
      const positions = [], normals = [], uvs = [], skinI = [], skinW = [];
      const idx = geo.index;
      const triCount = idx ? idx.count / 3 : Math.floor(vCount / 3);
      const gi = (k) => (idx ? idx.getX(k) : k);
      for (let t = 0; t < triCount; t++) {
        const a = gi(t * 3), b = gi(t * 3 + 1), c = gi(t * 3 + 2);
        const nLeg = (legOf[a] === leg ? 1 : 0) + (legOf[b] === leg ? 1 : 0) + (legOf[c] === leg ? 1 : 0);
        if (nLeg < 2) continue;
        const tri = [a, b, c];
        const d = [P[a].y - cutY, P[b].y - cutY, P[c].y - cutY];
        if (d[0] > 0 && d[1] > 0 && d[2] > 0) continue;
        // Cắt tam giác theo mặt phẳng ngang y = cutY: đỉnh tất phẳng, ôm đúng chu vi đùi (không loe).
        const poly = [];
        for (let k = 0; k < 3; k++) {
          const i0 = tri[k], i1 = tri[(k + 1) % 3];
          const d0 = d[k], d1 = d[(k + 1) % 3];
          const in0 = d0 <= 0, in1 = d1 <= 0;
          if (in0) poly.push({ i: i0, lx: LP[i0].x, ly: LP[i0].y, lz: LP[i0].z, py: P[i0].y });
          if (in0 !== in1) {
            const tt = d0 / (d0 - d1);
            const iIn = in0 ? i0 : i1;
            poly.push({
              i: iIn,
              lx: LP[i0].x + (LP[i1].x - LP[i0].x) * tt,
              ly: LP[i0].y + (LP[i1].y - LP[i0].y) * tt,
              lz: LP[i0].z + (LP[i1].z - LP[i0].z) * tt,
              py: P[i0].y + (P[i1].y - P[i0].y) * tt,
            });
          }
        }
        if (poly.length < 3) continue;
        // Nới ra theo pháp tuyến gốc của da: luôn nằm ngoài da, ôm sát, không xuyên qua, không loe.
        const fv = poly.map((p) => {
          const ln = LN[p.i];
          const bandT = clamp(1 - (localCutY - p.ly) / bandH, 0, 1);
          const off = 0.0045 - 0.0015 * bandT;
          const lx = p.lx + ln.x * off, ly = p.ly + ln.y * off, lz = p.lz + ln.z * off;
          const w2 = new THREE.Vector3(lx, ly, lz).applyMatrix4(mw);
          return { i: p.i, lx, ly, lz, uv: uvOf(w2.x, p.py, w2.z) };
        });
        const us = fv.map((p) => p.uv[0]);
        if (Math.max(...us) - Math.min(...us) > 0.5) {
          for (let k = 0; k < fv.length; k++) if (fv[k].uv[0] < 0.5) fv[k].uv[0] += 1;
        }
        for (let k = 1; k + 1 < fv.length; k++) {
          for (const p of [fv[0], fv[k], fv[k + 1]]) {
            const i = p.i;
            // Trọng số xương giữ nguyên để tất biến dạng cùng xương chân (SkinnedMesh).
            positions.push(p.lx, p.ly, p.lz);
            normals.push(LN[i].x, LN[i].y, LN[i].z);
            uvs.push(p.uv[0], p.uv[1]);
            for (let q = 0; q < 4; q++) { skinI.push(attrComp(sIdx, i, q)); skinW.push(attrComp(sW, i, q)); }
          }
        }
      }
      if (!positions.length) { out.push(null); continue; }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute("skinIndex", new THREE.Float32BufferAttribute(skinI, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinW, 4));
      out.push(g);
    }
    if (!out.some(Boolean)) return null;
    out.skeleton = body.skeleton; out.bindMatrix = body.bindMatrix.clone(); out.bindMode = body.bindMode;
    out.bodyMatrix = body.matrix.clone(); out.parent = body.parent;
    return out;
  }
  function makeStockMaterial(tex) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDamage: { value: tex },
        uPattern: { value: 0 },
        uDensity: { value: 0.36 },
        uGloss: { value: 0.55 },
        uCuff: { value: 0 },
        uHem: { value: 0 },
        uDye: { value: new THREE.Color(0x15131d) },
        uTrim: { value: new THREE.Color(0x9fb6ff) },
        uLight: { value: new THREE.Vector3(0.45, 0.8, 0.65) },
        uPinchU: { value: 0.5 },
        uPinchV: { value: 0.5 },
        uPinchAmt: { value: 0 },
        uPull: { value: new THREE.Vector3() },
      },
      vertexShader: STOCK_VERT,
      fragmentShader: STOCK_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      skinning: true,
    });
  }
  function buildAronaStockings(root, parent) {
    // Atlas vết rách: port từ LcL-SilkAndShade/Assets/Scripts/Stockings/StockingDamage.cs (MIT).
    const geos = bakeLegGeometry(root);
    if (!geos) return null;
    const grp = new THREE.Group();
    A.stockMeshes = []; A.stockMats = []; A.damages = []; A.damageTexs = [];
    geos.forEach((g, leg) => {
      if (!g) return;
      const damage = new SilkShade.StockingDamage(512);
      const tex = new THREE.CanvasTexture(damage.canvas);
      tex.flipY = false;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      const mat = makeStockMaterial(tex);
      const mesh = new THREE.SkinnedMesh(g, mat);
      mesh.userData.leg = leg;
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(geos.bodyMatrix);
      mesh.bind(geos.skeleton, geos.bindMatrix);
      mesh.visible = A.mode === "stocking" || A.mode === "touch";
      geos.parent.add(mesh);
      A.stockMeshes[leg] = mesh; A.stockMats[leg] = mat;
      A.damages[leg] = damage; A.damageTexs[leg] = tex;
    });
    A.legGroup = grp;
    return grp;
  }
  function syncStockVisibility() {
    const on = A.mode === "stocking" || A.mode === "touch";
    A.stockMeshes.forEach((m) => { if (m) m.visible = on; });
  }
  function disposeStockings() {
    if (A.legGroup && A.legGroup !== "loading") disposeObj(A.legGroup);
    A.stockMeshes.forEach((m) => { if (m) { if (m.parent) m.parent.remove(m); disposeObj(m); } });
    A.stockMeshes = [];
  }
  function applyStockStyle(style) {
    A.stock.style = ((style % STOCK_STYLES.length) + STOCK_STYLES.length) % STOCK_STYLES.length;
    localStorage.setItem("tm_stock_style", String(A.stock.style));
    const st = curStockStyle();
    A.stockMats.forEach((m) => {
      if (!m) return;
      const u = m.uniforms;
      u.uPattern.value = st.pattern; u.uDensity.value = st.density; u.uGloss.value = st.gloss;
      u.uCuff.value = st.cuff; u.uDye.value.setHex(st.dye); u.uTrim.value.setHex(st.trim);
    });
    // Lưới cá không có nấc thang sợi dọc (RunLength = 0 với KnitPattern.Net trong bản gốc).
    const net = !!st.net;
    let changed = false;
    A.stock.records.forEach((r) => { if (r.net !== net) { r.net = net; changed = true; } });
    if (changed) rebuildDamage();
    updateStockHud();
  }
  function stockTearParticles() {
    const s = A.stock;
    if (!s.hit || !A.scene) return;
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.022, 0.055), new THREE.MeshBasicMaterial({ color: 0xe9e6ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      m.position.copy(s.hit);
      m.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      A.scene.add(m);
      s.fx.push({
        mesh: m, born: performance.now() / 1000, life: 0.55 + Math.random() * 0.4,
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.9, Math.random() * 0.7 + 0.1, (Math.random() - 0.5) * 0.9 + 0.35),
      });
    }
  }
  const STOCK_M = 0.42; // chiều dài tất 42cm, đổi sang mét cho TearProfile
  function tearRadius(v) { return 0.04 + 0.035 * v; }
  function uploadDamage() {
    A.damages.forEach((d, i) => {
      const tex = A.damageTexs[i];
      if (d && tex && d.flush()) tex.needsUpdate = true;
    });
  }
  function rebuildDamage() {
    A.damages.forEach((d, leg) => {
      if (!d) return;
      d.history.length = 0;
      d.pixels.fill(0);
      A.stock.records.forEach((r) => {
        if ((r.leg || 0) !== leg) return;
        d.addTear({
          u: r.u, y: r.v * STOCK_M, radius: tearRadius(r.v),
          pullX: r.pullX, pullY: r.pullY, strain: r.strain,
          noiseSeed: r.noiseSeed, net: r.net, scale: 1.35 * (curStockStyle().tearScale || 1),
        });
      });
      d.dirty = true;
    });
    uploadDamage();
  }
  function addTear(u, v, pullX, pullY, strain, net, leg) {
    const rec = {
      u: ((u % 1) + 1) % 1, v: clamp(v, 0.02, 0.98), pullX, pullY,
      strain: clamp(strain, 0, 1), net: net == null ? !!curStockStyle().net : !!net, leg: leg || 0,
      noiseSeed: (Math.random() * 0x7fffffff) | 0,
    };
    A.stock.records.push(rec);
    if (A.stock.records.length > TEARS) A.stock.records.shift();
    rebuildDamage();
    updateStockHud();
    return rec;
  }

  /* ---------------- gun builder ---------------- */
  function gunStats(cfg) {
    const p = PALETTES[cfg.color];
    const dmg = Math.round(13 + cfg.barrel * 9 + (cfg.muzzle === "plasma" ? 9 : cfg.muzzle === "flare" ? 4 : 0) + (cfg.scope === "scope" ? 4 : 0) - (cfg.suppressor ? 2 : 0));
    const rpm = Math.round(360 + (1 - cfg.barrel) * 300 + (cfg.muzzle === "brake" ? 60 : 0) - (cfg.suppressor ? 30 : 0) + (cfg.mag < 0.3 ? 90 : 0));
    const magSize = Math.round(9 + cfg.mag * 39);
    const spread = clamp(2.5 - (cfg.scope === "scope" ? 1.15 : cfg.scope === "reddot" ? 0.55 : 0) + cfg.barrel * 0.5 - (cfg.stock ? 0.35 : 0) - (cfg.laser ? 0.55 : 0), 0.35, 4.2);
    const recoil = clamp(1.7 - (cfg.stock ? 0.5 : 0) - cfg.barrel * 0.55 + (cfg.muzzle === "plasma" ? 0.35 : 0) + (cfg.suppressor ? 0.12 : 0), 0.25, 2.4);
    const reload = +(1.05 + cfg.mag * 0.65 + (cfg.scope === "scope" ? 0.1 : 0)).toFixed(2);
    const auto = magSize >= 24;
    const scoreMul = Math.round(dmg * (auto ? 0.85 : 1.15));
    return { dmg, rpm, fireInterval: 60 / rpm, magSize, spread, recoil, reload, auto, palette: p, scoreMul };
  }
  function buildGunMesh(cfg) {
    const st = gunStats(cfg);
    const p = st.palette;
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: p.body, metalness: 0.72, roughness: 0.28 });
    const trimMat = new THREE.MeshStandardMaterial({ color: p.trim, metalness: 0.55, roughness: 0.45 });
    const accMat = new THREE.MeshStandardMaterial({ color: p.accent, metalness: 0.4, roughness: 0.25, emissive: p.accent, emissiveIntensity: 0.65 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x15131f, metalness: 0.6, roughness: 0.5 });
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      parent.add(m); return m;
    };
    // thân súng (+Z hướng ra mũi)
    add(new THREE.BoxGeometry(0.115, 0.14, 0.62), bodyMat, 0, 0, 0);
    add(new THREE.BoxGeometry(0.125, 0.035, 0.34), trimMat, 0, -0.055, 0.03);
    add(new THREE.BoxGeometry(0.06, 0.035, 0.52), trimMat, 0, 0.085, 0.02);
    add(new THREE.BoxGeometry(0.02, 0.02, 0.3), accMat, 0.062, 0.02, 0.02);
    add(new THREE.BoxGeometry(0.02, 0.02, 0.22), accMat, -0.062, 0.02, -0.05);
    // tay cầm + cò
    add(new THREE.BoxGeometry(0.075, 0.24, 0.095), darkMat, 0, -0.17, -0.17, 0.28, 0, 0);
    add(new THREE.TorusGeometry(0.032, 0.008, 6, 14), accMat, 0, -0.095, -0.075, 0, Math.PI / 2, 0);
    // nòng
    const bLen = 0.26 + cfg.barrel * 0.56;
    const bR = 0.026 - cfg.barrel * 0.004;
    add(new THREE.BoxGeometry(0.085, 0.098, 0.3 + cfg.barrel * 0.12), bodyMat, 0, 0.005, 0.36 + cfg.barrel * 0.06);
    add(new THREE.CylinderGeometry(bR, bR, bLen, 16), trimMat, 0, 0.01, 0.31 + bLen / 2, Math.PI / 2, 0, 0);
    const muzzleZ = 0.31 + bLen;
    if (cfg.suppressor) {
      add(new THREE.CylinderGeometry(0.046, 0.046, 0.24, 16), darkMat, 0, 0.01, muzzleZ + 0.1, Math.PI / 2, 0, 0);
      add(new THREE.TorusGeometry(0.046, 0.007, 6, 20), accMat, 0, 0.01, muzzleZ + 0.22);
    }
    if (cfg.muzzle === "brake") {
      for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.07, 0.022, 0.03), trimMat, 0, 0.01, muzzleZ + 0.03 + i * 0.035);
      add(new THREE.BoxGeometry(0.05, 0.06, 0.06), bodyMat, 0, 0.01, muzzleZ + 0.03);
    } else if (cfg.muzzle === "flare") {
      add(new THREE.ConeGeometry(0.062, 0.16, 16, 1, true), accMat, 0, 0.01, muzzleZ + 0.07, Math.PI / 2, 0, 0);
    } else if (cfg.muzzle === "plasma") {
      add(new THREE.TorusGeometry(0.055, 0.013, 8, 24), accMat, 0, 0.01, muzzleZ + 0.04);
      add(new THREE.SphereGeometry(0.03, 12, 10), accMat, 0, 0.01, muzzleZ + 0.05);
    }
    // băng đạn
    const magLen = 0.2 + cfg.mag * 0.26;
    const mag = add(new THREE.BoxGeometry(0.072, magLen, 0.125), darkMat, 0, -0.115 - magLen / 2, 0.05, -0.12, 0, 0);
    add(new THREE.BoxGeometry(0.078, 0.022, 0.132), accMat, 0, -magLen - 0.02, 0.05, -0.12, 0, 0, mag);
    // ngắm
    if (cfg.scope === "reddot") {
      add(new THREE.BoxGeometry(0.07, 0.045, 0.13), darkMat, 0, 0.125, 0.01);
      add(new THREE.TorusGeometry(0.04, 0.009, 8, 20), accMat, 0, 0.175, 0.01);
      add(new THREE.CircleGeometry(0.004, 8), new THREE.MeshBasicMaterial({ color: 0xff4d6d }), 0, 0.175, 0.012);
      add(new THREE.BoxGeometry(0.012, 0.05, 0.012), darkMat, 0, 0.148, 0.01);
    } else if (cfg.scope === "scope") {
      add(new THREE.CylinderGeometry(0.038, 0.042, 0.34, 16), darkMat, 0, 0.155, 0.06, Math.PI / 2, 0, 0);
      add(new THREE.CylinderGeometry(0.047, 0.047, 0.03, 16), trimMat, 0, 0.155, 0.24, Math.PI / 2, 0, 0);
      add(new THREE.CircleGeometry(0.038, 16), accMat, 0, 0.155, 0.256);
      add(new THREE.BoxGeometry(0.05, 0.04, 0.1), trimMat, 0, 0.112, 0.04);
    }
    // báng
    if (cfg.stock) {
      add(new THREE.BoxGeometry(0.075, 0.1, 0.34), bodyMat, 0, 0.0, -0.48);
      add(new THREE.BoxGeometry(0.095, 0.19, 0.055), darkMat, 0, -0.045, -0.67);
      add(new THREE.BoxGeometry(0.02, 0.06, 0.02), accMat, 0, 0.075, -0.5);
    } else {
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.06, 14), trimMat, 0, 0.0, -0.33, Math.PI / 2, 0, 0);
    }
    // laser
    if (cfg.laser) {
      add(new THREE.BoxGeometry(0.035, 0.035, 0.07), darkMat, -0.07, 0.02, 0.3);
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 6), new THREE.MeshBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: 0.55 }), -0.07, 0.02, 0.31 + 0.25, Math.PI / 2, 0, 0);
    }
    g.userData = { muzzleZ: muzzleZ + (cfg.suppressor ? 0.24 : 0.06), stats: st };
    return g;
  }
  function gunStatRows(st) {
    const bars = [
      ["Sát thương", st.dmg / 34, `${st.dmg}`],
      ["Tốc độ bắn", (st.rpm - 300) / 500, `${st.rpm} viên/phút`],
      ["Băng đạn", st.magSize / 50, `${st.magSize} viên`],
      ["Chính xác", 1 - (st.spread - 0.35) / 3.9, `${st.spread.toFixed(1)}°`],
      ["Độ giật", 1 - (st.recoil - 0.25) / 2.2, `${st.recoil.toFixed(1)}`],
      ["Nạp đạn", 1 - (st.reload - 1) / 1.6, `${st.reload.toFixed(1)}s`],
    ];
    return bars.map(([label, v, val]) => {
      const w = Math.round(clamp(v, 0.05, 1) * 100);
      return `<div class="a3d-stat"><span>${label}</span><div class="a3d-bar"><i style="width:${w}%"></i></div><b>${val}</b></div>`;
    }).join("");
  }
  function gunPanelHtml() {
    const cfg = A.gun, st = A.gunStats;
    const sw = PALETTES.map((p, i) => `<button class="a3d-swatch ${cfg.color === i ? "on" : ""}" data-color="${i}" title="${p.name}" style="--c:#${p.body.toString(16).padStart(6, "0")};--a:#${p.accent.toString(16).padStart(6, "0")}"></button>`).join("");
    const scopeBtns = SCOPES.map(([v, l]) => `<button class="a3d-chip ${cfg.scope === v ? "on" : ""}" data-scope="${v}">${l}</button>`).join("");
    const muzBtns = MUZZLES.map(([v, l]) => `<button class="a3d-chip ${cfg.muzzle === v ? "on" : ""}" data-muzzle="${v}">${l}</button>`).join("");
    return `
      <div class="a3d-card">
        <div class="a3d-row"><b>Xưởng chế súng</b><button class="a3d-btn ghost" id="a3d-gun-rand">Ngẫu nhiên</button></div>
        <label class="a3d-lab">Tên súng</label>
        <input class="a3d-input" id="a3d-gun-name" maxlength="24" value="${String(cfg.name).replace(/"/g, "&quot;")}" />
        <label class="a3d-lab">Màu sơn</label>
        <div class="a3d-swatches">${sw}</div>
        <label class="a3d-lab">Nòng: ${Math.round(30 + cfg.barrel * 70)}%</label>
        <input class="a3d-range" type="range" min="0" max="1" step="0.01" id="a3d-gun-barrel" value="${cfg.barrel}" />
        <label class="a3d-lab">Băng đạn: ${Math.round(cfg.mag * 100)}%</label>
        <input class="a3d-range" type="range" min="0" max="1" step="0.01" id="a3d-gun-mag" value="${cfg.mag}" />
        <label class="a3d-lab">Ngắm</label>
        <div class="a3d-chips">${scopeBtns}</div>
        <label class="a3d-lab">Đầu nòng</label>
        <div class="a3d-chips">${muzBtns}</div>
        <div class="a3d-chips">
          <button class="a3d-chip ${cfg.stock ? "on" : ""}" id="a3d-gun-stock">Báng súng</button>
          <button class="a3d-chip ${cfg.laser ? "on" : ""}" id="a3d-gun-laser">Laser</button>
          <button class="a3d-chip ${cfg.suppressor ? "on" : ""}" id="a3d-gun-sup">Giảm thanh</button>
        </div>
        <div class="a3d-stats" id="a3d-stats">${gunStatRows(st)}</div>
        <div class="a3d-row" style="margin-top:8px">
          <button class="a3d-btn primary" id="a3d-gun-go">Vào trường bắn →</button>
        </div>
        <p class="a3d-note">Tự chế súng: đổi màu, nòng, băng đạn, ngắm, đầu nòng, laser, giảm thanh. Chỉ số đổi theo.</p>
      </div>`;
  }
  function rebuildGun(keepName) {
    if (A.gunMesh) {
      if (A.gunMesh.parent) A.gunMesh.parent.remove(A.gunMesh);
      disposeObj(A.gunMesh);
    }
    A.gunStats = gunStats(A.gun);
    const mesh = buildGunMesh(A.gun);
    A.gunMesh = mesh;
    if (A.pedestal) {
      A.pedestal.add(mesh);
    }
    if (A.viewGun) {
      A.viewGun.clear();
      const copy = buildGunMesh(A.gun);
      copy.rotation.y = Math.PI;
      copy.position.set(0, 0, 0);
      A.viewGun.add(copy);
      A.viewGunMesh = copy;
    }
    if (A.range) buildViewGun();
    void keepName;
  }
  function refreshGunPanel() {
    const el = $("#a3d-panel");
    if (!el) return;
    if (A.mode === "gun" && A.gunMode === "build") {
      el.innerHTML = gunPanelHtml();
      wireGunPanel();
    }
  }
  function costSummary(cfg) {
    const parts = ["Nòng " + Math.round(30 + cfg.barrel * 70) + "%", "Băng " + Math.round(9 + cfg.mag * 39) + " viên", cfg.suppressor ? "Giảm thanh" : null, cfg.laser ? "Laser" : null, cfg.stock ? "Có báng" : "Không báng"].filter(Boolean);
    return parts.join(" • ");
  }

  /* ---------------- shooting range ---------------- */
  function buildRangeScene() {
    const grp = new THREE.Group();
    // sàn đấu trường
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 15, 0.4, 64),
      new THREE.MeshStandardMaterial({ color: 0x231f44, metalness: 0.35, roughness: 0.55, transparent: true, opacity: 0.92 })
    );
    floor.position.y = -0.2; grp.add(floor);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x8ef0ff, transparent: true, opacity: 0.35 });
    for (const r of [4, 8, 12]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, 80), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; grp.add(ring);
    }
    // cột che + bục
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x342d66, metalness: 0.4, roughness: 0.5 });
    const accMat = new THREE.MeshBasicMaterial({ color: 0xc39bff });
    [[-4.5, -5, 0.8, 2.4], [4.8, -7, 0.8, 3.0], [0.2, -13, 1.2, 2.0]].forEach(([x, z, w, h]) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), pillarMat);
      p.position.set(x, h / 2, z); grp.add(p);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, 0.08, w * 1.06), accMat);
      cap.position.set(x, h + 0.04, z); grp.add(cap);
    });
    // chân đế súng phía trước người chơi
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.8), pillarMat);
    desk.position.set(0, 0.45, 6.2); grp.add(desk);
    // bảng điểm / cổng trang trí
    const archMat = new THREE.MeshBasicMaterial({ color: 0x7ae2f5, transparent: true, opacity: 0.55 });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.08, 8, 60, Math.PI), archMat);
    arch.position.set(0, 3.8, -9); grp.add(arch);
    return grp;
  }
  function makeCardTargetTexture() {
    const cv = document.createElement("canvas");
    cv.width = 256; cv.height = 380;
    const x = cv.getContext("2d");
    const gr = x.createLinearGradient(0, 0, 256, 380);
    gr.addColorStop(0, "#5943c9"); gr.addColorStop(0.55, "#8b5cf6"); gr.addColorStop(1, "#3a2a7d");
    x.fillStyle = gr; x.fillRect(0, 0, 256, 380);
    x.strokeStyle = "#ffe6a7"; x.lineWidth = 10; x.strokeRect(10, 10, 236, 360);
    x.strokeStyle = "#8ef0ff"; x.lineWidth = 3; x.strokeRect(22, 22, 212, 336);
    x.fillStyle = "#ffe6a7";
    x.beginPath(); x.arc(128, 190, 58, 0, Math.PI * 2); x.stroke();
    x.lineWidth = 4; x.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      x.beginPath(); x.moveTo(128 + Math.cos(a) * 30, 190 + Math.sin(a) * 30); x.lineTo(128 + Math.cos(a) * 60, 190 + Math.sin(a) * 60); x.stroke();
    }
    x.fillStyle = "#ffe6a7"; x.font = "bold 26px serif"; x.textAlign = "center";
    x.fillText("TÚC MỆNH", 128, 62);
    x.fillText("★ ARONA ★", 128, 340);
    const tex = new THREE.CanvasTexture(cv);
    return tex;
  }
  function buildRange() {
    const R = {
      group: new THREE.Group(), targets: [], hittables: [], particles: [], tracers: [], floats: [],
      score: 0, best: +(localStorage.getItem("tm_range_best") || 0), combo: 0, maxCombo: 0,
      timeLeft: 60, started: false, ended: false, ammo: 0, reloading: false, reloadAt: 0,
      nextFire: 0, lastHitAt: 0, kick: 0, pitchKick: 0, yaw: 0, pitch: 0, held: false,
      cardTex: makeCardTargetTexture(), spawnTimer: 0, endAt: 0,
    };
    R.group.add(buildRangeScene());
    A.range = R;
    return R;
  }
  function respawnTarget(R, t) {
    const kinds = ["card", "card", "core", "card", "drone"];
    const kind = t.kind || kinds[Math.floor(Math.random() * kinds.length)];
    t.kind = kind;
    const x = (Math.random() - 0.5) * 10.5;
    const z = -3.5 - Math.random() * 9.5;
    const y = kind === "core" ? 1.6 + Math.random() * 2.4 : 1.25 + Math.random() * 1.9;
    t.baseX = x; t.baseY = y; t.baseZ = z; t.phase = Math.random() * 6.28;
    t.dead = false; t.hp = kind === "core" ? 2 : kind === "drone" ? 3 : 2;
    t.maxHp = t.hp;
    t.move = kind === "drone" ? 0.9 + Math.random() * 0.9 : 0.15 + Math.random() * 0.2;
    t.points = kind === "core" ? 160 : kind === "drone" ? 130 : 90;
    t.group.visible = true;
    t.group.position.set(x, y, z);
    t.group.scale.setScalar(1);
    t.group.rotation.set(0, 0, 0);
    if (t.kind !== kind) {
      // dựng lại mesh theo loại mới
      while (t.group.children.length) { const c = t.group.children.pop(); disposeObj(c); }
      t.hpBar = null;
      t.hitMesh = null;
      if (kind === "card") {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.48), new THREE.MeshStandardMaterial({ map: R.cardTex, metalness: 0.2, roughness: 0.5, emissive: 0x3a2a7d, emissiveIntensity: 0.35, side: THREE.DoubleSide }));
        t.group.add(m); t.hitMesh = m;
      } else if (kind === "core") {
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshStandardMaterial({ color: 0x7ae2f5, emissive: 0x2fb6ff, emissiveIntensity: 1.2, metalness: 0.3, roughness: 0.2 }));
        t.group.add(m); t.hitMesh = m;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 6, 30), new THREE.MeshBasicMaterial({ color: 0xffe6a7 }));
        ring.rotation.x = Math.PI / 2; t.group.add(ring);
      } else {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.44, 0), new THREE.MeshStandardMaterial({ color: 0xff7ab8, emissive: 0xff4d9a, emissiveIntensity: 0.8, metalness: 0.4, roughness: 0.3 }));
        t.group.add(m); t.hitMesh = m;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.035, 6, 28), new THREE.MeshBasicMaterial({ color: 0x8ef0ff }));
        ring.rotation.x = Math.PI / 2.3; t.group.add(ring);
      }
      t.group.userData.target = t;
    }
    // thanh máu nhỏ
    if (!t.hpBar) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.055), new THREE.MeshBasicMaterial({ color: 0x7ae2f5 }));
      bar.position.y = 1.1; t.group.add(bar); t.hpBar = bar;
    }
    t.hpBar.visible = true;
    t.hpBar.scale.x = 1;
  }
  function ensureTargets(now) {
    const R = A.range;
    if (!R) return;
    if (R.targets.length < 7) {
      for (let i = R.targets.length; i < 7; i++) {
        const g = new THREE.Group();
        const t = { group: g, kind: null, dead: true, hp: 0, maxHp: 1, baseX: 0, baseY: 0, baseZ: 0, phase: Math.random() * 6.28, move: 0, points: 100, deadAt: 0, hitAt: 0 };
        g.userData.target = t;
        g.traverse((o) => { if (o.isMesh) o.userData.target = t; });
        R.group.add(g);
        R.targets.push(t);
        respawnTarget(R, t);
        R.hittables.push(g);
      }
    }
  }
  function buildViewGun() {
    const R = A.range;
    if (!R) return;
    if (A.viewGun) {
      A.viewGun.parent && A.viewGun.parent.remove(A.viewGun);
      disposeObj(A.viewGun);
    }
    const vg = new THREE.Group();
    vg.position.set(0.34, -0.3, -0.62);
    vg.rotation.set(0.02, 0.06, 0);
    const gun = buildGunMesh(A.gun);
    gun.rotation.y = Math.PI;
    gun.scale.setScalar(0.82);
    gun.position.set(0, 0, -0.05);
    vg.add(gun);
    // flash dưới nòng
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffe6a7, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), flashMat);
    flash.position.set(0, 0.01, -(gun.userData.muzzleZ || 0.8) * 0.82 - 0.02);
    flash.visible = false;
    vg.add(flash);
    A.camera.add(vg);
    A.viewGun = vg; A.gunFlash = flash; A.viewGunMesh = gun;
  }
  function mouseToAim(e) {
    const R = A.range, c = A.canvas;
    if (!R || !c) return;
    const r = c.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    R.yaw = clamp(-nx * 0.62, -0.36, 0.36);
    R.pitch = clamp(-ny * 0.5, -0.28, 0.26);
  }
  function fire() {
    const R = A.range, st = A.gunStats;
    if (!R || R.ended) return;
    const now = performance.now() / 1000;
    if (R.reloading || now < R.nextFire) return;
    if (!R.started) { R.started = true; R.startAt = now; R.endAt = now + 60; R.nextFire = 0; R.ammo = st.magSize; }
    if (R.ammo <= 0) { sfx("empty"); startReload(); return; }
    R.nextFire = now + st.fireInterval;
    R.ammo--;
    sfx("shoot", { suppressed: A.gun.suppressor, plasma: A.gun.muzzle === "plasma" });
    const spreadRad = (st.spread * Math.PI) / 180;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(A.camera.quaternion);
    dir.x += (Math.random() - 0.5) * spreadRad * 2;
    dir.y += (Math.random() - 0.5) * spreadRad * 2;
    dir.normalize();
    const ray = new THREE.Raycaster(A.camera.position.clone(), dir, 0.2, 80);
    const all = [];
    R.targets.forEach((t) => { if (!t.dead && t.hpBar && t.hitMesh) all.push(t.hitMesh); });
    const hits = ray.intersectObjects(all, false);
    // vệt đạn
    const muzzleWorld = new THREE.Vector3();
    if (A.gunFlash) A.gunFlash.getWorldPosition(muzzleWorld);
    else A.camera.getWorldPosition(muzzleWorld);
    const end = hits.length ? hits[0].point.clone() : A.camera.position.clone().add(dir.clone().multiplyScalar(45));
    spawnTracer(muzzleWorld, end, A.gun.muzzle === "plasma" ? 0x8ef0ff : 0xffe6a7);
    if (A.gunFlash) {
      A.gunFlash.visible = true;
      A.gunFlash.scale.setScalar(0.7 + Math.random() * 0.7);
      clearTimeout(A.flashTimer);
      A.flashTimer = setTimeout(() => { if (A.gunFlash) A.gunFlash.visible = false; }, 55);
    }
    // giật
    R.kick = Math.min(0.16, R.kick + 0.035 + st.recoil * 0.03);
    R.pitchKick = Math.min(0.09, R.pitchKick + 0.012 + st.recoil * 0.02);
    if (hits.length) {
      const obj = hits[0].object;
      const t = obj.userData.target || (obj.parent && obj.parent.userData.target);
      if (t && !t.dead) {
        t.hp -= st.dmg;
        t.hitAt = now;
        spawnSparks(hits[0].point, hits[0].face ? hits[0].face.normal : new THREE.Vector3(0, 0, 1), 0xffe6a7, 10);
        if (t.hp <= 0) {
          killTarget(t, now, hits[0].point);
        } else {
          sfx("hit");
          R.combo++;
          R.maxCombo = Math.max(R.maxCombo, R.combo);
          addFloat(hits[0].point, Math.round(st.dmg).toString(), "#ffe6a7", 10);
          R.score += Math.round(st.dmg * 0.6 * (1 + Math.min(R.combo - 1, 10) * 0.08));
          showHitmarker(false);
        }
      }
    } else {
      R.combo = 0;
    }
    updateRangeHud();
    if (R.ammo <= 0) setTimeout(() => { if (A.range && !A.range.ended) startReload(); }, 260);
  }
  function killTarget(t, now, at) {
    const R = A.range, st = A.gunStats;
    t.dead = true; t.deadAt = now; t.group.visible = false;
    R.combo++;
    R.maxCombo = Math.max(R.maxCombo, R.combo);
    const mult = 1 + Math.min(R.combo - 1, 10) * 0.1;
    const gain = Math.round(t.points * mult);
    R.score += gain;
    sfx(t.kind === "core" ? "crit" : "explode");
    spawnSparks(at || t.group.position.clone(), new THREE.Vector3(0, 1, 0), t.kind === "core" ? 0x7ae2f5 : t.kind === "drone" ? 0xff7ab8 : 0xc39bff, 22);
    addFloat((at || t.group.position.clone()).add(new THREE.Vector3(0, 0.35, 0)), "+" + gain + (R.combo > 1 ? ` x${R.combo}` : ""), R.combo > 3 ? "#ff9ad1" : "#8ef0ff", 15);
    showHitmarker(true);
    void st;
  }
  function startReload() {
    const R = A.range, st = A.gunStats;
    if (!R || R.reloading || R.ended) return;
    R.reloading = true;
    R.reloadAt = performance.now() / 1000 + st.reload;
    sfx("reload");
    updateRangeHud();
  }
  function respawnParticles(now) {
    const R = A.range;
    if (!R) return;
    R.targets.forEach((t) => {
      if (t.dead && t.deadAt && now - t.deadAt > 0.55) {
        respawnParticles.cleared = true;
        t.deadAt = 0;
        respawnTarget(R, t);
      }
    });
    void now;
  }
  function spawnTracer(from, to, color) {
    const R = A.range;
    if (!R) return;
    const g = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(g, m);
    R.group.add(line);
    R.tracers.push({ line, born: performance.now() / 1000, life: 0.09 });
  }
  function spawnSparks(pos, normal, color, count) {
    const R = A.range;
    if (!R) return;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.045 + Math.random() * 0.05), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
      m.position.copy(pos);
      R.group.add(m);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(1.5 + Math.random() * 3.5);
      dir.add(normal.clone().multiplyScalar(0.8));
      R.particles.push({ mesh: m, vel: dir, born: performance.now() / 1000, life: 0.45 + Math.random() * 0.35 });
    }
  }
  function addFloat(worldPos, text, color, size) {
    const R = A.range;
    if (!R || !A.canvas) return;
    const el = document.createElement("div");
    el.className = "a3d-float";
    el.textContent = text;
    el.style.color = color || "#fff";
    el.style.fontSize = (size || 12) + "px";
    const host = $("#a3d-floats");
    if (host) host.appendChild(el);
    R.floats.push({ el, pos: worldPos.clone(), born: performance.now() / 1000, life: 0.85 });
  }
  function showHitmarker(crit) {
    const h = $("#a3d-hitmarker");
    if (!h) return;
    h.classList.toggle("crit", !!crit);
    h.classList.add("show");
    clearTimeout(showHitmarker.t);
    showHitmarker.t = setTimeout(() => h.classList.remove("show"), 140);
  }

  /* ---------------- đấu boss / đấu rank (chế độ bắn 3D riêng) ---------------- */
  const FIGHT_CFG = {
    boss: { hp: 560, shotEvery: 1.8, shotDmg: 9, moveAmp: 2.3, moveSpd: 0.6, time: 0, height: 6.4, orb: 0xff5c7a, orbSpeed: 8.5 },
    rank: { hp: 280, shotEvery: 1.4, shotDmg: 7, moveAmp: 2.0, moveSpd: 1.0, time: 75, height: 4.8, orb: 0xffb84d, orbSpeed: 7.5 },
  };
  const RANK_TIERS = [[0, "Đồng"], [900, "Bạc"], [1050, "Vàng"], [1200, "Bạch Kim"], [1400, "Kim Cương"], [1600, "Tinh Anh"], [1800, "Truyền Thuyết"]];
  function elo3d() { return +(localStorage.getItem("tm_3d_elo") || 1000); }
  function rank3dOf(e) { let r = RANK_TIERS[0][1]; RANK_TIERS.forEach(([min, name]) => { if (e >= min) r = name; }); return r; }
  function buildFight() {
    const F = {
      group: new THREE.Group(), bossHolder: null, bossBox: null, bossHits: [], bossHp: 0, bossMaxHp: 1,
      playerHp: 100, playerMaxHp: 100, projectiles: [], particles: [], tracers: [], floats: [],
      state: "idle", kind: "boss", nextShot: 0, startAt: 0, endAt: 0, timeLimit: 0, timeLeft: 0,
      kick: 0, pitchKick: 0, yaw: 0, pitch: 0, held: false, ammo: 0, reloading: false, reloadAt: 0, nextFire: 0,
      rival: null, rivalRating: 1000, bossName: "", ph: Math.random() * 6.28,
      wins: +(localStorage.getItem("tm_boss_wins") || 0), token: 0,
    };
    F.group.add(buildRangeScene());
    F.group.visible = false;
    A.fight = F;
    return F;
  }
  function clearFightFx(F) {
    F.projectiles.forEach((p) => { F.group.remove(p.mesh); disposeObj(p.mesh); });
    F.tracers.forEach((t) => { F.group.remove(t.line); t.line.geometry.dispose(); t.line.material.dispose(); });
    F.particles.forEach((p) => { F.group.remove(p.mesh); disposeObj(p.mesh); });
    F.floats.forEach((f) => f.el.remove());
    F.projectiles = []; F.tracers = []; F.particles = []; F.floats = [];
  }
  function startFight(kind) {
    const F = A.fight; if (!F) return;
    const cfg = FIGHT_CFG[kind] || FIGHT_CFG.boss;
    F.kind = kind; F.token++;
    F.bossHp = F.bossMaxHp = cfg.hp; F.playerHp = F.playerMaxHp = 100;
    F.timeLimit = cfg.time; F.timeLeft = cfg.time;
    const now = performance.now() / 1000;
    F.state = "fight"; F.startAt = now; F.endAt = cfg.time ? now + cfg.time : 0; F.nextShot = now + 1.3;
    F.nextFire = 0; F.kick = 0; F.pitchKick = 0; F.yaw = 0; F.pitch = 0; F.held = false;
    F.ammo = A.gunStats.magSize; F.reloading = false; F.rivalRating = 900 + Math.floor(Math.random() * 250);
    clearFightFx(F);
    if (F.bossHolder) { if (F.bossHolder.parent) F.bossHolder.parent.remove(F.bossHolder); disposeObj(F.bossHolder); }
    F.bossHolder = new THREE.Group(); F.bossHolder.position.set(0, 0.15, -7.8); F.group.add(F.bossHolder);
    F.bossBox = new THREE.Mesh(new THREE.BoxGeometry(2.5, cfg.height * 0.92, 2.2), new THREE.MeshBasicMaterial({ visible: false }));
    F.bossBox.position.y = cfg.height * 0.46; F.bossHolder.add(F.bossBox);
    F.bossHits = [F.bossBox];
    const others = CHARS.filter((c) => c.id !== A.charId);
    const def = others[kind === "boss" ? 0 : Math.floor(Math.random() * others.length)] || CHARS[0];
    F.rival = def;
    F.bossName = (kind === "boss" ? "Trùm: " : "Đối thủ: ") + def.name + (kind === "rank" ? " (" + F.rivalRating + " Elo)" : "");
    const resBox = $("#a3d-fresult"); if (resBox) resBox.classList.remove("show");
    updateFightHud();
    const token = F.token;
    loadCharacter({ ...def, height: cfg.height }).then((m) => {
      if (!m || !F.bossHolder || F.token !== token) return;
      F.bossHolder.add(m.root);
      m.root.traverse((o) => {
        if (o.isMesh || o.isSkinnedMesh) {
          o.frustumCulled = false;
          if (kind === "boss") {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((mm) => {
              if (mm && mm.uniforms && mm.uniforms.uTint) mm.uniforms.uTint.value.setRGB(0.92, 0.7, 0.88);
              else if (mm && mm.color) mm.color.multiply(new THREE.Color(0.86, 0.74, 0.98));
            });
          }
        }
      });
    });
  }
  function fightAim(e) {
    const F = A.fight, c = A.canvas;
    if (!F || !c) return;
    const r = c.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    F.yaw = clamp(-nx * 0.6, -0.34, 0.34);
    F.pitch = clamp(-ny * 0.46, -0.24, 0.24);
  }
  function fightReload() {
    const F = A.fight, st = A.gunStats;
    if (!F || F.reloading || F.state !== "fight") return;
    F.reloading = true; F.reloadAt = performance.now() / 1000 + st.reload;
    sfx("reload"); updateFightHud();
  }
  function fFloat(F, worldPos, text, color, size) {
    const host = $("#a3d-ffloats"); if (!host || !A.canvas) return;
    const el = document.createElement("div");
    el.className = "a3d-float"; el.textContent = text;
    el.style.color = color || "#fff"; el.style.fontSize = (size || 12) + "px";
    host.appendChild(el);
    F.floats.push({ el, pos: worldPos.clone(), born: performance.now() / 1000, life: 0.85 });
  }
  function fSpawnTracer(F, from, to, color) {
    const g = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(g, m);
    F.group.add(line);
    F.tracers.push({ line, born: performance.now() / 1000, life: 0.09 });
  }
  function fSpawnSparks(F, pos, color, count) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.05 + Math.random() * 0.06), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
      m.position.copy(pos);
      F.group.add(m);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, 0.4 + Math.random() * 0.6).normalize().multiplyScalar(1.5 + Math.random() * 3.5);
      F.particles.push({ mesh: m, vel: dir, born: performance.now() / 1000, life: 0.45 + Math.random() * 0.35 });
    }
  }
  function fightFire() {
    const F = A.fight, st = A.gunStats;
    if (!F || F.state !== "fight" || A.mode !== F.kind) return;
    const now = performance.now() / 1000;
    if (F.reloading || now < F.nextFire) return;
    if (F.ammo <= 0) { sfx("empty"); fightReload(); return; }
    F.nextFire = now + st.fireInterval; F.ammo--;
    sfx("shoot", { suppressed: A.gun.suppressor, plasma: A.gun.muzzle === "plasma" });
    const spreadRad = (st.spread * Math.PI) / 180;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(A.camera.quaternion);
    dir.x += (Math.random() - 0.5) * spreadRad * 2;
    dir.y += (Math.random() - 0.5) * spreadRad * 2;
    dir.normalize();
    const ray = new THREE.Raycaster(A.camera.position.clone(), dir, 0.2, 80);
    const hits = ray.intersectObjects(F.bossHits, false);
    const muzzleWorld = new THREE.Vector3();
    if (A.gunFlash) A.gunFlash.getWorldPosition(muzzleWorld); else A.camera.getWorldPosition(muzzleWorld);
    const end = hits.length ? hits[0].point.clone() : A.camera.position.clone().add(dir.clone().multiplyScalar(40));
    fSpawnTracer(F, muzzleWorld, end, A.gun.muzzle === "plasma" ? 0x8ef0ff : 0xffe6a7);
    if (A.gunFlash) {
      A.gunFlash.visible = true;
      A.gunFlash.scale.setScalar(0.7 + Math.random() * 0.7);
      clearTimeout(A.flashTimer);
      A.flashTimer = setTimeout(() => { if (A.gunFlash) A.gunFlash.visible = false; }, 55);
    }
    F.kick = Math.min(0.16, F.kick + 0.03 + st.recoil * 0.03);
    F.pitchKick = Math.min(0.09, F.pitchKick + 0.012 + st.recoil * 0.02);
    if (hits.length) {
      F.bossHp -= st.dmg;
      fSpawnSparks(F, hits[0].point, 0xffe6a7, 10);
      fFloat(F, hits[0].point.clone().add(new THREE.Vector3(0, 0.25, 0)), "-" + st.dmg, "#ffe6a7", 15);
      sfx("hit"); fightHitmarker();
      if (F.bossHp <= 0) { F.bossHp = 0; updateFightHud(); endFight(true); return; }
    }
    updateFightHud();
    if (F.ammo <= 0) setTimeout(() => { const f = A.fight; if (f && f.state === "fight" && !f.reloading) fightReload(); }, 280);
  }
  function endFight(win) {
    const F = A.fight; if (!F || F.state !== "fight") return;
    F.state = win ? "win" : "lose"; F.held = false;
    let sub = "";
    if (F.kind === "boss") {
      if (win) {
        F.wins++; localStorage.setItem("tm_boss_wins", String(F.wins));
        sub = `Đã hạ ${F.rival ? F.rival.name : "trùm"}! Tổng số lần thắng boss: ${F.wins}.`;
      } else sub = "Bạn gục trước trùm. Chế súng mạnh hơn rồi đấu lại nhé.";
    } else {
      const before = elo3d(), R = F.rivalRating || 1000;
      const exp = 1 / (1 + Math.pow(10, (R - before) / 400));
      const delta = Math.round(32 * ((win ? 1 : 0) - exp));
      const after = Math.max(0, before + delta);
      localStorage.setItem("tm_3d_elo", String(after));
      if (win) localStorage.setItem("tm_3d_rank_wins", String((+(localStorage.getItem("tm_3d_rank_wins") || 0)) + 1));
      sub = `Elo 3D: ${before} → ${after} (${delta >= 0 ? "+" : ""}${delta}) • Đối thủ ${R} Elo • Hạng mới: ${rank3dOf(after)}`;
    }
    const box = $("#a3d-fresult");
    if (box) {
      box.innerHTML = `
        <div class="a3d-result-card">
          <div class="a3d-result-title">${F.kind === "boss" ? "Đấu Boss" : "Đấu Rank 3D"}</div>
          <div class="a3d-result-score" style="color:${win ? "#8ef0ff" : "#ff8fa8"}">${win ? "THẮNG!" : "THUA"}</div>
          <div class="a3d-result-sub">${sub}</div>
          <div class="a3d-row" style="justify-content:center">
            <button class="a3d-btn primary" id="a3d-fagain">Đấu lại</button>
            <button class="a3d-btn" id="a3d-fback">Về xưởng súng</button>
          </div>
        </div>`;
      box.classList.add("show");
      const ag = $("#a3d-fagain", box), bk = $("#a3d-fback", box);
      if (ag) ag.onclick = () => { box.classList.remove("show"); startFight(F.kind); };
      if (bk) bk.onclick = () => { box.classList.remove("show"); A.gunMode = "build"; setMode("gun"); };
    }
    sfx(win ? "crit" : "explode");
    updateFightHud();
  }
  function updateFightHud() {
    const F = A.fight, hud = $("#a3d-fighthud");
    if (!F || !hud) return;
    const q = (k) => hud.querySelector(`[data-fh="${k}"]`);
    const set = (k, v) => { const el = q(k); if (el) el.textContent = v; };
    const wid = (k, v) => { const el = q(k); if (el) el.style.width = clamp(v, 0, 100) + "%"; };
    set("ban", F.bossName || "Đối thủ");
    wid("bhp", (F.bossHp / Math.max(1, F.bossMaxHp)) * 100);
    set("bhptext", `${Math.max(0, Math.ceil(F.bossHp))} / ${F.bossMaxHp}`);
    wid("php", (F.playerHp / Math.max(1, F.playerMaxHp)) * 100);
    set("phptext", `${Math.max(0, Math.ceil(F.playerHp))} / ${F.playerMaxHp}`);
    set("ammo", F.reloading ? "Đang nạp…" : `${F.ammo} / ${A.gunStats.magSize}`);
    set("gun", A.gun.name);
    set("elo", `${elo3d()} (${rank3dOf(elo3d())})`);
    const now = performance.now() / 1000;
    if (F.kind === "boss") set("time", F.state === "fight" ? (now - F.startAt).toFixed(1) + "s" : "--");
    else set("time", F.state === "fight" ? Math.max(0, Math.ceil(F.endAt - now)) + "s" : "--");
    const cross = $(".a3d-cross", hud);
    if (cross) cross.style.setProperty("--gap", (8 + A.gunStats.spread * 9 + F.kick * 90).toFixed(1) + "px");
  }
  function updateFightTick(dt) {
    const F = A.fight;
    if (!F) return;
    const now = performance.now() / 1000;
    F.kick *= Math.pow(0.0009, dt);
    F.pitchKick *= Math.pow(0.002, dt);
    if (A.mode === "boss" || A.mode === "rank") {
      if (F.state === "fight") {
        const cfg = FIGHT_CFG[F.kind];
        if (F.timeLimit && now >= F.endAt) endFight(false);
        if (F.held && A.gunStats.auto) fightFire();
        if (now >= F.nextShot && F.state === "fight") {
          F.nextShot = now + cfg.shotEvery * (0.85 + Math.random() * 0.3);
          const from = new THREE.Vector3();
          if (F.bossHolder) F.bossHolder.getWorldPosition(from);
          from.y += cfg.height * 0.6;
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), new THREE.MeshBasicMaterial({ color: cfg.orb }));
          orb.position.copy(from);
          F.group.add(orb);
          const dir = A.camera.position.clone().sub(from).normalize();
          F.projectiles.push({ mesh: orb, vel: dir.multiplyScalar(cfg.orbSpeed), born: now, dmg: cfg.shotDmg });
          sfx("reload");
        }
        if (F.bossHolder) {
          const tm = now - F.startAt;
          F.bossHolder.position.x = Math.sin(tm * cfg.moveSpd + F.ph) * cfg.moveAmp;
          F.bossHolder.position.y = 0.15 + Math.abs(Math.sin(tm * cfg.moveSpd * 2.1)) * 0.25;
          F.bossHolder.rotation.y = Math.sin(tm * cfg.moveSpd + F.ph) * 0.35;
          F.bossHolder.rotation.z = Math.sin(tm * cfg.moveSpd * 0.9) * 0.05;
        }
        if (F.reloading && now >= F.reloadAt) { F.reloading = false; F.ammo = A.gunStats.magSize; updateFightHud(); }
      }
      F.projectiles = F.projectiles.filter((p) => {
        p.mesh.position.addScaledVector(p.vel, dt);
        if (F.state === "fight" && p.mesh.position.distanceTo(A.camera.position) < 1.25) {
          F.playerHp = Math.max(0, F.playerHp - p.dmg);
          fSpawnSparks(F, p.mesh.position, 0xff5c7a, 10);
          fFloat(F, new THREE.Vector3(0, 1.7, 8), "-" + p.dmg, "#ff8fa8", 16);
          F.group.remove(p.mesh); disposeObj(p.mesh); sfx("explode");
          if (F.playerHp <= 0) endFight(false);
          return false;
        }
        if (now - p.born > 6) { F.group.remove(p.mesh); disposeObj(p.mesh); return false; }
        p.mesh.scale.setScalar(1 + Math.sin(now * 18 + p.born) * 0.12);
        return true;
      });
      F.tracers = F.tracers.filter((tr) => {
        const age = now - tr.born;
        if (age > tr.life) { F.group.remove(tr.line); tr.line.geometry.dispose(); tr.line.material.dispose(); return false; }
        tr.line.material.opacity = 0.85 * (1 - age / tr.life);
        return true;
      });
      F.particles = F.particles.filter((p) => {
        const age = now - p.born;
        if (age > p.life) { F.group.remove(p.mesh); disposeObj(p.mesh); return false; }
        p.vel.y -= 6.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(Math.max(0.05, 1 - age / p.life));
        p.mesh.material.opacity = Math.max(0, 1 - age / p.life);
        return true;
      });
      F.floats = F.floats.filter((f) => {
        const age = now - f.born;
        if (age > f.life) { f.el.remove(); return false; }
        const v = f.pos.clone().project(A.camera);
        const w = A.canvas.clientWidth, h = A.canvas.clientHeight;
        f.el.style.transform = `translate(-50%,-50%) translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h - age * 46}px)`;
        f.el.style.opacity = String(clamp(1 - age / f.life, 0, 1));
        return true;
      });
      updateFightHud();
    }
  }
  function fightHitmarker() {
    const h = $("#a3d-fhit"); if (!h) return;
    h.classList.add("show");
    clearTimeout(fightHitmarker.t);
    fightHitmarker.t = setTimeout(() => h.classList.remove("show"), 140);
  }

  /* ---------------- HUD ---------------- */
  function updateRangeHud() {
    const R = A.range;
    if (!R) return;
    const hud = $("#a3d-rangehud");
    if (!hud) return;
    $("[data-rh=score]", hud).textContent = fmt(R.score);
    $("[data-rh=best]", hud).textContent = fmt(R.best);
    $("[data-rh=combo]", hud).textContent = "x" + R.combo;
    $("[data-rh=ammo]", hud).textContent = R.reloading ? "Đang nạp…" : `${R.ammo} / ${A.gunStats.magSize}`;
    $("[data-rh=time]", hud).textContent = R.started ? Math.max(0, Math.ceil(R.timeLeft)) + "s" : "60s";
    const nameEl = $("[data-rh=name]", hud);
    if (nameEl) nameEl.textContent = A.gun.name;
    const cross = $(".a3d-cross", hud);
    if (cross) {
      const spreadPx = 8 + A.gunStats.spread * 9 + R.kick * 90;
      cross.style.setProperty("--gap", spreadPx.toFixed(1) + "px");
    }
  }
  function updateStockHud() {
    const el = $("#a3d-stockhud");
    if (!el) return;
    const s = A.stock;
    const st = curStockStyle();
    const chips = STOCK_STYLES.map((k, i) => `<button class="a3d-chip ${i === s.style ? "on" : ""}" data-st="${i}" title="${k.name}"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${k.tint};margin-right:5px;vertical-align:middle"></i>${k.name}</button>`).join("");
    el.innerHTML = `
      <div class="a3d-row">
        <b>Tất chân</b>
        <span class="a3d-badge">${st.name}</span>
        <span class="a3d-badge">Vết rách ${s.records.length}/${TEARS}</span>
        <span class="a3d-badge">Cổ tất tụt ${Math.round(s.hem * 100)}%</span>
      </div>
      <div class="a3d-chips" style="margin-top:6px">${chips}</div>
      <div class="a3d-row" style="margin-top:6px">
        <button class="a3d-btn" id="a3d-st-tear">Xé thử một đường</button>
        <button class="a3d-btn" id="a3d-st-undo">Vá vết cuối</button>
        <button class="a3d-btn" id="a3d-st-cuff">Kéo tất lên</button>
        <button class="a3d-btn ghost" id="a3d-st-repair">Vá lại</button>
      </div>
      <div class="a3d-strain"><i id="a3d-strain-bar"></i></div>
      <p class="a3d-note">Kéo mặt tất để giãn (${st.name}, độ bền ${st.elastic.toFixed(1)} — càng cao càng khó rách), kéo đủ mạnh sẽ rách; kéo mép cổ tất xuống để tụt tất; thả tay tất đàn hồi, kéo ra ngoài tất để xoay camera. Atlas rách port từ LcL-SilkAndShade (MIT).</p>`;
    wireStockHud();
  }
  function wireStockHud() {
    document.querySelectorAll("#a3d-stockhud [data-st]").forEach((b) => {
      b.onclick = () => { applyStockStyle(+b.dataset.st); sfx("click"); };
    });
    const tr = $("#a3d-st-tear");
    if (tr) tr.onclick = () => {
      // Chọn chân ngẫu nhiên và mặt tất đang quay về phía camera.
      const camU = Math.atan2(A.camera.position.x, A.camera.position.z) / (Math.PI * 2);
      const u = ((camU + 0.5 + (Math.random() - 0.5) * 0.16) % 1 + 1) % 1;
      const top = 1 - A.stock.hem * 0.42;
      const v = clamp(top - 0.16 - Math.random() * Math.min(0.5, top - 0.22), 0.12, Math.max(0.14, top - 0.1));
      const ang = (Math.random() - 0.5) * 1.3 + Math.PI / 2;
      addTear(u, v, Math.cos(ang), Math.sin(ang), 0.82 / Math.max(0.5, curStockStyle().elastic), null, Math.random() < 0.5 ? 0 : 1);
      sfx("tear");
    };
    const un = $("#a3d-st-undo");
    if (un) un.onclick = () => { A.stock.records.pop(); rebuildDamage(); updateStockHud(); sfx("snap"); };
    const cf = $("#a3d-st-cuff");
    if (cf) cf.onclick = () => { A.stock.hem = 0; updateStockHud(); sfx("rustle", { level: 0.4 }); };
    const rp = $("#a3d-st-repair");
    if (rp) rp.onclick = () => {
      A.stock.records = []; A.stock.hem = 0;
      rebuildDamage(); updateStockHud(); sfx("snap");
    };
  }
  function setPanel(html) {
    const el = $("#a3d-panel");
    if (el) el.innerHTML = html;
  }
  function updateHint(text) {
    const h = $("#a3d-hint");
    if (h) h.textContent = text;
  }

  /* ---------------- nhân vật ---------------- */
  function disposeCharacter() {
    resetTouchState();
    disposeStockings();
    if (A.aronaGroup) {
      if (A.aronaGroup.parent) A.aronaGroup.parent.remove(A.aronaGroup);
      disposeObj(A.aronaGroup);
    }
    A.legGroup = null; A.aronaGroup = null; A.arona = null;
    A.stockMats = []; A.damages = []; A.damageTexs = [];
    A.stock.records = []; A.stock.dragging = false; A.stock.dragRec = null; A.stock.hem = 0; A.stock.mode = "";
    A.stock.fx.forEach((p) => { if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh); disposeObj(p.mesh); });
    A.stock.fx = [];
  }
  function loadCurrentCharacter() {
    if (A.legGroup === "loading") return;
    const def = CHAR_BY_ID[A.charId] || CHARS[0];
    A.charId = def.id;
    A.legGroup = "loading";
    if (A.fight && A.fight.group && A.fight.group.visible) A.fight.group.visible = false;
    loadCharacter(def).then((m) => {
      A.legGroup = null;
      if (!m || !A.scene) return;
      A.arona = m; A.charFacing = m.facing;
      const g = new THREE.Group();
      g.add(m.root);
      g.add(makeContactShadow(0.95));
      A.aronaGroup = g;
      A.scene.add(g);
      buildAronaStockings(m.root, g);
      applyStockStyle(A.stock.style);
      setupTouchCharacter(m);
      if (A.mode === "stocking") setMode("stocking");
      else if (A.mode === "touch") setMode("touch");
      else if (A.mode === "gun") setMode("gun");
      else if (A.mode === "boss" || A.mode === "rank") { if (A.fight) A.fight.group.visible = true; }
      else setMode("arona");
    });
  }
  function switchCharacter(id) {
    if (!CHAR_BY_ID[id] || id === A.charId) return;
    localStorage.setItem("tm_char3d", id);
    A.charId = id;
    disposeCharacter();
    loadCurrentCharacter();
    const panel = $("#a3d-panel");
    if (panel && A.mode === "arona") setMode("arona");
    sfx("click");
  }

  /* ---------------- mode switching ---------------- */
  function setMode(mode) {
    A.mode = mode;
    // Rời tab Tương tác thì mang giầy lại ngay để các chế độ khác không có giầy nằm dưới sàn.
    if (mode !== "touch" && A.touch && A.touch.shoes && A.touch.shoes.off) toggleShoes(false, true);
    document.querySelectorAll(".a3d-tabs [data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    const root = $(".a3d");
    if (!root) return;
    root.dataset.mode = mode;
    if (A.pedestal) A.pedestal.visible = mode === "gun" && A.gunMode === "build";
    if (A.legGroup && A.legGroup !== "loading") syncStockVisibility();
    if (A.range) { A.range.group.visible = mode === "gun" && A.gunMode === "range"; }
    if (A.fight) A.fight.group.visible = mode === "boss" || mode === "rank";
    if (A.viewGun) A.viewGun.visible = (mode === "gun" && A.gunMode === "range") || ((mode === "boss" || mode === "rank") && !!A.fight);
    const fh = $("#a3d-fighthud"); if (fh) fh.classList.toggle("show", mode === "boss" || mode === "rank");
    if (A.stars) A.stars.visible = true;
    // Arona: đứng cạnh bục súng / ngắm bên hông sân bắn / trung tâm ở chế độ xem
    if (A.aronaGroup) {
      if (mode === "arona" || mode === "touch") {
        A.aronaGroup.position.set(0, 0.25, 0);
        A.aronaGroup.rotation.set(0, 0.05, 0);
        A.aronaGroup.scale.setScalar(1);
        A.aronaGroup.visible = true;
      } else if (mode === "boss" || mode === "rank") {
        A.aronaGroup.visible = false;
      } else if (mode === "stocking") {
        A.aronaGroup.position.set(0, 0.25, 0);
        A.aronaGroup.rotation.set(0, -0.12, 0);
        A.aronaGroup.scale.setScalar(1);
        A.aronaGroup.visible = true;
      } else if (mode === "gun" && A.gunMode === "build") {
        A.aronaGroup.position.set(-2.0, 0.25, -1.2);
        A.aronaGroup.rotation.set(0, 0.55, 0);
        A.aronaGroup.scale.setScalar(0.6);
        A.aronaGroup.visible = true;
      } else {
        A.aronaGroup.position.set(-5.6, 0.25, 1.6);
        A.aronaGroup.rotation.set(0, 0.55, 0);
        A.aronaGroup.scale.setScalar(0.85);
        A.aronaGroup.visible = true;
      }
    }
    A.camera.position.set(0, 1.7, 9);
    A.camera.rotation.set(0, 0, 0);
    A.camera.fov = 55; A.camera.updateProjectionMatrix();
    if (mode === "arona") { A.orbit.yaw = 0.35; A.orbit.pitch = 0.06; A.orbit.dist = 5.4; A.orbit.targetY = 1.65; A.orbit.auto = true; }
    else if (mode === "touch") { A.orbit.yaw = 0.22; A.orbit.pitch = 0.05; A.orbit.dist = 4.7; A.orbit.targetY = 1.62; A.orbit.minDist = 2.2; A.orbit.maxDist = 8.5; A.orbit.auto = false; }
    else if (mode === "stocking") { A.orbit.yaw = 0.2; A.orbit.pitch = 0.04; A.orbit.dist = 3.6; A.orbit.targetY = 1.15; A.orbit.minDist = 0.9; A.orbit.maxDist = 5; A.orbit.auto = false; }
    else if (mode === "gun" && A.gunMode === "build") { A.orbit.yaw = -0.55; A.orbit.pitch = 0.2; A.orbit.dist = 2.85; A.orbit.targetY = 1.15; A.orbit.minDist = 1.4; A.orbit.maxDist = 4.6; A.orbit.auto = true; }
    if (mode === "arona") { A.orbit.minDist = 2.4; A.orbit.maxDist = 8.5; }
    const rh = $("#a3d-rangehud"), sh = $("#a3d-stockhud"), pn = $("#a3d-panel");
    if (rh) rh.classList.toggle("show", mode === "gun" && A.gunMode === "range");
    if (sh) sh.classList.toggle("show", mode === "stocking");
    if (pn) pn.classList.toggle("show", (mode === "arona") || (mode === "touch") || (mode === "gun" && A.gunMode === "build"));
    if (mode === "boss" || mode === "rank") {
      updateHint("Di chuột để ngắm • giữ chuột / phím cách để bắn • R để nạp");
      if (!A.fight || A.fight.kind !== mode || A.fight.state !== "fight") startFight(mode);
      else updateFightHud();
      return;
    }
    if (mode === "arona") {
      updateHint("Kéo để xoay nhân vật • lăn chuột để zoom");
      const def = CHAR_BY_ID[A.charId] || CHARS[0];
      const charBtns = CHARS.map((c) => `<button class="a3d-chip ${A.charId === c.id ? "on" : ""}" data-char="${c.id}">${c.name}</button>`).join("");
      setPanel(`
        <div class="a3d-card">
          <b>Nhân vật 3D</b>
          <label class="a3d-lab">Chọn nhân vật</label>
          <div class="a3d-chips">${charBtns}</div>
          <p class="a3d-note">${def.credit}. Mô hình có xương nhưng không kèm animation, nên app tự diễn chuyển động thở, nghiêng đầu, tóc và vòng hào quang.</p>
          <div class="a3d-row">
            <button class="a3d-btn" id="a3d-ar-spin">Tự xoay: BẬT</button>
            <button class="a3d-btn" id="a3d-ar-front">Nhìn chính diện</button>
          </div>
        </div>`);
      document.querySelectorAll("#a3d-panel [data-char]").forEach((b) => { b.onclick = () => switchCharacter(b.dataset.char); });
      const sp = $("#a3d-ar-spin");
      if (sp) { sp.textContent = "Tự xoay: " + (A.orbit.auto !== false ? "BẬT" : "TẮT"); sp.onclick = () => { A.orbit.auto = A.orbit.auto === false; sp.textContent = "Tự xoay: " + (A.orbit.auto !== false ? "BẬT" : "TẮT"); }; }
      const fr = $("#a3d-ar-front");
      if (fr) fr.onclick = () => { A.orbit.yaw = 0; A.orbit.pitch = 0.04; A.orbit.auto = false; if (sp) sp.textContent = "Tự xoay: TẮT"; };
    } else if (mode === "touch") {
      updateHint(TOUCH_HINT);
      A.orbit.auto = false;
      if (A.legGroup && A.legGroup !== "loading") syncStockVisibility();
      updateTouchHud();
    } else if (mode === "stocking") {
      updateHint("Kéo mặt tất để giãn • kéo mạnh để rách • kéo cổ tất để tụt");
      setPanel(``);
      updateStockHud();
      applyStockStyle(A.stock.style);
    } else {
      updateHint(A.gunMode === "range" ? "Di chuột để ngắm • giữ chuột / phím cách để bắn • R để nạp" : "Kéo để xoay súng • chỉnh thông số bên phải");
      A.gunMode = A.gunMode || "build";
      refreshGunPanel();
    }
  }
  function enterRange() {
    A.gunMode = "range";
    const R = A.range;
    if (!R) return;
    R.score = 0; R.combo = 0; R.maxCombo = 0; R.timeLeft = 60; R.started = false; R.startedAt = 0; R.ended = false;
    R.ammo = A.gunStats.magSize; R.reloading = false; R.nextFire = 0; R.kick = 0; R.pitchKick = 0;
    R.yaw = 0; R.pitch = 0;
    R.targets.forEach((t) => { t.deadAt = 0; t.dead = true; respawnTarget(R, t); });
    ensureTargets(performance.now() / 1000);
    buildViewGun();
    const end = $("#a3d-result");
    if (end) end.classList.remove("show");
    setMode("gun");
    updateRangeHud();
    const pn = $("#a3d-panel"); if (pn) pn.classList.remove("show");
    const rh = $("#a3d-rangehud"); if (rh) rh.classList.add("show");
    updateHint("Di chuột để ngắm • giữ chuột / phím cách để bắn • R để nạp");
  }
  function leaveRange() {
    A.gunMode = "build";
    const R = A.range;
    if (R && A.range.ended) void 0;
    setMode("gun");
  }
  function endRange() {
    const R = A.range;
    if (!R || R.ended) return;
    R.ended = true;
    if (R.score > R.best) { R.best = R.score; localStorage.setItem("tm_range_best", String(R.score)); }
    const box = $("#a3d-result");
    if (box) {
      box.innerHTML = `
        <div class="a3d-result-card">
          <div class="a3d-result-title">Hết giờ!</div>
          <div class="a3d-result-score">${fmt(R.score)} điểm</div>
          <div class="a3d-result-sub">Kỷ lục: ${fmt(R.best)} • Chuỗi dài nhất: x${R.maxCombo} • Súng: ${String(A.gun.name).replace(/</g, "&lt;")}</div>
          <div class="a3d-row" style="justify-content:center">
            <button class="a3d-btn primary" id="a3d-again">Bắn lại</button>
            <button class="a3d-btn" id="a3d-backbuild">Về xưởng súng</button>
          </div>
        </div>`;
      box.classList.add("show");
      const ag = $("#a3d-again", box), bb = $("#a3d-backbuild", box);
      if (ag) ag.onclick = () => { box.classList.remove("show"); enterRange(); };
      if (bb) bb.onclick = () => { box.classList.remove("show"); leaveRange(); };
    }
    updateRangeHud();
  }

  /* ---------------- gun panel wiring ---------------- */
  function wireGunPanel() {
    const el = $("#a3d-panel");
    if (!el) return;
    const upd = (patch) => {
      Object.assign(A.gun, patch);
      A.gunStats = gunStats(A.gun);
      rebuildGun();
      refreshGunPanel();
    };
    el.querySelectorAll("[data-color]").forEach((b) => { b.onclick = () => upd({ color: +b.dataset.color }); });
    el.querySelectorAll("[data-scope]").forEach((b) => { b.onclick = () => upd({ scope: b.dataset.scope }); });
    el.querySelectorAll("[data-muzzle]").forEach((b) => { b.onclick = () => upd({ muzzle: b.dataset.muzzle }); });
    const barrel = $("#a3d-gun-barrel", el);
    if (barrel) {
      barrel.oninput = () => { A.gun.barrel = +barrel.value; A.gunStats = gunStats(A.gun); rebuildGun(); refreshLiveStats(); };
    }
    const mag = $("#a3d-gun-mag", el);
    if (mag) {
      mag.oninput = () => { A.gun.mag = +mag.value; A.gunStats = gunStats(A.gun); rebuildGun(); refreshLiveStats(); };
    }
    const nm = $("#a3d-gun-name", el);
    if (nm) nm.oninput = () => { A.gun.name = nm.value.slice(0, 24); };
    const stock = $("#a3d-gun-stock", el); if (stock) stock.onclick = () => upd({ stock: !A.gun.stock });
    const laser = $("#a3d-gun-laser", el); if (laser) laser.onclick = () => upd({ laser: !A.gun.laser });
    const sup = $("#a3d-gun-sup", el); if (sup) sup.onclick = () => upd({ suppressor: !A.gun.suppressor });
    const rnd = $("#a3d-gun-rand", el);
    if (rnd) rnd.onclick = () => {
      const r = Math.random;
      upd({
        color: Math.floor(r() * PALETTES.length), barrel: +r().toFixed(2), mag: +r().toFixed(2),
        scope: ["none", "reddot", "scope"][Math.floor(r() * 3)],
        muzzle: ["brake", "flare", "plasma", "none"][Math.floor(r() * 4)],
        stock: r() > 0.3, laser: r() > 0.5, suppressor: r() > 0.65,
        name: ["Arona", "Thỏ Tinh Vân", "Halo", "Sao Băng", "Túc Mệnh"][Math.floor(r() * 5)] + " MK-" + (Math.floor(r() * 9) + 1),
      });
      sfx("reload");
    };
    const go = $("#a3d-gun-go", el);
    if (go) go.onclick = () => { sfx("click"); enterRange(); };
    void upd;
  }
  function refreshLiveStats() {
    const el = $("#a3d-stats");
    if (el && A.gunStats) el.innerHTML = gunStatRows(A.gunStats);
    const lab = document.querySelectorAll("#a3d-panel .a3d-lab");
    if (lab[2]) lab[2].textContent = `Nòng: ${Math.round(30 + A.gun.barrel * 70)}%`;
    if (lab[3]) lab[3].textContent = `Băng đạn: ${Math.round(A.gun.mag * 100)}%`;
  }

  /* ---------------- scene init ---------------- */
  function disposeObj(o) {
    if (!o) return;
    o.traverse((n) => {
      if (n.geometry) n.geometry.dispose();
      if (n.material) {
        const ms = Array.isArray(n.material) ? n.material : [n.material];
        ms.forEach((m) => { if (m && m.map) m.map.dispose(); if (m && m.dispose) m.dispose(); });
      }
    });
  }
  function buildStars() {
    const pos = [];
    for (let i = 0; i < 700; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(40 + Math.random() * 60);
      pos.push(v.x, v.y, v.z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xfff5db, size: 0.42, transparent: true, opacity: 0.9 }));
  }
  function setupScene() {
    const T = THREE;
    const scene = new T.Scene();
    A.scene = scene;
    const camera = new T.PerspectiveCamera(50, 1, 0.05, 200);
    A.camera = camera;
    scene.add(camera);
    A.stars = buildStars();
    scene.add(A.stars);
    // đèn
    scene.add(new T.HemisphereLight(0xfff1ff, 0x2a2350, 0.95));
    const key = new T.DirectionalLight(0xfff3e0, 1.15); key.position.set(4, 8, 6); scene.add(key);
    const rim = new T.DirectionalLight(0x9fd8ff, 0.7); rim.position.set(-5, 4, -5); scene.add(rim);
    // đảo nền
    const island = new T.Group();
    const plate = new T.Mesh(new T.CylinderGeometry(3.1, 2.6, 0.22, 48), new T.MeshStandardMaterial({ color: 0x2a2550, metalness: 0.45, roughness: 0.45, transparent: true, opacity: 0.88 }));
    plate.position.y = -0.11; island.add(plate);
    const rimRing = new T.Mesh(new T.TorusGeometry(3.1, 0.045, 8, 80), new T.MeshBasicMaterial({ color: 0xf2cb6c, transparent: true, opacity: 0.8 }));
    rimRing.rotation.x = Math.PI / 2; island.add(rimRing);
    const innerRing = new T.Mesh(new T.TorusGeometry(1.9, 0.02, 6, 70), new T.MeshBasicMaterial({ color: 0x7ae2f5, transparent: true, opacity: 0.6 }));
    innerRing.rotation.x = Math.PI / 2; innerRing.position.y = 0.02; island.add(innerRing);
    scene.add(island);
    // trụ đèn pha lê quanh đảo
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const gem = new T.Mesh(new T.OctahedronGeometry(0.16), new T.MeshStandardMaterial({ color: i % 2 ? 0x7ae2f5 : 0xc39bff, emissive: i % 2 ? 0x2f8fb8 : 0x7c5cff, emissiveIntensity: 0.9, flatShading: true }));
      gem.position.set(Math.cos(a) * 3.9, 1.1 + Math.sin(i * 1.7) * 0.5, Math.sin(a) * 3.9);
      gem.scale.y = 1.8; gem.userData.baseY = gem.position.y; gem.userData.ph = i;
      island.add(gem);
    }
    // tất
    // (tất giờ đắp lên chân Arona trong buildAronaStockings)
    // bục trưng bày súng
    const ped = new T.Group();
    const base = new T.Mesh(new T.CylinderGeometry(0.62, 0.72, 0.28, 40), new T.MeshStandardMaterial({ color: 0x34305f, metalness: 0.6, roughness: 0.35 }));
    base.position.y = 0.14; ped.add(base);
    const top = new T.Mesh(new T.CylinderGeometry(0.66, 0.66, 0.05, 40), new T.MeshStandardMaterial({ color: 0x8ef0ff, metalness: 0.5, roughness: 0.2, emissive: 0x2f9fcf, emissiveIntensity: 0.35 }));
    top.position.y = 0.3; ped.add(top);
    ped.position.set(-0.05, 0.14, 0);
    ped.visible = false;
    A.pedestal = ped;
    scene.add(ped);
    // sân bắn
    A.range = null;
    const range = buildRange();
    range.group.visible = false;
    scene.add(range.group);
    // sân đấu boss / rank
    buildFight();
    scene.add(A.fight.group);
    // pháo sáng hạt
    A.gun = cfgDefault();
    A.gunStats = gunStats(A.gun);
    // camera controls
    const c = A.canvas;
    const ndc = new T.Vector2();
    const raycaster = new T.Raycaster();
    const onDown = (e) => {
      if (A.mode === "gun" && A.gunMode === "range") {
        if (e.button === 2) return;
        mouseToAim(e);
        A.range.held = true;
        fire();
        return;
      }
      if ((A.mode === "boss" || A.mode === "rank") && A.fight) {
        if (e.button === 2 || A.fight.state !== "fight") return;
        fightAim(e);
        A.fight.held = true;
        fightFire();
        try { c.setPointerCapture(e.pointerId); } catch {}
        return;
      }
      if (A.mode === "touch" && A.arona && A.touch && A.touch.targets && A.touch.targets.length && e.button === 0) {
        const pick = touchPick(e);
        if (pick && pick.vung) {
          A.orbit.drag = false;
          touchDown(pick, e);
          try { c.setPointerCapture(e.pointerId); } catch {}
          return;
        }
      }
      A.orbit.drag = true; A.orbit.x = e.clientX; A.orbit.y = e.clientY;
      A.orbit.auto = false;
      if (A.mode === "stocking") {
        const r = c.getBoundingClientRect();
        ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        ndc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(A.stockMeshes.filter(Boolean), false);
        if (hits.length && hits[0].uv) {
          const uv = hits[0].uv;
          const hitMesh = hits[0].object;
          const top = 1 - A.stock.hem * 0.42;
          A.orbit.drag = false; // đang kéo vải thì không xoay camera
          A.stock.mode = uv.y > top - 0.1 ? "hem" : "fabric";
          A.stock.hemStart = A.stock.hem;
          A.stock.hit = hits[0].point.clone();
          A.stock.dragging = true;
          A.stock.startX = e.clientX; A.stock.startY = e.clientY;
          A.stock.uv = { x: ((uv.x % 1) + 1) % 1, y: uv.y };
          A.stock.pinchU = uv.x;
          A.stock.pinchV = uv.y;
          A.stock.leg = (hitMesh && hitMesh.userData.leg) || 0;
          A.stock.dragRec = null;
          A.stock.dirtyDrag = false;
          A.stock.pinchAmt = A.stock.mode === "fabric" ? 0.25 : 0.3;
          A.stock.pull.set(0, 0, 0);
          A.stock.strain = 0;
        }
      }
      try { c.setPointerCapture(e.pointerId); } catch {}
    };
    const onMove = (e) => {
      if (A.mode === "gun" && A.gunMode === "range") { mouseToAim(e); return; }
      if ((A.mode === "boss" || A.mode === "rank") && A.fight) { fightAim(e); return; }
      if (A.mode === "touch" && A.touch && A.touch.active) { touchMove(e); return; }
      if (A.orbit.drag) {
        const dx = e.clientX - A.orbit.x, dy = e.clientY - A.orbit.y;
        A.orbit.x = e.clientX; A.orbit.y = e.clientY;
        A.orbit.yaw -= dx * 0.008;
        A.orbit.pitch = clamp(A.orbit.pitch + dy * 0.006, -0.35, 0.9);
      }
      if (A.stock.dragging && A.stock.uv) {
        const dx = e.clientX - A.stock.startX, dy = e.clientY - A.stock.startY;
        if (A.stock.mode === "hem") {
          // kéo cổ tất xuống (dy > 0) hoặc kéo lên (dy < 0)
          A.stock.hem = clamp(A.stock.hemStart + dy / 260, 0, 1);
          A.stock.pinchU = A.stock.uv.x; A.stock.pinchV = 1 - A.stock.hem * 0.42 - 0.02; A.stock.pinchAmt = 0.3;
          A.stock.pull.set(0, -A.stock.hem * 0.004, 0);
          const hb = $("#a3d-strain-bar");
          if (hb) hb.style.width = Math.round(A.stock.hem * 100) + "%";
          const nowH = performance.now() / 1000;
          if (nowH - A.stock.lastRustle > 0.16) { A.stock.lastRustle = nowH; sfx("rustle", { level: 0.35 + 0.4 * A.stock.hem }); }
          return;
        }
        const len = Math.hypot(dx, dy);
        const strain = clamp(len / 150, 0, 1);
        const st = curStockStyle();
        A.stock.strain = strain;
        A.stock.pinchAmt = 0.22 + strain * 1.1;
        // hướng kéo trong không gian của Arona
        A.stock.pull.set(dx * 0.0016, -dy * 0.0016, dx * 0.0006);
        const nowS = performance.now() / 1000;
        if (strain > 0.05 && nowS - A.stock.lastRustle > 0.13) { A.stock.lastRustle = nowS; sfx("rustle", { level: strain }); }
        const thr = 0.2 * (st.elastic || 1);
        if (strain > thr && A.stock.uv) {
          const u0 = ((A.stock.uv.x % 1) + 1) % 1;
          const v0 = A.stock.uv.y;
          const tearStrain = clamp(strain / Math.max(0.3, st.elastic || 1), 0, 1);
          if (!A.stock.dragRec) {
            A.stock.dragRec = addTear(u0, v0, dx, -dy, tearStrain, null, A.stock.leg);
            sfx("tear"); stockTearParticles();
          } else {
            const rec = A.stock.dragRec;
            if (tearStrain > rec.strain + 0.02) {
              rec.strain = tearStrain; rec.pullX = dx; rec.pullY = -dy;
              A.stock.dirtyDrag = true;
            }
          }
        }
        const bar = $("#a3d-strain-bar");
        if (bar) bar.style.width = Math.round(strain * 100) + "%";
      }
    };
    const onUp = (e) => {
      if (A.mode === "touch" && A.touch && A.touch.active) {
        touchUp(); A.orbit.drag = false;
        try { c.releasePointerCapture(e.pointerId); } catch {}
        return;
      }
      A.orbit.drag = false;
      if (A.stock.dragging) {
        const wasHem = A.stock.mode === "hem";
        A.stock.dragging = false; A.stock.mode = ""; A.stock.pinchAmt = 0; A.stock.pull.set(0, 0, 0); A.stock.strain = 0;
        if (A.stock.dragRec && A.stock.dirtyDrag) { A.stock.dirtyDrag = false; rebuildDamage(); }
        A.stock.dragRec = null;
        const bar = $("#a3d-strain-bar"); if (bar) bar.style.width = "0%";
        if (wasHem) updateStockHud();
        try { c.releasePointerCapture(e.pointerId); } catch {}
      }
      if (A.mode === "gun" && A.gunMode === "range") {
        A.range.held = false;
        try { c.releasePointerCapture(e.pointerId); } catch {}
      }
      if ((A.mode === "boss" || A.mode === "rank") && A.fight) {
        A.fight.held = false;
        try { c.releasePointerCapture(e.pointerId); } catch {}
      }
    };
    c.addEventListener("pointerdown", onDown);
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerup", onUp);
    c.addEventListener("pointercancel", onUp);
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("wheel", (e) => {
      if (A.mode === "gun" && A.gunMode === "range") return;
      if (A.mode === "boss" || A.mode === "rank") return;
      e.preventDefault();
      A.orbit.dist = clamp(A.orbit.dist * (1 + Math.sign(e.deltaY) * 0.1), A.orbit.minDist || 1.2, A.orbit.maxDist || 9);
    }, { passive: false });
    // phím tắt
    A.onKey = (e) => {
      const rangeMode = A.mode === "gun" && A.gunMode === "range";
      const fightMode = (A.mode === "boss" || A.mode === "rank") && A.fight;
      if (!rangeMode && !fightMode) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "KeyR") { e.preventDefault(); if (fightMode) fightReload(); else startReload(); }
      if (e.code === "Space") { e.preventDefault(); if (!e.repeat) { if (fightMode) fightFire(); else fire(); } }
    };
    window.addEventListener("keydown", A.onKey);
    // Nhân vật
    A.orbit.auto = true;
    loadCurrentCharacter();
    A.pedestal.add(buildGunMesh(A.gun));
    A.gunMesh = A.pedestal.children[A.pedestal.children.length - 1];
    ensureTargets(0);
    setMode("arona");
  }

  function resize() {
    if (!A.renderer || !A.canvas) return;
    const w = A.host.clientWidth || 640, h = A.host.clientHeight || 420;
    A.renderer.setSize(w, h, false);
    A.camera.aspect = w / Math.max(1, h);
    A.camera.updateProjectionMatrix();
  }
  function updateCamera(dt) {
    const o = A.orbit;
    if ((A.mode === "boss" || A.mode === "rank") && A.fight) {
      const F = A.fight;
      o.auto = false;
      A.camera.position.set(F.yaw * 0.5, 1.72 - F.kick * 0.02, 8.6);
      A.camera.fov = A.gun.scope === "scope" ? 40 : 56;
      A.camera.updateProjectionMatrix();
      A.camera.lookAt(A.camera.position.x + F.yaw * 7.5, 2.45 + F.pitch * 4.0 - F.pitchKick, -7.8);
      if (A.viewGun) {
        const scoped = A.gun.scope !== "none";
        A.viewGun.position.set(0.34 - F.kick * 0.28, -0.3 + F.kick * 0.12 + F.pitchKick * 0.8, -0.62 + F.kick * 1.5 - (scoped ? 0.06 : 0));
        A.viewGun.rotation.set(0.02 + F.kick * 0.55, 0.06, F.kick * 0.18);
        A.viewGun.visible = true;
      }
      return;
    }
    if (A.mode === "gun" && A.gunMode === "range") {
      const R = A.range;
      o.auto = false;
      A.camera.position.set(R.yaw * 0.6, 1.72, 8.6);
      A.camera.fov = A.gun.scope === "scope" ? 38 : 55;
      A.camera.updateProjectionMatrix();
      const ty = 1.72 + R.pitch * 2.2 - R.pitchKick;
      A.camera.lookAt(A.camera.position.x + R.yaw * 1.9, ty, -8);
      if (A.viewGun) {
        const base = { x: 0.34, y: -0.3, z: -0.62 };
        const scoped = A.gun.scope !== "none";
        A.viewGun.position.set(base.x - R.kick * 0.28, base.y + R.kick * 0.12 + R.pitchKick * 0.8, base.z + R.kick * 1.5 - (scoped ? 0.06 : 0));
        A.viewGun.rotation.set(0.02 + R.kick * 0.55, 0.06, R.kick * 0.18);
        A.viewGun.visible = true;
      }
      return;
    }
    if (A.viewGun) A.viewGun.visible = false;
    const targetY = o.targetY;
    if (o.auto !== false && A.mode !== "stocking") o.yaw += dt * 0.28;
    A.camera.fov = 48; A.camera.updateProjectionMatrix();
    const cy = Math.cos(o.pitch) * o.dist;
    A.camera.position.set(Math.sin(o.yaw) * cy, targetY + Math.sin(o.pitch) * o.dist + 0.15, Math.cos(o.yaw) * cy);
    A.camera.lookAt(0, targetY, 0);
  }
  function tick(ms) {
    if (!A.running) return;
    A.raf = requestAnimationFrame(tick);
    const now = ms / 1000;
    const dt = Math.min(0.05, now - (A.last || now));
    A.last = now; A.t += dt;
    const tt = A.t;
    updateCamera(dt);
    if (A.stars) A.stars.rotation.y = tt * 0.008;
    if (A.touch) updateTouch(dt, tt);
    if (A.aronaGroup) {
      animateArona(tt, dt);
      if (A.mode === "arona" && A.orbit.auto === false) {
        // giữ yên cho người dùng xoay
      }
    }
    // tất
    if (A.stockMats.length || A.stock.fx.length) {
      if (!A.stock.dragging) A.stock.pinchAmt *= Math.pow(0.002, dt);
      A.stockMats.forEach((m, leg) => {
        if (!m) return;
        const u = m.uniforms;
        u.uTime.value = tt;
        u.uPinchU.value = A.stock.pinchU;
        u.uPinchV.value = A.stock.pinchV;
        u.uPinchAmt.value = leg === A.stock.leg ? A.stock.pinchAmt : 0;
        u.uPull.value.copy(A.stock.pull);
        u.uHem.value = A.stock.hem;
      });
      if (A.stock.fx.length) {
        const nowS = performance.now() / 1000;
        A.stock.fx = A.stock.fx.filter((p) => {
          const age = nowS - p.born;
          if (age > p.life) { if (p.mesh.parent) p.mesh.parent.remove(p.mesh); disposeObj(p.mesh); return false; }
          p.vel.y -= 2.6 * dt;
          p.mesh.position.addScaledVector(p.vel, dt);
          p.mesh.material.opacity = Math.max(0, 1 - age / p.life);
          p.mesh.rotation.x += dt * 6; p.mesh.rotation.y += dt * 5;
          p.mesh.scale.setScalar(Math.max(0.1, 1 - (age / p.life) * 0.7));
          return true;
        });
      }
    }
    if (A.fight) updateFightTick(dt);
    if (A.mode === "gun" && A.gunMode === "range" && A.range) {
      const R = A.range;
      R.kick *= Math.pow(0.0009, dt);
      R.pitchKick *= Math.pow(0.002, dt);
      if (R.started && !R.ended) {
        const left = R.endAt - performance.now() / 1000;
        R.timeLeft = Math.max(0, left);
        if (left <= 0) endRange();
      }
      if (R.reloading) {
        const left = R.reloadAt - performance.now() / 1000;
        if (left <= 0) { R.reloading = false; R.ammo = A.gunStats.magSize; updateRangeHud(); }
      }
      if (R.held && !R.ended && A.gunStats.auto) fire();
      // mục tiêu di chuyển + hồi sinh
      R.targets.forEach((t) => {
        if (t.dead) {
          if (R.started && !R.ended && t.deadAt && performance.now() / 1000 - t.deadAt > 0.6) { t.deadAt = 0; respawnTarget(R, t); }
          return;
        }
        const tm = performance.now() / 1000;
        t.group.position.x = t.baseX + Math.sin(tm * t.move + t.phase) * (t.kind === "drone" ? 1.5 : 0.45);
        t.group.position.y = t.baseY + Math.sin(tm * 1.3 + t.phase) * 0.14;
        if (t.kind === "core") t.group.rotation.y = tm * 1.6 + t.phase;
        else if (t.kind === "drone") t.group.rotation.y = Math.sin(tm + t.phase) * 0.5;
        if (t.hitMesh) {
          const hit = t.hitAt && tm - t.hitAt < 0.12;
          t.hitMesh.scale.setScalar(hit ? 1.14 : 1);
        }
        if (t.hpBar) {
          t.hpBar.scale.x = clamp(t.hp / t.maxHp, 0.01, 1);
          t.hpBar.material.color.setHex(t.kind === "core" ? 0x7ae2f5 : t.kind === "drone" ? 0xff7ab8 : 0xffe6a7);
        }
      });
      // vệt đạn
      const nt = performance.now() / 1000;
      R.tracers = R.tracers.filter((tr) => {
        const age = nt - tr.born;
        if (age > tr.life) { R.group.remove(tr.line); tr.line.geometry.dispose(); tr.line.material.dispose(); return false; }
        tr.line.material.opacity = 0.85 * (1 - age / tr.life);
        return true;
      });
      R.particles = R.particles.filter((p) => {
        const age = nt - p.born;
        if (age > p.life) { R.group.remove(p.mesh); disposeObj(p.mesh); return false; }
        p.vel.y -= 6.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(Math.max(0.05, 1 - age / p.life));
        p.mesh.material.opacity = Math.max(0, 1 - age / p.life);
        return true;
      });
      // số điểm bay lên
      R.floats = R.floats.filter((f) => {
        const age = nt - f.born;
        if (age > f.life) { f.el.remove(); return false; }
        const v = f.pos.clone().project(A.camera);
        const w = A.canvas.clientWidth, h = A.canvas.clientHeight;
        f.el.style.transform = `translate(-50%,-50%) translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h - age * 46}px)`;
        f.el.style.opacity = String(clamp(1 - age / f.life, 0, 1));
        return true;
      });
      updateRangeHud();
      if (R.ended) { R.held = false; }
    }
    const island = A.scene && A.scene.children.find((c) => c.userData && c.userData.isIsland);
    void island;
    if (A.scene) {
      A.scene.traverse((o) => {
        if (o.userData && typeof o.userData.baseY === "number") {
          o.rotation.y = tt * 0.7 + o.userData.ph;
          o.position.y = o.userData.baseY + Math.sin(tt * 1.3 + o.userData.ph) * 0.25;
        }
      });
    }
    if (A.gunMode === "build" && A.mode === "gun" && A.pedestal && A.gunMesh) {
      A.gunMesh.rotation.y = Math.sin(tt * 0.6) * 0.45 + 0.3;
      A.gunMesh.position.y = 1.42 + Math.sin(tt * 1.4) * 0.04;
    }
    A.renderer.render(A.scene, A.camera);
  }

  /* ---------------- mount / unmount ---------------- */
  function mount(host) {
    if (!host || typeof THREE === "undefined") return;
    unmount();
    A.host = host;
    A.t = 0; A.last = 0;
    A.stock.records = []; A.stock.style = clamp((+(localStorage.getItem("tm_stock_style") || 0)) | 0, 0, STOCK_STYLES.length - 1); A.stock.dragging = false; A.stock.dragRec = null; A.stock.dirtyDrag = false; A.stock.pinchAmt = 0; A.stock.leg = 0; A.stock.mode = ""; A.stock.hem = 0; A.stock.lastRustle = 0; A.stock.hit = null; A.stock.fx = []; A.stockMeshes = []; A.stockMats = []; A.damages = []; A.damageTexs = []; A.legGroup = null; A.fight = null;
    A.gun = cfgDefault();
    A.gunMode = "build";
    A.arona = null; A.aronaGroup = null; A.range = null; A.viewGun = null; A.gunFlash = null;
    A.touch = makeTouchState();
    host.innerHTML = `
      <div class="a3d" data-mode="arona">
        <canvas class="a3d-canvas"></canvas>
        <button class="a3d-snd" id="a3d-sound" title="Bật/tắt âm thanh">${isMuted() ? "🔇" : "🔊"}</button>
        <div class="a3d-top">
          <div class="a3d-tabs">
            <button data-mode="arona" class="active">Nhân vật</button>
            <button data-mode="touch">Tương tác</button>
            <button data-mode="stocking">Xé tất</button>
            <button data-mode="gun">Súng &amp; Bắn</button>
            <button data-mode="boss">Đấu Boss</button>
            <button data-mode="rank">Đấu Rank</button>
          </div>
          <div class="a3d-hint" id="a3d-hint"></div>
        </div>
        <div class="a3d-panel" id="a3d-panel"></div>
        <div class="a3d-stockhud" id="a3d-stockhud"></div>
        <div class="a3d-fighthud" id="a3d-fighthud">
          <div class="a3d-cross"><i></i><i></i><i></i><i></i><b id="a3d-fhit"></b></div>
          <div class="a3d-fighttop">
            <div class="a3d-fightname"><span data-fh="ban">Đối thủ</span><b data-fh="bhptext">0 / 0</b></div>
            <div class="a3d-fightbar boss"><i data-fh="bhp"></i></div>
            <div class="a3d-fightname"><span>Bạn</span><b data-fh="phptext">100 / 100</b></div>
            <div class="a3d-fightbar me"><i data-fh="php"></i></div>
          </div>
          <div class="a3d-statbar">
            <span class="a3d-pill">Elo 3D <b data-fh="elo">1000</b></span>
            <span class="a3d-pill">Thời gian <b data-fh="time">--</b></span>
          </div>
          <div class="a3d-gunhud">
            <div class="a3d-gunname" data-fh="gun"></div>
            <div class="a3d-ammo" data-fh="ammo">0</div>
            <button class="a3d-btn" id="a3d-freload">Nạp (R)</button>
            <button class="a3d-btn ghost" id="a3d-fleave">Thoát</button>
          </div>
          <div class="a3d-floats" id="a3d-ffloats"></div>
          <div class="a3d-result" id="a3d-fresult"></div>
        </div>
        <div class="a3d-rangehud" id="a3d-rangehud">
          <div class="a3d-cross"><i></i><i></i><i></i><i></i><b id="a3d-hitmarker"></b></div>
          <div class="a3d-statbar">
            <span class="a3d-pill">Điểm <b data-rh="score">0</b></span>
            <span class="a3d-pill">Kỷ lục <b data-rh="best">0</b></span>
            <span class="a3d-pill">Chuỗi <b data-rh="combo">x0</b></span>
            <span class="a3d-pill">Thời gian <b data-rh="time">60s</b></span>
          </div>
          <div class="a3d-gunhud">
            <div class="a3d-gunname" data-rh="name"></div>
            <div class="a3d-ammo" data-rh="ammo">0</div>
            <button class="a3d-btn" id="a3d-reload">Nạp (R)</button>
            <button class="a3d-btn ghost" id="a3d-leave">Về xưởng</button>
          </div>
          <div class="a3d-floats" id="a3d-floats"></div>
          <div class="a3d-result" id="a3d-result"></div>
        </div>
        <div class="a3d-credit">Nhân vật: Arona © cataverage8 (CC-BY-4.0) • Vivi &amp; Base_Female © VRoid Project (CC0) • Thuật toán xé tất port từ LcL-SilkAndShade © 2026 Li ChangLong (csdjk), MIT</div>
      </div>`;
    A.canvas = $(".a3d-canvas", host);
    try {
      A.renderer = new THREE.WebGLRenderer({ canvas: A.canvas, antialias: true, alpha: true });
      A.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
      A.renderer.setClearColor(0x000000, 0);
    } catch {
      A.renderer = null;
      updateHint("Máy này không bật được WebGL 3D.");
      return;
    }
    setupScene();
    resize();
    A.ro = new ResizeObserver(() => resize());
    try { A.ro.observe(host); } catch {}
    A.running = true;
    A.raf = requestAnimationFrame(tick);
    startMusic();
    const sb = $("#a3d-sound", host);
    if (sb) sb.onclick = () => {
      const next = !isMuted();
      localStorage.setItem("arcana_muted", next ? "1" : "0");
      sb.textContent = next ? "🔇" : "🔊";
      if (next) stopMusic();
      else { unlockAudio(); sfx("tear"); startMusic(); }
    };
    host.querySelectorAll(".a3d-tabs [data-mode]").forEach((b) => {
      b.onclick = () => {
        sfx("click");
        if (b.dataset.mode === "gun") { A.gunMode = "build"; }
        if (b.dataset.mode === "boss" || b.dataset.mode === "rank") { startFight(b.dataset.mode); }
        setMode(b.dataset.mode);
        if (b.dataset.mode === "arona") setMode("arona");
      };
    });
    const rl = $("#a3d-reload", host), lv = $("#a3d-leave", host);
    if (rl) rl.onclick = () => startReload();
    if (lv) lv.onclick = () => leaveRange();
    const frl = $("#a3d-freload", host), flv = $("#a3d-fleave", host);
    if (frl) frl.onclick = () => fightReload();
    if (flv) flv.onclick = () => { A.gunMode = "build"; setMode("gun"); };
    window.addEventListener("resize", resize);
  }
  function unmount() {
    A.running = false;
    if (A.raf) cancelAnimationFrame(A.raf);
    A.raf = 0;
    stopMusic();
    window.removeEventListener("resize", resize);
    if (A.onKey) { window.removeEventListener("keydown", A.onKey); A.onKey = null; }
    if (A.flashTimer) clearTimeout(A.flashTimer);
    if (A.ro) { try { A.ro.disconnect(); } catch {} A.ro = null; }
    if (A.renderer) {
      try { A.renderer.setAnimationLoop(null); A.renderer.dispose(); } catch {}
    }
    if (A.range) { disposeObj(A.range.group); }
    A.stock.fx.forEach((p) => { if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh); disposeObj(p.mesh); });
    A.stock.fx = [];
    if (A.fight) { clearFightFx(A.fight); disposeObj(A.fight.group); }
    if (A.pedestal) disposeObj(A.pedestal);
    if (A.viewGun) disposeObj(A.viewGun);
    if (A.aronaGroup) { if (A.aronaGroup.parent) A.aronaGroup.parent.remove(A.aronaGroup); }
    A.renderer = null; A.scene = null; A.camera = null; A.canvas = null; A.host = null;
    A.arona = null; A.aronaGroup = null; A.pedestal = null; A.gunMesh = null;
    A.legGroup = null; A.stockMeshes = []; A.stockMats = [];
    A.fight = null;
    A.range = null; A.viewGun = null; A.gunFlash = null; A.viewGunMesh = null;
    A.damages = []; A.damageTexs = [];
    A.touch = null;
    A.stars = null; A.orbit.drag = false;
  }
  window.TucMenhArena3D = { mount, unmount, setMode: (m) => { if (A.renderer) setMode(m); }, debug: () => A };
})();
