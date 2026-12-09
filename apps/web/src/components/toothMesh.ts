import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';

/* ---------- Prosedürel azı dişi (SDF + marching cubes) ---------- */
type V = [number, number, number];
const len = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mixN = (a: number, b: number, t: number) => a + (b - a) * t;
function smin(a: number, b: number, k: number) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mixN(b, a, h) - k * h * (1 - h);
}
const sphere = (p: V, c: V, r: number) => len(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r;
function ellipsoid(p: V, c: V, r: V) {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = len(x, y, z), k1 = len(x / r[0], y / r[1], z / r[2]);
  return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}
function roundCone(p: V, a: V, b: V, ra: number, rb: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return len(px - bx * h, py - by * h, pz - bz * h) - mixN(ra, rb, h);
}
function roundBox(p: V, c: V, b: V, r: number) {
  const qx = Math.abs(p[0] - c[0]) - b[0], qy = Math.abs(p[1] - c[1]) - b[1], qz = Math.abs(p[2] - c[2]) - b[2];
  return len(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
function molarSdf(p: V) {
  // Kron
  let c = roundBox(p, [0, 0.36, 0], [0.3, 0.13, 0.25], 0.19);
  for (const [x, z] of [[-0.19, -0.16], [0.19, -0.16], [-0.19, 0.16], [0.19, 0.16]]) c = smin(c, sphere(p, [x, 0.56, z], 0.17), 0.12);
  const groove = Math.min(Math.abs(p[0]), Math.abs(p[2])) - 0.025;
  if (p[1] > 0.58) c = Math.max(c, -(groove + (p[1] - 0.58) * -0.9) + 0.02 - (0.74 - p[1]) * 0.4);
  c = smin(c, ellipsoid(p, [0, 0.12, 0], [0.4, 0.2, 0.34]), 0.12);
  // Kökler
  let r = roundCone(p, [-0.2, 0.12, 0.02], [-0.3, -0.84, 0.04], 0.17, 0.05);
  r = smin(r, roundCone(p, [0.2, 0.12, -0.06], [0.28, -0.82, -0.1], 0.16, 0.05), 0.12);
  r = smin(r, roundCone(p, [0.06, 0.1, 0.16], [0.04, -0.7, 0.26], 0.12, 0.04), 0.12);
  return smin(c, r, 0.14);
}
let cachedGeo: THREE.BufferGeometry | null = null;
function molarGeometry(res = 64) {
  if (cachedGeo) return cachedGeo;
  const mc = new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, 120000);
  mc.isolation = 0;
  const half = res / 2, p: V = [0, 0, 0];
  for (let z = 0; z < res; z++) { p[2] = (z - half) / half;
    for (let y = 0; y < res; y++) { p[1] = (y - half) / half;
      for (let x = 0; x < res; x++) { p[0] = (x - half) / half;
        const edge = x < 1 || y < 1 || z < 1 || x > res - 2 || y > res - 2 || z > res - 2;
        mc.field[x + y * res + z * res * res] = edge ? -1 : -molarSdf(p) * 10;
      } } }
  mc.update();
  const n = mc.count, src = mc.geometry, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute((src.getAttribute('position').array as Float32Array).slice(0, n * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute((src.getAttribute('normal').array as Float32Array).slice(0, n * 3), 3));
  geo.computeBoundingSphere();
  src.dispose();
  return (cachedGeo = geo);
}

/* ---------- İnce tel kafes shader ---------- */
const vertex = /* glsl */ `
  varying vec3 vPos; varying vec3 vNormal; varying vec3 vView;
  void main() {
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const fragment = /* glsl */ `
  uniform float uTime, uWidth, uRings, uMeridians, uOpacity, uBack;
  uniform vec3 uFrom, uTo;
  varying vec3 vPos; varying vec3 vNormal; varying vec3 vView;
  // Ekran pikseline göre sabit, kıl inceliğinde çizgi
  float line(float v, float w) {
    float d = fwidth(v);
    float dist = abs(fract(v - 0.5) - 0.5) / max(d, 1e-4);
    return 1.0 - smoothstep(w - 0.5, w + 0.5, dist);
  }
  void main() {
    vec3 n = normalize(vNormal); if (!gl_FrontFacing) n = -n;
    float fres = pow(1.0 - max(dot(n, vView), 0.0), 2.5);
    float a = atan(vPos.z, vPos.x) / 6.2831853 * uMeridians;
    float grid = max(line(vPos.y * uRings, uWidth), line(a, uWidth));
    float scan = smoothstep(0.1, 0.0, abs(fract(vPos.y * 0.5 - uTime * 0.12) - 0.5) - 0.4);
    vec3 col = mix(uFrom, uTo, smoothstep(0.75, -0.85, vPos.y));
    col = mix(col, uFrom, scan * 0.6);
    float alpha = grid * (0.75 + scan * 0.25) + fres * 0.10;
    if (!gl_FrontFacing) alpha *= uBack;   // arka yüz çizgileri silik: sadelik ve derinlik
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0) * uOpacity);
  }`;

export interface FineToothOptions {
  from?: string;        // üst ton (kron)
  to?: string;          // alt ton (kökler)
  lineWidth?: number;   // piksel cinsinden çizgi kalınlığı (0.6–1.2 önerilir)
  rings?: number;       // yatay halka sıklığı
  meridians?: number;   // dikey çizgi sayısı
  backFaces?: number;   // arka çizgilerin görünürlüğü 0–1
  speed?: number;       // dönüş hızı (rad/sn)
}

/** Canvas'a şeffaf arka planlı, dönen ince tel kafes diş çizer. Temizlik fonksiyonu döner. */
export function mountFineTooth(canvas: HTMLCanvasElement, o: FineToothOptions = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  camera.position.set(0, 0, 5.6);
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment,
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uOpacity: { value: 1 },
      uWidth: { value: o.lineWidth ?? 0.55 },
      uRings: { value: o.rings ?? 9 }, uMeridians: { value: o.meridians ?? 22 },
      uBack: { value: o.backFaces ?? 0.25 },
      uFrom: { value: new THREE.Color(o.from ?? '#b88f9f') },
      uTo: { value: new THREE.Color(o.to ?? '#5e3f68') },
    },
  });
  const mesh = new THREE.Mesh(molarGeometry(64), material);
  mesh.scale.setScalar(1.12);
  mesh.rotation.x = 0.12;
  scene.add(mesh);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();
  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
  io.observe(canvas);

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const speed = o.speed ?? 0.3;
  const start = performance.now();
  renderer.setAnimationLoop(() => {
    if (!visible) return;
    const t = (performance.now() - start) / 1000;
    material.uniforms.uTime.value = still ? 0 : t;
    mesh.rotation.y = still ? 0.5 : t * speed;
    renderer.render(scene, camera);
  });

  return {
    /** Tema değişince renkleri günceller. */
    setColors(from: string, to: string) {
      material.uniforms.uFrom.value.set(from);
      material.uniforms.uTo.value.set(to);
    },
    dispose() {
      renderer.setAnimationLoop(null);
      ro.disconnect(); io.disconnect();
      material.dispose(); renderer.dispose();
    },
  };
}
