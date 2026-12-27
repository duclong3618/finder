/* Túc Mệnh — Nền Tinh Cầu 3D (Soft Neo Glass tint, dựa trên map-vu-tru.html)
 * Tùy chọn bật/tắt (lưu localStorage `tm_bg3d`), hoàn toàn local bằng Three.js r128.
 */
(function () {
  const STORAGE_KEY = "tm_bg3d";
  let renderer = null;
  let running = false;
  let yaw = 0;
  let px = null;

  function isEnabled() {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === null ? true : v === "1";
  }

  function setEnabled(on) {
    localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
    document.body.classList.toggle("bg3d-on", on);
    const canvas = document.getElementById("bg3d");
    if (canvas) canvas.style.display = on ? "block" : "none";
    if (on) {
      if (!renderer) init();
      running = true;
      loadBgArona();
    } else {
      running = false;
      if (renderer) {
        try {
          const ctx = renderer.getContext();
          if (ctx) ctx.clear(ctx.COLOR_BUFFER_BIT | ctx.DEPTH_BUFFER_BIT);
        } catch {}
      }
    }
  }

  const ARONA_KEY = "tm_arona3d";
  const ARONA_URL = "/assets/models/blue-archive-arona_shadeless.glb";
  let bgArona = null;
  let bgAronaLoading = false;
  function isAronaOn() {
    const v = localStorage.getItem(ARONA_KEY);
    return v === null ? true : v === "1";
  }
  function setArona(on) {
    localStorage.setItem(ARONA_KEY, on ? "1" : "0");
    if (on) {
      loadBgArona();
      if (bgArona) bgArona.visible = true;
    } else if (bgArona) {
      bgArona.visible = false;
    }
  }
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
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main(){
      vec4 base = texture2D(uMap, vUv);
      vec3 n = normalize(vN);
      vec3 v = normalize(vV);
      vec3 l = normalize(vec3(0.35, 0.75, 0.55));
      float ndl = dot(n, l) * 0.5 + 0.5;
      float shade = mix(0.66, 1.06, smoothstep(0.12, 0.95, ndl));
      float fill = 0.5 + 0.5 * dot(n, normalize(vec3(-0.6, 0.25, 0.55)));
      shade += 0.07 * fill;
      vec3 col = base.rgb * shade;
      float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.6);
      col += uRimCol * rim * uRim;
      float spec = pow(clamp(dot(reflect(-l, n), v), 0.0, 1.0), 26.0);
      col += vec3(1.0, 0.96, 0.9) * spec * uSpec;
      gl_FragColor = vec4(col, base.a);
    }`;
  // Giống bản trong arena3d.js: model Arona gốc là unlit phẳng, thay bằng shader có sáng/tối + viền sáng.
  function stylizeArona(root) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map((m) => {
        if (!m || !m.map) return m;
        const nm = (m.name || "") + " " + (o.name || "");
        if (/halo/i.test(nm)) return m;
        const hair = /hair/i.test(nm), face = /face|eye|brow/i.test(nm);
        return new THREE.ShaderMaterial({
          uniforms: {
            uMap: { value: m.map },
            uRim: { value: hair ? 0.32 : face ? 0.06 : 0.16 },
            uSpec: { value: hair ? 0.4 : face ? 0.04 : 0.14 },
            uRimCol: { value: new THREE.Color(0xc7d8ff) },
          },
          vertexShader: CHAR_VERT, fragmentShader: CHAR_FRAG,
          skinning: !!m.skinning, transparent: !!m.transparent, depthWrite: !m.transparent, side: THREE.FrontSide,
        });
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    });
  }
  function contactShadow(radius) {
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const x = cv.getContext("2d");
    const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(0.55, "rgba(0,0,0,0.26)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0.8, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.012;
    return m;
  }
  function loadBgArona() {
    if (bgAronaLoading) return;
    if (!renderer) return;
    if (bgArona) { bgArona.visible = isAronaOn(); return; }
    if (typeof THREE === "undefined" || !THREE.GLTFLoader) return;
    const world = renderer.userData && renderer.userData.world;
    if (!world) return;
    bgAronaLoading = true;
    try {
      new THREE.GLTFLoader().load(ARONA_URL, (g) => {
        bgAronaLoading = false;
        const root = g.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        const s = 3.35 / Math.max(0.001, size.y);
        root.scale.setScalar(s);
        root.position.set(-(box.min.x + box.max.x) * 0.5 * s, -box.min.y * s, -(box.min.z + box.max.z) * 0.5 * s);
        root.traverse((o) => {
          if (o.isMesh || o.isSkinnedMesh) {
            o.frustumCulled = false;
            if (o.material && o.material.transparent) o.material.depthWrite = false;
          }
        });
        stylizeArona(root);
        bgArona = new THREE.Group();
        bgArona.add(root);
        bgArona.add(contactShadow(1.0));
        bgArona.position.set(0, 0.25, 0);
        bgArona.visible = isAronaOn();
        world.add(bgArona);
      }, undefined, () => { bgAronaLoading = false; });
    } catch {
      bgAronaLoading = false;
    }
  }

  function init() {
    const canvas = document.getElementById("bg3d");
    if (!canvas || typeof THREE === "undefined") return;
    try {
      const T = THREE;
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
      renderer.setClearColor(0x000000, 0);

      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(45, 1, 0.1, 400);
      const world = new T.Group();
      scene.add(world);
      renderer.userData = { world };

      // Ánh sáng dịu kiểu pastel / vũ trụ mềm
      scene.add(new T.HemisphereLight(0xf3e8ff, 0x2c2459, 0.85));
      const sun = new T.DirectionalLight(0xffe7c2, 1.1);
      sun.position.set(6, 9, 5);
      scene.add(sun);

      const mix = (a, b, k) => new T.Color(a).lerp(new T.Color(b), k);
      const mat = (c, o = {}) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.5 }, o));
      const add = (g, m, x = 0, y = 0, z = 0, p = world) => {
        const n = new T.Mesh(g, m);
        n.position.set(x, y, z);
        p.add(n);
        return n;
      };

      // Sàn tinh cầu lơ lửng dịu mắt
      add(new T.CylinderGeometry(7, 6.2, 0.48, 48), mat(0x2c2754, { metalness: 0.45, roughness: 0.45, transparent: true, opacity: 0.72 }));
      add(new T.ConeGeometry(6, 3.8, 8), mat(0x3a3269, { flatShading: true, roughness: 0.85, transparent: true, opacity: 0.65 }), 0, -2.15).rotation.x = Math.PI;
      const ring = (r, c, y, w = 0.06) => {
        const n = add(new T.TorusGeometry(r, w, 8, 90), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.62 }), 0, y);
        n.rotation.x = Math.PI / 2;
        return n;
      };
      ring(7, 0xf2cb6c, 0.26, 0.11);
      ring(6.55, 0xc3b0ff, 0.26, 0.04);
      ring(2.1, 0xf2cb6c, 0.25, 0.045);
      ring(1.45, 0x7ae2f5, 0.25, 0.03);

      // Vòng cổ ngữ xoay nhẹ trên sàn
      const cv = document.createElement("canvas");
      cv.width = cv.height = 512;
      const x2 = cv.getContext("2d");
      x2.translate(256, 256);
      x2.strokeStyle = x2.fillStyle = "#f2cb6c";
      for (const [r, w] of [[246, 4], [230, 1.5], [198, 2], [105, 3]]) {
        x2.lineWidth = w;
        x2.beginPath();
        x2.arc(0, 0, r, 0, Math.PI * 2);
        x2.stroke();
      }
      x2.lineWidth = 1.5;
      for (const step of [5, 4]) {
        x2.beginPath();
        for (let i = 0; i <= 12; i++) {
          const a = (i * step * Math.PI) / 6;
          x2.lineTo(Math.cos(a) * 198, Math.sin(a) * 198);
        }
        x2.stroke();
      }
      const floor = add(
        new T.CircleGeometry(6.85, 64),
        new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, opacity: 0.42, depthWrite: false }),
        0, 0.255
      );
      floor.rotation.x = -Math.PI / 2;

      // 4 tinh thể cyan/lavender bay lơ lửng
      const gems = [0, 1, 2, 3].map((i) => {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const c = i % 2 ? 0x7ae2f5 : 0xc39bff;
        const g = add(
          new T.OctahedronGeometry(0.5),
          mat(c, { emissive: c, emissiveIntensity: 0.55, flatShading: true }),
          Math.cos(a) * 8.2, 1.4, Math.sin(a) * 8.2
        );
        g.scale.y = 1.85;
        return g;
      });

      // Thiên hà xoắn & hố đen dịu
      const cloud = (count, fn, size, p) => {
        const pos = [], col = [];
        for (let i = 0; i < count; i++) {
          const [x, y, z, c] = fn(i);
          pos.push(x, y, z);
          col.push(c.r, c.g, c.b);
        }
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
        g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
        const m = new T.Points(g, new T.PointsMaterial({
          size, vertexColors: true, transparent: true, opacity: 0.72,
          blending: T.AdditiveBlending, depthWrite: false,
        }));
        p.add(m);
        return m;
      };

      const galaxy = new T.Group();
      galaxy.position.set(-20, 4, -34);
      galaxy.rotation.set(0.9, 0, 0.3);
      world.add(galaxy);
      const spin = cloud(2200, (i) => {
        const k = Math.random() ** 1.5;
        const r = k * 16;
        const a = (i % 3) * 2.094 + k * 6 + (Math.random() - 0.5) * 0.7;
        return [Math.cos(a) * r, (Math.random() - 0.5) * (1.5 - k), Math.sin(a) * r, mix(0xffe8c2, 0x9b86ff, k)];
      }, 0.38, galaxy);

      const hole = new T.Group();
      hole.position.set(21, 3, -31);
      hole.rotation.set(0.35, 0, -0.3);
      world.add(hole);
      add(new T.SphereGeometry(2.5, 24, 18), new T.MeshBasicMaterial({ color: 0x16122c }), 0, 0, 0, hole);
      add(new T.TorusGeometry(2.72, 0.1, 8, 64), new T.MeshBasicMaterial({ color: 0xffe4b8, transparent: true, opacity: 0.85 }), 0, 0, 0, hole);
      const disk = cloud(1800, () => {
        const k = Math.random() ** 2;
        const r = 3.3 + k * 7;
        const a = Math.random() * 6.283;
        return [Math.cos(a) * r, (Math.random() - 0.5) * 0.25, Math.sin(a) * r, mix(0xffe8c2, 0xff7aa6, Math.sqrt(k))];
      }, 0.34, hole);

      // 5 tinh cầu pastel có vân
      const bands = (a, b) => {
        const data = new Uint8Array(64 * 4);
        let v = 0.5;
        for (let i = 0; i < 64; i++) {
          v = Math.min(1, Math.max(0, v + (Math.random() - 0.5) * 0.6));
          const c = mix(a, b, v);
          data.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4);
        }
        const t = new T.DataTexture(data, 1, 64, T.RGBAFormat);
        t.magFilter = T.LinearFilter;
        t.needsUpdate = true;
        return t;
      };
      const planets = [
        [-13, 1.5, -6, 2.0, 0xffb3c9, true],
        [6, 5, -34, 2.8, 0x8cc8ff, false],
        [12, -2.5, 2, 1.2, 0xffe0a3, true],
        [-12, -2, 5, 0.95, 0xcab8ff, false],
        [16, 8, -26, 1.9, 0x7be0cf, false],
      ].map(([x, y, z, r, c, hasRing]) => {
        const g = new T.Group();
        g.position.set(x, y, z);
        world.add(g);
        add(new T.SphereGeometry(r, 24, 18), mat(0xffffff, { map: bands(c, 0x42386e), emissive: c, emissiveIntensity: 0.14 }), 0, 0, 0, g);
        add(new T.SphereGeometry(r * 1.12, 24, 18), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, side: T.BackSide }), 0, 0, 0, g);
        if (hasRing) {
          const t = add(new T.TorusGeometry(r * 1.6, r * 0.08, 3, 64), mat(0xffe6ba, { transparent: true, opacity: 0.72 }), 0, 0, 0, g);
          t.rotation.set(1.3, 0.25, 0);
          t.scale.z = 0.3;
        }
        return g;
      });

      // Vành đai tiểu hành tinh + sao nền
      const belt = new T.InstancedMesh(new T.DodecahedronGeometry(0.15), mat(0xbcb2e6, { flatShading: true, roughness: 0.9 }), 120);
      const o = new T.Object3D();
      for (let i = 0; i < 120; i++) {
        const a = Math.random() * 6.283;
        const r = 10 + Math.random() * 2.4;
        o.position.set(Math.cos(a) * r, -1.2 + (Math.random() - 0.5), Math.sin(a) * r);
        o.rotation.set(a, r, i);
        o.scale.setScalar(0.35 + Math.random() ** 2 * 1.4);
        o.updateMatrix();
        belt.setMatrixAt(i, o.matrix);
      }
      world.add(belt);

      const sv = [];
      for (let i = 0; i < 900; i++) {
        const p = new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(55 + Math.random() * 90);
        sv.push(p.x, p.y, p.z);
      }
      const stars = new T.Points(
        new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(sv, 3)),
        new T.PointsMaterial({ color: 0xfff5db, size: 0.45, transparent: true, opacity: 0.85 })
      );
      scene.add(stars);

      // Kéo vùng trống để xoay nhẹ
      canvas.addEventListener("pointerdown", (e) => { px = e.clientX; });
      window.addEventListener("pointerup", () => { px = null; });
      window.addEventListener("pointermove", (e) => {
        if (px !== null && running) {
          yaw += (e.clientX - px) * 0.004;
          px = e.clientX;
        }
      });

      const resize = () => {
        if (!renderer) return;
        renderer.setSize(window.innerWidth, window.innerHeight);
        camera.aspect = window.innerWidth / window.innerHeight;
        const d = Math.max(1, 1.45 / camera.aspect);
        camera.position.set(0, 10.5 * d, 19 * d);
        camera.lookAt(0, 1.5, 0);
        camera.updateProjectionMatrix();
      };
      window.addEventListener("resize", resize);
      resize();
      loadBgArona();

      const still = window.matchMedia("(prefers-reduced-motion: reduce)");
      renderer.setAnimationLoop((ms) => {
        if (!running) return;
        const t = still.matches ? 0 : ms / 1000;
        world.rotation.y = yaw + Math.sin(t * 0.14) * 0.12;
        spin.rotation.y = t * 0.04;
        disk.rotation.y = -t * 0.25;
        floor.rotation.z = t * 0.045;
        belt.rotation.y = t * 0.04;
        stars.rotation.y = t * 0.007;
        planets.forEach((p, i) => { p.rotation.y = Math.sin(t * 0.3 + i) * 0.3; });
        gems.forEach((g, i) => { g.rotation.y = t; g.position.y = 1.4 + Math.sin(t * 1.5 + i) * 0.3; });
        if (bgArona) {
          bgArona.visible = isAronaOn();
          bgArona.rotation.y = Math.sin(t * 0.45) * 0.2;
          bgArona.position.y = 0.25 + Math.sin(t * 1.2) * 0.03;
        }
        renderer.render(scene, camera);
      });
    } catch {
      renderer = null;
    }
  }

  window.TucMenhBg3D = { isEnabled, setEnabled, init, isAronaOn, setArona };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setEnabled(isEnabled()));
  } else {
    setEnabled(isEnabled());
  }
})();
