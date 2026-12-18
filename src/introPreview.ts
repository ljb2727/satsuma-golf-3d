import * as THREE from 'three';
import type { CourseCatalogItem, CourseConfig } from './data/courseLoader';
import type { TerrainMeta } from './scene/GolfScene';

interface CardScene {
  id: string;
  cardEl: HTMLAnchorElement;
  canvas2d: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  target: THREE.Vector3;
  baseRadius: number;
  baseHeight: number;
  angle: number;
  hovered: boolean;
  hoverLerp: number;
  ready: boolean;
}

const RENDER_W = 640;
const RENDER_H = 440;
const GRID_SEG = 92; // Lightweight ~17k-triangle preview mesh per course

async function buildCardScene(item: CourseCatalogItem, cardEl: HTMLAnchorElement, index: number): Promise<CardScene | null> {
  const base = `./courses/${encodeURIComponent(item.id)}`;
  const [courseRes, metaRes, hmRes] = await Promise.all([
    fetch(`${base}/course.json`),
    fetch(`${base}/data/terrain_meta.json`),
    fetch(`${base}/data/heightmap.bin`),
  ]);
  if (!courseRes.ok || !metaRes.ok || !hmRes.ok) return null;

  const course: CourseConfig = await courseRes.json();
  const meta: TerrainMeta = await metaRes.json();
  const hmFull = new Float32Array(await hmRes.arrayBuffer());
  const assetBase = (course.assetBaseUrl ?? base).replace(/\/$/, '');

  const tex = await new THREE.TextureLoader().loadAsync(`${assetBase}/textures/aerial.jpg`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1d19);
  scene.fog = new THREE.FogExp2(0x0d2420, 0.00028);

  scene.add(new THREE.HemisphereLight(0xeef8ff, 0x1d3b2b, 1.25));
  const sun = new THREE.DirectionalLight(0xfff6e5, 1.35);
  sun.position.set(700, 1100, 550);
  scene.add(sun);

  const exag = 1.45;
  const gw = meta.gridWidth;
  const gh = meta.gridHeight;

  const sampleElev = (u: number, v: number) => {
    const gi = THREE.MathUtils.clamp(u, 0, 1) * (gw - 1);
    const gj = THREE.MathUtils.clamp(v, 0, 1) * (gh - 1);
    const i0 = Math.min(gw - 2, Math.floor(gi));
    const j0 = Math.min(gh - 2, Math.floor(gj));
    const di = gi - i0;
    const dj = gj - j0;
    const h00 = hmFull[j0 * gw + i0];
    const h10 = hmFull[j0 * gw + i0 + 1];
    const h01 = hmFull[(j0 + 1) * gw + i0];
    const h11 = hmFull[(j0 + 1) * gw + i0 + 1];
    return h00 * (1 - di) * (1 - dj) + h10 * di * (1 - dj) + h01 * (1 - di) * dj + h11 * di * dj;
  };

  const sampleWorldY = (x: number, z: number) => {
    const u = x / meta.widthMeters + 0.5;
    const v = z / meta.depthMeters + 0.5;
    return (sampleElev(u, v) - meta.minElev) * exag;
  };

  // Downsampled terrain mesh for ultra-fast preview rendering
  const geo = new THREE.PlaneGeometry(meta.widthMeters, meta.depthMeters, GRID_SEG, GRID_SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = GRID_SEG + 1;
  for (let j = 0; j < n; j++) {
    const v = j / GRID_SEG;
    for (let i = 0; i < n; i++) {
      const u = i / GRID_SEG;
      const y = (sampleElev(u, v) - meta.minElev) * exag;
      pos.setY(j * n + i, y);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const terrain = new THREE.Mesh(geo, mat);
  scene.add(terrain);

  // Subtle dark pedestal skirt around terrain perimeter
  const baseY = -45;
  const skirtVerts: number[] = [];
  const addEdge = (getIdx: (k: number) => number) => {
    for (let k = 0; k < GRID_SEG; k++) {
      const i1 = getIdx(k);
      const i2 = getIdx(k + 1);
      const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
      const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);
      skirtVerts.push(x1, y1, z1, x2, y2, z2, x1, baseY, z1);
      skirtVerts.push(x2, y2, z2, x2, baseY, z2, x1, baseY, z1);
    }
  };
  addEdge((k) => k);
  addEdge((k) => GRID_SEG * n + k);
  addEdge((k) => k * n);
  addEdge((k) => k * n + GRID_SEG);
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
  skirtGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(skirtGeo, new THREE.MeshStandardMaterial({ color: 0x0f261f, side: THREE.DoubleSide })));

  // Crisp glowing white hole routing lines + green pin dots
  const lineMat = new THREE.LineBasicMaterial({ color: 0xe6fff5, transparent: true, opacity: 0.85 });
  const pinGeo = new THREE.CircleGeometry(7, 10);
  pinGeo.rotateX(-Math.PI / 2);
  const pinMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const h of course.holes) {
    const pts: THREE.Vector3[] = [];
    for (const [wx, wz] of h.waypoints) {
      minX = Math.min(minX, wx);
      maxX = Math.max(maxX, wx);
      minZ = Math.min(minZ, wz);
      maxZ = Math.max(maxZ, wz);
      pts.push(new THREE.Vector3(wx, sampleWorldY(wx, wz) + 5, wz));
    }
    if (pts.length >= 2) {
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    }
    const [gx, gz] = h.green;
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.position.set(gx, sampleWorldY(gx, gz) + 4, gz);
    scene.add(pin);
  }

  // Frame camera snugly around the actual hole bounding box
  const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
  const cz = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0;
  const span = Number.isFinite(minX)
    ? Math.max(maxX - minX, maxZ - minZ, 700)
    : Math.max(meta.widthMeters, meta.depthMeters) * 0.65;
  const cy = sampleWorldY(cx, cz);

  const camera = new THREE.PerspectiveCamera(40, RENDER_W / RENDER_H, 5, 10000);
  const canvas2d = document.createElement('canvas');
  canvas2d.className = 'card-3d';
  canvas2d.width = RENDER_W;
  canvas2d.height = RENDER_H;
  canvas2d.setAttribute('aria-hidden', 'true');
  cardEl.prepend(canvas2d);

  const ctx2d = canvas2d.getContext('2d')!;
  const entry: CardScene = {
    id: item.id,
    cardEl,
    canvas2d,
    ctx2d,
    scene,
    camera,
    target: new THREE.Vector3(cx, cy, cz),
    baseRadius: span * 0.82,
    baseHeight: span * 0.56,
    angle: index * 1.35 + 0.45,
    hovered: false,
    hoverLerp: 0,
    ready: true,
  };

  cardEl.addEventListener('pointerenter', () => { entry.hovered = true; });
  cardEl.addEventListener('pointerleave', () => { entry.hovered = false; });
  cardEl.addEventListener('focus', () => { entry.hovered = true; });
  cardEl.addEventListener('blur', () => { entry.hovered = false; });

  return entry;
}

export function mountIntroPreviews(catalog: CourseCatalogItem[], cardEls: HTMLAnchorElement[]) {
  if (!catalog.length || !cardEls.length) return;

  const offscreen = document.createElement('canvas');
  offscreen.width = RENDER_W;
  offscreen.height = RENDER_H;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: offscreen,
      antialias: true,
      powerPreference: 'default',
    });
  } catch {
    return; // Graceful fallback to static cover.webp if WebGL unavailable
  }

  renderer.setPixelRatio(1);
  renderer.setSize(RENDER_W, RENDER_H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const cards: CardScene[] = [];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastTime = performance.now();
  let renderedOnce = false;

  const renderCard = (c: CardScene, dt: number) => {
    const rect = c.cardEl.getBoundingClientRect();
    if (rect.bottom < -50 || rect.top > window.innerHeight + 50) return;

    const targetHover = c.hovered ? 1 : 0;
    c.hoverLerp += (targetHover - c.hoverLerp) * Math.min(1, dt * 5);

    if (!reducedMotion) {
      const speed = 0.11 + c.hoverLerp * 0.08; // Gentle, calm ~6 deg/sec orbit
      c.angle += dt * speed;
    }

    const zoom = 1 - c.hoverLerp * 0.14;
    const r = c.baseRadius * zoom;
    const h = c.baseHeight * (1 - c.hoverLerp * 0.18) + Math.sin(c.angle * 1.5) * (c.baseHeight * 0.04);

    c.camera.position.set(
      c.target.x + Math.cos(c.angle) * r,
      c.target.y + h,
      c.target.z + Math.sin(c.angle) * r
    );
    c.camera.lookAt(c.target);

    renderer.render(c.scene, c.camera);
    c.ctx2d.drawImage(offscreen, 0, 0, RENDER_W, RENDER_H);
  };

  let rafId = 0;
  const tick = () => {
    rafId = requestAnimationFrame(tick);
    if (document.hidden || !cards.length) return;
    if (reducedMotion && renderedOnce) return;

    const now = performance.now();
    const dt = Math.min(0.05, (now - lastTime) * 0.001);
    lastTime = now;

    for (const c of cards) {
      if (c.ready) renderCard(c, dt);
    }
    renderedOnce = true;
  };

  // Load each course's lightweight 3D preview asynchronously; fade in smoothly as each finishes
  catalog.forEach((item, i) => {
    const el = cardEls[i];
    if (!el) return;
    buildCardScene(item, el, i)
      .then((cs) => {
        if (!cs) return;
        cards.push(cs);
        renderCard(cs, 0);
        requestAnimationFrame(() => cs.canvas2d.classList.add('ready'));
      })
      .catch((err) => {
        console.warn(`Intro 3D preview skipped for ${item.id}:`, err);
      });
  });

  tick();

  window.addEventListener('pagehide', () => {
    cancelAnimationFrame(rafId);
    renderer.dispose();
  });
}
