import * as THREE from 'three';
import type { TerrainMeta } from './GolfScene';

export class WindLayer {
  private mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private marker = new THREE.Object3D();
  private panel = document.createElement('div');
  private reading = document.createElement('div');
  private button = document.createElement('button');
  private timer: number;
  private request?: AbortController;
  private toggle = document.querySelector<HTMLInputElement>('#chk-wind')!;
  private syncToggle = () => {
    this.button.textContent = this.toggle.checked ? '화살표 ON' : '화살표 OFF';
    this.button.setAttribute('aria-pressed', String(this.toggle.checked));
  };

  private speed = 0;
  private direction = new THREE.Vector3();
  private dial = document.createElement('span');
  private pointer = document.createElement('span');
  private north = document.createElement('span');
  private angle?: number;
  private relative = document.createElement('span');
  private phase = 0;
  private bearing = 0;
  get flagYaw() { return this.bearing - Math.PI / 2; } // Local +X along the wind
  get flagPhase() { return this.phase * 3.6; }
  get flagStrength() { return 1 - Math.exp(-this.speed / 3); }
  private drift = new THREE.Vector3();
  private flow = new THREE.Vector3();
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(scene: THREE.Scene, private meta: TerrainMeta) {
    // Local +Z is the arrow tip.
    // A radial profile keeps the cone and shaft visible from every bearing.
    const profile = [[0,-1],[.14,-1],[.14,.08],[.41,.08],[0,1]];
    const geo = new THREE.LatheGeometry(profile.map(([r,h]) => new THREE.Vector2(r,h)), 16)
      .rotateX(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({
      color: 0x65efff, emissive: 0x095571, roughness: .45
    }), 144);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.panel.className = 'glass-panel wind-panel';
    this.reading.textContent = '바람 조회 중';
    this.reading.className = 'wind-reading';
    this.button.className = 'wind-toggle wind-action';
    this.button.setAttribute('aria-label','바람 화살표');
    this.button.title = '전체 보기에서만 바람 화살표를 표시합니다';
    this.toggle.onchange = this.syncToggle;
    this.button.onclick = () => this.toggle.click();
    this.syncToggle();
    const link = document.createElement('a');
    link.href = 'https://open-meteo.com/';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '지상 10m · Open-Meteo';
    this.dial.className = 'wind-dial';
    this.dial.setAttribute('aria-hidden','true');
    this.north.textContent = 'N';
    this.dial.append(this.north, this.pointer);
    const info = document.createElement('div');
    this.relative.className = 'wind-relative';
    info.append(this.reading, this.relative, link);
    const fold = document.createElement('button');
    fold.className = 'wind-fold';
    const setFolded = (folded: boolean) => {
      this.panel.classList.toggle('folded', folded);
      fold.setAttribute('aria-expanded', String(!folded));
      fold.title = folded ? '바람 나침판 펼치기' : '바람 나침판 접기';
      fold.setAttribute('aria-label', fold.title);
      fold.textContent = folded ? '‹' : '›';
    };
    fold.onclick = () => setFolded(!this.panel.classList.contains('folded'));
    setFolded(false);
    this.panel.append(fold, this.dial, info, this.button);
    document.body.append(this.panel);
    void this.refresh();
    this.timer = window.setInterval(() => void this.refresh(), 600000);
    document.addEventListener('visibilitychange', this.resume);
  }

  private resume = () => {
    if (!document.hidden) void this.refresh();
  };

  private async refresh() {
    this.request?.abort();
    const controller = this.request = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const params = new URLSearchParams({
        latitude: this.meta.centerLat.toFixed(5), longitude: this.meta.centerLon.toFixed(5),
        current: 'wind_speed_10m,wind_direction_10m', wind_speed_unit: 'ms', timeformat: 'unixtime'
      });
      const res = await fetch('https://api.open-meteo.com/v1/forecast?' + params,
        { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw Error();
      const {wind_speed_10m: speed, wind_direction_10m: from, time} = (await res.json()).current;
      if (![speed, from, time].every(Number.isFinite) || speed < 0 || from < 0 || from > 360 ||
          Math.abs(Date.now() - time * 1000) > 1800000) throw Error();
      const rad = THREE.MathUtils.degToRad(from);
      // Meteorological bearings specify the source. East is +X and south is +Z.
      this.direction.set(-Math.sin(rad), 0, Math.cos(rad));
      this.speed = speed;
      const names = ['북','북동','동','남동','남','남서','서','북서'];
      const i = Math.round(from / 45);
      const flow = speed ? names[i % 8] + '풍 → ' + names[(i + 4) % 8] : '무풍';
      const stamp = new Date(time * 1000).toLocaleTimeString('ko-KR',
        { timeZone:'Asia/Tokyo', hourCycle:'h23', hour:'2-digit', minute:'2-digit' });
      this.reading.textContent = flow + '  ' + speed.toFixed(1) + ' m/s · ' + stamp;
    } catch {
      if (controller !== this.request) return;
      this.speed = 0;
      this.reading.textContent = '바람 정보 없음';
    } finally {
      clearTimeout(timeout);
    }
  }

  update(dt: number, camera: THREE.Camera, target: THREE.Vector3, isOverview: boolean, ground: (x:number,z:number)=>number) {
    this.mesh.visible = isOverview && this.toggle.checked && this.speed > 0;
    this.pointer.hidden = !this.speed;
    const yaw = Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]);
    this.north.style.transform = 'rotate(' + yaw + 'rad) translateY(-23px)';
    this.relative.hidden = !this.speed;
    if (!this.speed) {
      this.angle = undefined;
      return;
    }
    const desired = Math.atan2(this.direction.x, -this.direction.z);
    this.angle ??= desired;
    const delta = desired - this.angle;
    this.angle += Math.atan2(Math.sin(delta), Math.cos(delta)) *
      (this.reduced.matches ? 1 : 1 - Math.exp(-dt * 16));
    if (!this.reduced.matches) this.phase += dt * (1.5 + this.speed * .18);
    const flutter = this.reduced.matches ? 0 : .045 * Math.sin(this.phase) + .018 * Math.sin(this.phase*2.4);
    const screenAngle = yaw + this.angle + flutter;
    const sector = THREE.MathUtils.euclideanModulo(Math.round((yaw + desired) * 4 / Math.PI), 8);
    const label = ['뒷바람','뒤에서 우측으로','오른쪽으로','앞에서 우측으로','맞바람','앞에서 좌측으로','왼쪽으로','뒤에서 좌측으로'][sector];
    const caption = '시점 기준 · ' + label;
    if (this.relative.textContent !== caption) this.relative.textContent = caption;
    this.pointer.style.transform = 'rotate(' + screenAngle + 'rad)';
    this.bearing = Math.PI - this.angle - flutter;
    if (!this.mesh.visible) return;
    const d = camera.position.distanceTo(target);
    const spacing = THREE.MathUtils.clamp(d * .16, 28, 180);
    const span = spacing * 12;
    const bearing = this.bearing;
    this.flow.set(Math.sin(bearing), 0, Math.cos(bearing));
    if (!this.reduced.matches) this.drift.addScaledVector(this.flow, dt * this.speed * 4);
    const wrap = (v:number) => THREE.MathUtils.euclideanModulo(v + span/2, span) - span/2;
    const arrow = this.marker;
    arrow.rotation.y = bearing;
    arrow.scale.setScalar(THREE.MathUtils.clamp(d * .016, 1.5, 24));
    let count = 0;
    for (let i = 0; i < 144; i++) {
      const row = Math.floor(i / 12);
      const x = target.x + wrap((i%12 + (row%2)*.5)*spacing + this.drift.x - target.x);
      const z = target.z + wrap(row*spacing + this.drift.z - target.z);
      if (Math.abs(x) > this.meta.widthMeters/2 || Math.abs(z) > this.meta.depthMeters/2) continue;
      arrow.position.set(x, ground(x,z) + 42 + 6 * Math.sin(i * 5.2), z);
      arrow.updateMatrix();
      this.mesh.setMatrixAt(count++, arrow.matrix);
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.request?.abort();
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.resume);
    this.toggle.onchange = null;
    this.panel.remove();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
