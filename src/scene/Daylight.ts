import * as THREE from 'three';
import SunCalc from 'suncalc';

const rad = Math.PI / 180;
const jst = 9 * 3600000;
const element = (id: string) => document.getElementById(id)!;
const bearing = (angle: number) => (angle / rad + 360) % 360;
const compass = (angle: number) =>
  ['북','북동','동','남동','남','남서','서','북서'][Math.round(bearing(angle) / 45) % 8];

function body(position: {azimuth: number; altitude: number}) {
  // SunCalc measures west from south. World +X is east, +Z is south.
  const az = position.azimuth + Math.PI;
  const alt = position.altitude;
  const dir = new THREE.Vector3(Math.sin(az)*Math.cos(alt), Math.sin(alt), -Math.cos(az)*Math.cos(alt));
  const label = alt < 0 ? '지평선 아래' :
    `${compass(az)} ${Math.round(bearing(az)) % 360}° · 고도 ${Math.round(alt / rad)}°`;
  return {az, alt, dir, label};
}

export class Daylight {
  readonly key = new THREE.DirectionalLight(0xffffff, 1.55);
  readonly ambient = new THREE.HemisphereLight(0xeef7ff, 0x324d34, 1.15);
  readonly relief = new THREE.Vector3(0.65, 0.55, 0.65);
  readonly sky = {
    showBodies: {value: false},
    sunDir: {value: new THREE.Vector3(0,1,0)},
    moonDir: {value: new THREE.Vector3()},
    topColor: {value: new THREE.Color(0x2568a6)},
    horizonColor: {value: new THREE.Color(0xc4dceb)},
  };
  private enabled = false;
  private timer?: number;
  private live = true;
  private readonly eye = new THREE.Vector3();
  private sun?: ReturnType<typeof body>;
  private moon?: ReturnType<typeof body>;
  private view: 'course' | 'sun' | 'moon' = 'course';
  private skyCamera = new THREE.PerspectiveCamera(62, 1, 1, 12000);

  get sunlight() {
    return this.enabled && this.view === 'course' && !!this.sun && this.sun.alt > 0;
  }

  private selectView(view: 'course' | 'sun' | 'moon') {
    this.view = view;
    document.body.classList.toggle('sky-facing', view !== 'course');
    for (const name of ['course','sun','moon']) {
      element('view-' + name).setAttribute('aria-pressed', String(name === view));
    }
    element('sun-flow').hidden = !this.enabled;
  }

  cameraFor(course: THREE.PerspectiveCamera, target: THREE.Vector3) {
    if (this.view === 'course') return course;
    const camera = this.skyCamera;
    const body = this.view === 'sun' ? this.sun! : this.moon!;
    const pitch = Math.max(0, body.alt - (innerWidth <= 768 ? 0 : 10 * rad));
    camera.position.set(target.x, Math.max(270, target.y + 90), target.z);
    camera.rotation.set(pitch, -body.az, 0, 'YXZ');
    camera.setViewOffset(innerWidth, innerHeight, 0,
      innerWidth <= 768 ? -innerHeight * 0.13 : 0, innerWidth, innerHeight);
    return camera;
  }

  constructor() {
    this.key.position.set(600, 1400, 750);
    const shadow = this.key.shadow;
    shadow.mapSize.set(2048, 2048);
    Object.assign(shadow.camera, {left:-1000, right:1000, bottom:-1000, top:1000, near:10, far:3300});
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -0.00004;
    shadow.normalBias = 0.12;
  }

  bind(lat: number, lon: number) {
    for (const name of ['course','sun','moon'] as const) {
      element('view-' + name).onclick = () => this.selectView(name);
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.view !== 'course') this.selectView('course');
    });
    document.addEventListener('click', e => {
      if (this.view !== 'course' && e.target instanceof Element &&
          e.target.closest('button') && !e.target.closest('#daylight')) this.selectView('course');
    }, true);
    const toggle = element('btn-daylight');
    const slider = element('sky-slider') as HTMLInputElement;
    const update = () => {
      if (!this.enabled) return;
      const now = Date.now();
      const local = new Date(now + jst);
      if (this.live) slider.valueAsNumber = local.getUTCHours()*60 + local.getUTCMinutes();
      local.setUTCHours(0, slider.valueAsNumber, 0, 0);
      const time = this.live ? new Date(now) : new Date(local.getTime() - jst);
      const stamp = local.toISOString().slice(5,16).replace('-', '/').replace('T',' ');
      element('sky-time').textContent = `${stamp} JST · ${this.live ? '실시간' : '시간 조절'}`;
      slider.setAttribute('aria-valuetext', stamp);
      this.sun = body(SunCalc.getPosition(time,lat,lon));
      this.moon = body(SunCalc.getMoonPosition(time,lat,lon));
      const {sun, moon} = this;
      // Keep the horizon in view through twilight, even after the sun sets.
      (element('view-sun') as HTMLButtonElement).disabled = sun.alt < -9 * rad && this.view !== 'sun';
      (element('view-moon') as HTMLButtonElement).disabled = moon.alt < 0;
      element('sun-flow').hidden = !this.enabled;
      element('sun-info').textContent = '해  ' + sun.label;
      element('moon-info').textContent = '달  ' + moon.label;
      element('ray-info').textContent = sun.alt >= 0 ?
        `햇빛은 ${compass(sun.az)}쪽에서 비칩니다` : '직사광 없음';
      const day = THREE.MathUtils.smoothstep(sun.alt/rad, -6, 12);
      const high = THREE.MathUtils.smoothstep(sun.alt/rad, 0, 35);
      this.sky.sunDir.value.copy(sun.dir);
      this.sky.moonDir.value.copy(moon.dir);
      this.sky.topColor.value.set(0x07122e).lerp(new THREE.Color(0x2568a6),day);
      this.sky.horizonColor.value.set(0x283454).lerp(new THREE.Color(0xffad74),day)
        .lerp(new THREE.Color(0xc4dceb),high);
      const light = sun.alt >= 0 ? sun : moon;
      this.key.position.copy(light.dir).multiplyScalar(1800);
      this.key.color.set(sun.alt >= 0 ? 0xffab64 : 0xadcaff).lerp(new THREE.Color(0xffffff), high);
      this.key.intensity = sun.alt >= 0 ? 0.75 + high : Math.max(0, moon.dir.y)*0.55;
      this.ambient.intensity = 0.65 + 0.5*day;
      this.ambient.color.set(0x829ddb).lerp(new THREE.Color(0xeef7ff),day);
      this.relief.copy(this.key.intensity > 0 ? light.dir : new THREE.Vector3(0,1,0));
    };
    toggle.onclick = () => {
      this.enabled = !this.enabled;
      toggle.classList.toggle('active', this.enabled);
      toggle.setAttribute('aria-pressed', String(this.enabled));
      element('daylight').classList.toggle('hidden', !this.enabled);
      this.live = true;
      this.sky.showBodies.value = this.enabled;
      if (!this.enabled) {
        window.clearInterval(this.timer);
        this.sky.sunDir.value.set(0,1,0);
        this.sky.moonDir.value.setScalar(0);
        this.sky.topColor.value.set(0x2568a6);
        this.sky.horizonColor.value.set(0xc4dceb);
        this.selectView('course');
        this.key.position.set(600,1400,750);
        this.key.color.set(0xffffff);
        this.key.intensity = 1.55;
        this.ambient.intensity = 1.15;
        this.ambient.color.set(0xeef7ff);
        this.relief.set(0.65,0.55,0.65);
      } else {
        update();
        this.timer = window.setInterval(() => { if (this.live) update(); }, 15000);
      }
    };
    slider.oninput = () => { this.live = false; update(); };
    element('sky-now').onclick = () => { this.live = true; update(); };
  }

  dispose() {
    window.clearInterval(this.timer);
    this.key.shadow.dispose();
  }

  // Angular margin beyond the frustum, including the radius of the rendered disc.
  private edgeWeight(camera: THREE.PerspectiveCamera, v: THREE.Vector3, radius: number) {
    const p = camera.projectionMatrix.elements;
    const horizontal = Math.atan2(Math.abs(v.x), -v.z) - Math.atan(1/p[0]);
    const vertical = Math.atan2(Math.abs(v.y), -v.z) - Math.atan(1/p[5]);
    return THREE.MathUtils.smoothstep(Math.max(horizontal, vertical), radius, radius + 12*rad);
  }

  orient(camera: THREE.PerspectiveCamera, yaw: number) {
    if (!this.enabled || !this.sun || !this.moon) return;
    const facing = element('light-facing');
    const flow = element('sun-flow');
    facing.hidden = !this.sunlight;
    if (!this.sunlight) {
      flow.style.opacity = '0';
      return;
    }
    const angle = yaw + this.sun.az;
    const direction = ['정면 역광','오른쪽 전방 역광','오른쪽 측광','오른쪽 후방 순광',
      '뒤쪽 순광','왼쪽 후방 순광','왼쪽 측광','왼쪽 전방 역광'][Math.round(bearing(angle)/45)%8];
    const text = `${direction} · 태양 고도 ${Math.round(this.sun.alt/rad)}°`;
    if (facing.textContent !== text) facing.textContent = text;

    const moonWeight = this.moon.alt < 0 ? 1 : this.edgeWeight(camera,
      this.eye.copy(this.moon.dir).transformDirection(camera.matrixWorldInverse), 0.041);
    const v = this.eye.copy(this.sun.dir).transformDirection(camera.matrixWorldInverse);
    const sunWeight = this.edgeWeight(camera, v, 0.042);
    const opacity = Math.min(sunWeight, moonWeight) * THREE.MathUtils.smoothstep(this.sun.alt,0,3*rad);
    flow.style.opacity = opacity.toFixed(3);
    if (!opacity) return;

    // Use the view-space ray without a perspective divide, which flips behind the camera.
    const rear = THREE.MathUtils.smoothstep(-Math.cos(angle), 0, 0.8);
    const dx = THREE.MathUtils.lerp(v.x, Math.sin(angle), rear);
    const dy = THREE.MathUtils.lerp(-v.y, -Math.cos(angle), rear);
    if (Math.hypot(dx,dy) < 1e-6) return;
    const screen = Math.atan2(-dy,-dx);
    const cx = innerWidth/2, cy = innerHeight/2;
    const scale = Math.min(cx/Math.abs(dx), cy/Math.abs(dy));
    flow.style.setProperty('--beam',
      `translate(${cx+dx*scale}px,${cy+dy*scale}px) rotate(${screen}rad)`);
  }
}
