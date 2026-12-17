import * as THREE from 'three';
import type { TerrainMeta } from './GolfScene';

// Sweep from the sun-facing edge. Each cell inherits the upstream horizon
// minus the vertical drop over one step, in real metres (no display exaggeration).
export function projectShade(meta: TerrainMeta, heights: Float32Array, canopy: Uint8Array,
  sun: THREE.Vector3, horizon: Float32Array, shade: Uint8Array) {
  const {gridWidth: w, gridHeight: h, widthMeters, depthMeters} = meta;
  const dx = -sun.x * (w - 1) / widthMeters;
  const dz = -sun.z * (h - 1) / depthMeters;
  const majorX = Math.abs(dx) >= Math.abs(dz);
  const speed = Math.max(Math.abs(dx), Math.abs(dz));
  if (sun.y <= 0 || speed < 1e-6) { shade.fill(0); return; }
  const drop = sun.y / speed;
  const slope = (majorX ? dz : dx) / speed;
  const length = majorX ? w : h;
  const span = majorX ? h : w;
  const step = (majorX ? dx : dz) > 0 ? 1 : -1;
  const stride = majorX ? 1 : w;
  const across = majorX ? w : 1;
  for (let n = 0; n < length; n++) {
    const offset = (step > 0 ? n : length - 1 - n) * stride;
    const shift = Math.round(n * slope) - Math.round((n - 1) * slope);
    for (let k = 0; k < span; k++) {
      const i = offset + k * across;
      const upstream = n && k-shift >= 0 && k-shift < span
        ? horizon[i - step * stride - shift * across] - drop : -Infinity;
      const top = heights[i] + canopy[i];
      horizon[i] = Math.max(top, upstream);
      shade[i] = Math.min(255, Math.max(0, (upstream - top - 0.15) * 170));
    }
  }
}

export class CourseShade {
  readonly canopy: Uint8Array;
  private readonly bare: Uint8Array;
  private readonly layer: Uint8Array;
  private readonly horizon: Float32Array;
  private readonly pixels: Uint8Array<ArrayBuffer>;
  private readonly last = new THREE.Vector3();
  private nextUpdate = 0;
  readonly texture: THREE.DataTexture;

  constructor(private meta: TerrainMeta, private heights: Float32Array, photo: HTMLImageElement) {
    const {gridWidth: w, gridHeight: h} = meta;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(photo, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    // Woodland in the graded aerials is dark green to blue-green.
    this.canopy = new Uint8Array(w*h);
    for (let i = 0; i < w*h; i++) {
      const r = rgba[4*i], g = rgba[4*i+1], b = rgba[4*i+2];
      if (g < 140 && g > r+14 && g > b-12) this.canopy[i] = 9;
    }
    this.horizon = new Float32Array(w*h);
    this.bare = new Uint8Array(w*h);
    this.layer = new Uint8Array(w*h);
    this.pixels = new Uint8Array(w*h*2);
    this.texture = new THREE.DataTexture(this.pixels, w, h, THREE.RGFormat);
    this.texture.flipY = true;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  update(sun: THREE.Vector3 | null, now: number) {
    if (!sun) {
      if (!this.last.lengthSq()) return;
      this.pixels.fill(0);
      this.last.setScalar(0);
      this.nextUpdate = 0;
    } else {
      if (now < this.nextUpdate || this.last.distanceToSquared(sun) < 1e-10) return;
      // Separate terrain from estimated woodland so actual 3D crowns don't
      // cast a second dark shadow on top of their own approximations.
      projectShade(this.meta, this.heights, this.canopy, sun, this.horizon, this.layer);
      for (let i=0; i<this.layer.length; i++) this.pixels[2*i] = this.layer[i];
      projectShade(this.meta, this.heights, this.bare, sun, this.horizon, this.layer);
      for (let i=0; i<this.layer.length; i++) this.pixels[2*i+1] = this.layer[i];
      this.last.copy(sun);
      this.nextUpdate = now + 100;
    }
    this.texture.needsUpdate = true;
  }
}
