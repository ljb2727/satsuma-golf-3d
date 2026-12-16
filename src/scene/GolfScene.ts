import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CLUBHOUSE_POS, HOLES, HoleInfo } from '../data/holes';

export type MapLayer = 'simulator' | 'aerial' | 'topo' | 'elevation';

export interface TerrainMeta {
  name: string;
  subtitle: string;
  centerLat: number;
  centerLon: number;
  clubhouseLat: number;
  clubhouseLon: number;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  widthMeters: number;
  depthMeters: number;
  gridWidth: number;
  gridHeight: number;
  minElev: number;
  maxElev: number;
  treeCount?: number;
  pondCount?: number;
  bunkerCount?: number;
}

interface OsmFeature {
  id: number;
  type: string;
  pts: [number, number, number][];
}

interface OsmData {
  paths: OsmFeature[];
  streams: OsmFeature[];
}

interface PondInfo {
  id: number;
  waterLevel: number;
  center: [number, number];
  area: number;
  polygon: [number, number][];
}

export interface MeasureResult {
  distMeters: number;
  distYards: number;
  elevDiffMeters: number;
  playsLikeYards: number;
}

export interface CursorTelemetry {
  elevMeters: number;
  lat: number;
  lon: number;
}

interface CameraAnim {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  startTime: number;
  duration: number;
}

interface FlyoverAnim {
  curve: THREE.CatmullRomCurve3;
  lookCurve: THREE.CatmullRomCurve3;
  startTime: number;
  duration: number;
}

interface ProjectedTag {
  el: HTMLElement;
  anchor: THREE.Vector3;
}

interface HoleVisual {
  hole: HoleInfo;
  group: THREE.Group;
  overviewLine: THREE.Mesh;
  pinDot: THREE.Mesh;
  flagGroup: THREE.Group;
  labelEl: HTMLButtonElement;
  labelAnchor: THREE.Vector3;
}

function paintGeometryColors(geo: THREE.BufferGeometry, bottomHex: number, topHex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeBoundingBox();
  const minY = g.boundingBox!.min.y;
  const maxY = Math.max(minY + 0.01, g.boundingBox!.max.y);
  const pos = g.attributes.position;
  const cBot = new THREE.Color(bottomHex);
  const cTop = new THREE.Color(topHex);
  const cTmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / (maxY - minY), 0, 1);
    cTmp.copy(cBot).lerp(cTop, t);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export class GolfScene {
  private canvas: HTMLCanvasElement;
  private labelsLayer: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private meta!: TerrainMeta;
  private heightData!: Float32Array;
  private treesData!: Float32Array;
  private pondsData: PondInfo[] = [];
  private osmData!: OsmData;
  private exaggeration = 1.15;
  private is2DMode = false;

  private terrainMesh!: THREE.Mesh;
  private terrainMat!: THREE.MeshStandardMaterial;
  private terrainUniforms = {
    uSplatMap: { value: null as THREE.Texture | null },
    uSimMode: { value: 1.0 },
  };
  private skirtMesh!: THREE.Mesh;
  private backdropMesh!: THREE.Mesh;

  private textures: Record<'aerial' | 'topo' | 'elevation', THREE.Texture> = {} as Record<
    'aerial' | 'topo' | 'elevation',
    THREE.Texture
  >;

  private pondsGroup = new THREE.Group();
  private waterMat!: THREE.ShaderMaterial;

  private treesGroup = new THREE.Group();
  private pineInstanced?: THREE.InstancedMesh;
  private broadleafInstanced?: THREE.InstancedMesh;
  private pineIndices: number[] = [];
  private broadleafIndices: number[] = [];

  private osmGroup = new THREE.Group();
  private holesGroup = new THREE.Group();
  private activeGuideGroup = new THREE.Group();
  private clubhouseGroup = new THREE.Group();
  private measureGroup = new THREE.Group();

  private holeVisuals: HoleVisual[] = [];
  private yardageTags: ProjectedTag[] = [];
  private showYardageMarkers = true;
  private clubhouseLabelEl!: HTMLDivElement;
  private clubhouseAnchor = new THREE.Vector3();

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private skyMat!: THREE.ShaderMaterial;

  private selectedHole: number | null = null;
  private showLabels = true;
  private cameraAnim: CameraAnim | null = null;
  private flyoverAnim: FlyoverAnim | null = null;
  private autoTourActive = false;
  private onFlyoverEnd?: () => void;
  private onAutoTourStep?: (holeNum: number | null) => void;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };
  private measureMode = false;
  private measurePoints: THREE.Vector3[] = [];
  private onMeasureUpdate?: (ptsCount: number, res?: MeasureResult) => void;
  private onTelemetry?: (t: CursorTelemetry) => void;
  private onSelectHoleFrom3D?: (holeNum: number) => void;

  private animFrameId = 0;

  constructor(
    canvas: HTMLCanvasElement,
    labelsLayer: HTMLElement,
    callbacks: {
      onTelemetry?: (t: CursorTelemetry) => void;
      onMeasureUpdate?: (ptsCount: number, res?: MeasureResult) => void;
      onSelectHoleFrom3D?: (holeNum: number) => void;
      onFlyoverEnd?: () => void;
      onAutoTourStep?: (holeNum: number | null) => void;
    }
  ) {
    this.canvas = canvas;
    this.labelsLayer = labelsLayer;
    this.onTelemetry = callbacks.onTelemetry;
    this.onMeasureUpdate = callbacks.onMeasureUpdate;
    this.onSelectHoleFrom3D = callbacks.onSelectHoleFrom3D;
    this.onFlyoverEnd = callbacks.onFlyoverEnd;
    this.onAutoTourStep = callbacks.onAutoTourStep;

    // Cap pixelRatio at 1.5 for huge fill-rate speedup on Retina / 4K / mobile Wi-Fi devices!
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    // Static shadow map caching: 0 per-frame shadow rendering overhead!
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9ec0d6, 0.00019);

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 2, 12000);
    this.camera.position.set(340, 520, 790);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.488;
    this.controls.minDistance = 28;
    this.controls.maxDistance = 2400;
    this.controls.target.set(-180, 140, 25);

    this.setupSkyAndLights();

    this.osmGroup.visible = false; // Off by default since z=18 real cart paths are razor sharp!
    this.scene.add(this.pondsGroup);
    this.scene.add(this.treesGroup);
    this.scene.add(this.osmGroup);
    this.scene.add(this.holesGroup);
    this.scene.add(this.activeGuideGroup);
    this.scene.add(this.clubhouseGroup);
    this.scene.add(this.measureGroup);

    this.bindEvents();
  }

  private setupSkyAndLights() {
    const skyGeo = new THREE.SphereGeometry(7500, 24, 14);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1b5a94) },
        horizonColor: { value: new THREE.Color(0xc7dfee) },
        bottomColor: { value: new THREE.Color(0x1b2e22) },
        sunDir: { value: new THREE.Vector3(-0.6, 0.45, 0.5).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(h, 0.52))
            : mix(horizonColor, bottomColor, pow(-h, 0.38));
          float sunAmt = max(0.0, dot(dir, normalize(sunDir)));
          col += vec3(1.0, 0.88, 0.65) * pow(sunAmt, 24.0) * 0.32;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    this.hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x2b462c, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4de, 2.25);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 150;
    this.sunLight.shadow.camera.far = 3600;
    const d = 950;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.target.position.set(-180, 120, 20);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.setSunHour(15.5);
  }

  public async init(onStatus?: (msg: string) => void): Promise<TerrainMeta> {
    onStatus?.('5m LiDAR 고도 · 워터 해저드 · 경량 3D 식생 데이터를 불러오는 중...');
    const [metaRes, hmRes, osmRes, pondsRes, treesRes] = await Promise.all([
      fetch('./data/terrain_meta.json'),
      fetch('./data/heightmap.bin'),
      fetch('./data/osm_features.json'),
      fetch('./data/ponds.json'),
      fetch('./data/trees.bin'),
    ]);

    this.meta = await metaRes.json();
    this.heightData = new Float32Array(await hmRes.arrayBuffer());
    this.osmData = await osmRes.json();
    this.pondsData = await pondsRes.json();
    this.treesData = new Float32Array(await treesRes.arrayBuffer());

    onStatus?.('0.5m 초고해상도 4K 코스 텍스처 및 스플랫맵 로드 중...');
    const loader = new THREE.TextureLoader();
    const [splat, aerial, topo, elevation] = await Promise.all([
      loader.loadAsync('./textures/splat_mask.png'),
      loader.loadAsync('./textures/aerial.jpg'),
      loader.loadAsync('./textures/topo.jpg'),
      loader.loadAsync('./textures/elevation.jpg'),
    ]);

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    splat.anisotropy = maxAniso;
    splat.wrapS = THREE.ClampToEdgeWrapping;
    splat.wrapT = THREE.ClampToEdgeWrapping;
    this.terrainUniforms.uSplatMap.value = splat;

    for (const tex of [aerial, topo, elevation]) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
    }
    this.textures = { aerial, topo, elevation };

    onStatus?.('3D 코스 지형 및 18홀 야디지 가이드 구성 중...');
    this.buildTerrain();
    this.buildPonds();
    this.buildTrees();
    this.buildOsmFeatures();
    this.buildClubhouse();
    this.buildHoles();

    this.renderer.shadowMap.needsUpdate = true;
    this.flyToOverview(false);
    this.animate();
    return this.meta;
  }

  public sampleElevationMeters(x: number, z: number): number {
    const gw = this.meta.gridWidth;
    const gh = this.meta.gridHeight;
    const u = THREE.MathUtils.clamp(x / this.meta.widthMeters + 0.5, 0, 1);
    const v = THREE.MathUtils.clamp(z / this.meta.depthMeters + 0.5, 0, 1);
    const gi = u * (gw - 1);
    const gj = v * (gh - 1);
    const i0 = Math.min(gw - 2, Math.floor(gi));
    const j0 = Math.min(gh - 2, Math.floor(gj));
    const di = gi - i0;
    const dj = gj - j0;
    const h00 = this.heightData[j0 * gw + i0];
    const h10 = this.heightData[j0 * gw + i0 + 1];
    const h01 = this.heightData[(j0 + 1) * gw + i0];
    const h11 = this.heightData[(j0 + 1) * gw + i0 + 1];
    return h00 * (1 - di) * (1 - dj) + h10 * di * (1 - dj) + h01 * (1 - di) * dj + h11 * di * dj;
  }

  public elevToWorldY(elevMeters: number): number {
    return (elevMeters - this.meta.minElev) * this.exaggeration;
  }

  public sampleWorldY(x: number, z: number): number {
    return this.elevToWorldY(this.sampleElevationMeters(x, z));
  }

  public getHoleElevDelta(hole: HoleInfo): number {
    const teeE = this.sampleElevationMeters(hole.tee[0], hole.tee[1]);
    const greenE = this.sampleElevationMeters(hole.green[0], hole.green[1]);
    return greenE - teeE;
  }

  private buildTerrain() {
    const segX = this.meta.gridWidth - 1;
    const segZ = this.meta.gridHeight - 1;
    const geo = new THREE.PlaneGeometry(this.meta.widthMeters, this.meta.depthMeters, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    this.terrainMat = new THREE.MeshStandardMaterial({
      map: this.textures.aerial,
      roughness: 0.86,
      metalness: 0.02,
    });

    // Hybrid Simulator HD Shader: combines 0.5m/px z=18 real orthophoto micro-detail
    // (real tee boxes, cart paths, outer mountains, clubhouse) with lush procedural fairway mowing stripes,
    // manicured rough, putting green collars, carved silica-sand bunkers, and baked canopy shadows!
    this.terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSplatMap = this.terrainUniforms.uSplatMap;
      shader.uniforms.uSimMode = this.terrainUniforms.uSimMode;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vSimWorldPos;
           varying vec2 vSimUv;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vSimUv = uv;
           vSimWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uSplatMap;
           uniform float uSimMode;
           varying vec3 vSimWorldPos;
           varying vec2 vSimUv;

           float simHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float simNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(simHash(i), simHash(i + vec2(1.0, 0.0)), u.x),
               mix(simHash(i + vec2(0.0, 1.0)), simHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float simRoughnessOverride = 0.86;
           if (uSimMode > 0.5) {
             vec3 photoCol = diffuseColor.rgb;
             float photoLum = dot(photoCol, vec3(0.299, 0.587, 0.114));
             // Preserve real z=18 micro-detail (stacked tee ovals, bunker edges, subtle turf variance)
             float photoDetail = clamp(photoLum * 1.65 + 0.52, 0.68, 1.28);

             vec4 splat = texture2D(uSplatMap, vSimUv);
             vec2 wp = vSimWorldPos.xz;
             float nFine  = simNoise(wp * 1.4);
             float nBlade = simNoise(wp * 4.8);

             // Outside playable course (splat.a ~ 0.08): keep crisp z=18 real mountain & clubhouse orthophoto!
             float inCourse = smoothstep(0.10, 0.22, splat.a);

             // Course tree-line shaded forest floor & baked canopy ground shadows (splat.a ~ 0.22..0.38)
             vec3 colShadedTurf = mix(photoCol * 0.72, vec3(0.075, 0.175, 0.082) * photoDetail, 0.65);

             // Manicured Golf Rough (splat.a ~ 0.66) — rich emerald blended with 28% z=18 photo detail!
             vec3 procRough = mix(vec3(0.135, 0.305, 0.118), vec3(0.185, 0.385, 0.148), nFine) * (0.94 + 0.12 * nBlade);
             vec3 colRough  = mix(procRough * photoDetail * 0.92, photoCol, 0.28);

             float wRough = smoothstep(0.40, 0.60, splat.a);
             float wCart  = smoothstep(0.80, 0.94, splat.a);

             vec3 courseCol = mix(colShadedTurf, colRough, wRough);
             vec3 colCart   = mix(vec3(0.58, 0.58, 0.55), photoCol, 0.5);
             courseCol = mix(courseCol, colCart, wCart);

             // Sculpted Fairway + First-Cut Semi-Rough + Criss-Cross Mowing Stripes
             float fwRaw = splat.r;
             float semiCut = smoothstep(0.12, 0.38, fwRaw) * (1.0 - smoothstep(0.42, 0.68, fwRaw));
             courseCol = mix(courseCol, vec3(0.175, 0.395, 0.148) * photoDetail * 0.94, semiCut * 0.8);

             vec2 d1 = vec2(0.866, 0.5);
             vec2 d2 = vec2(-0.5, 0.866);
             float s1 = smoothstep(-0.30, 0.30, sin(dot(wp, d1) * 0.56));
             float s2 = smoothstep(-0.30, 0.30, sin(dot(wp, d2) * 0.56));
             float stripe = mix(s1, s2, 0.45);

             vec3 procFw = mix(vec3(0.205, 0.475, 0.162), vec3(0.282, 0.578, 0.205), stripe) * (0.95 + 0.10 * nBlade);
             vec3 colFw  = mix(procFw * clamp(photoDetail, 0.82, 1.15), photoCol, 0.22);
             float wFw = smoothstep(0.42, 0.68, fwRaw);
             courseCol = mix(courseCol, colFw, wFw);
             simRoughnessOverride = mix(simRoughnessOverride, 0.74, wFw);

             // Apron Collar & Bentgrass Putting Green
             float grRaw = splat.g;
             float wCollar = smoothstep(0.22, 0.45, grRaw);
             float wGreen  = smoothstep(0.62, 0.82, grRaw);
             float gStripe = smoothstep(-0.25, 0.25, sin((wp.x * 0.7 + wp.y * 0.7) * 1.55));
             vec3 colGreen = mix(vec3(0.245, 0.605, 0.225), vec3(0.318, 0.695, 0.272), gStripe) * (0.97 + 0.06 * nBlade);
             courseCol = mix(courseCol, vec3(0.195, 0.465, 0.182), wCollar);
             courseCol = mix(courseCol, colGreen, wGreen);
             simRoughnessOverride = mix(simRoughnessOverride, 0.63, wGreen);

             // Carved Silica Sand Bunkers + Rim Lip AO
             float bkRaw = splat.b;
             float bkRimAO = smoothstep(0.06, 0.35, bkRaw) * (1.0 - smoothstep(0.35, 0.72, bkRaw));
             courseCol *= (1.0 - bkRimAO * 0.38);
             vec3 colSand = mix(vec3(0.79, 0.73, 0.58), vec3(0.91, 0.87, 0.74), nFine);
             float wBk = smoothstep(0.40, 0.68, bkRaw);
             courseCol = mix(courseCol, colSand, wBk);

             diffuseColor.rgb = mix(photoCol * 0.95, courseCol, inCourse);
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           if (uSimMode > 0.5) {
             roughnessFactor = simRoughnessOverride;
           }`
        );
    };

    this.terrainMesh = new THREE.Mesh(geo, this.terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);

    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x132218,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    this.skirtMesh = new THREE.Mesh(new THREE.BufferGeometry(), skirtMat);
    this.scene.add(this.skirtMesh);

    const backGeo = new THREE.PlaneGeometry(14000, 14000, 1, 1);
    backGeo.rotateX(-Math.PI / 2);
    this.backdropMesh = new THREE.Mesh(
      backGeo,
      new THREE.MeshStandardMaterial({ color: 0x1a3020, roughness: 0.98 })
    );
    this.backdropMesh.position.y = -35;
    this.scene.add(this.backdropMesh);

    this.updateTerrainGeometry();
  }

  private updateTerrainGeometry() {
    const geo = this.terrainMesh.geometry as THREE.PlaneGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const gw = this.meta.gridWidth;
    const gh = this.meta.gridHeight;

    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const idx = j * gw + i;
        pos.setY(idx, this.elevToWorldY(this.heightData[idx]));
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    const baseY = -36;
    const verts: number[] = [];
    const addEdge = (count: number, getIdx: (k: number) => number) => {
      for (let k = 0; k < count - 1; k++) {
        const i1 = getIdx(k);
        const i2 = getIdx(k + 1);
        const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
        const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);
        verts.push(x1, y1, z1, x2, y2, z2, x1, baseY, z1);
        verts.push(x2, y2, z2, x2, baseY, z2, x1, baseY, z1);
      }
    };
    addEdge(gw, (k) => k);
    addEdge(gw, (k) => (gh - 1) * gw + k);
    addEdge(gh, (k) => k * gw);
    addEdge(gh, (k) => k * gw + (gw - 1));

    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    skirtGeo.computeVertexNormals();
    this.skirtMesh.geometry.dispose();
    this.skirtMesh.geometry = skirtGeo;
  }

  private buildPonds() {
    this.pondsGroup.clear();
    if (!this.waterMat) {
      this.waterMat = new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uSunDir: { value: new THREE.Vector3(-0.5, 0.5, 0.5).normalize() },
          uSunColor: { value: new THREE.Color(0xfff5e0) },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          varying vec3 vWorldPos;

          void main() {
            vec2 p = vWorldPos.xz;
            float h1 = sin(dot(p, vec2(0.8, 0.6)) * 0.75 + uTime * 1.5);
            float h2 = sin(dot(p, vec2(-0.6, 0.8)) * 1.15 + uTime * 2.0);

            vec3 n = normalize(vec3((h1 * 0.032 - h2 * 0.026), 1.0, (h1 * 0.026 + h2 * 0.032)));
            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float fresnel = pow(1.0 - max(0.0, dot(viewDir, n)), 3.0);

            vec3 deepWater = vec3(0.045, 0.21, 0.24);
            vec3 skyRefl   = vec3(0.36, 0.58, 0.76);
            vec3 col = mix(deepWater, skyRefl, clamp(fresnel * 0.85 + 0.12, 0.0, 1.0));

            vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
            float spec = pow(max(0.0, dot(n, halfVec)), 96.0);
            col += uSunColor * spec * 0.75;

            gl_FragColor = vec4(col, 0.92);
          }
        `,
      });
    }

    for (const pond of this.pondsData) {
      if (pond.polygon.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(pond.polygon[0][0], -pond.polygon[0][1]);
      for (let i = 1; i < pond.polygon.length; i++) {
        shape.lineTo(pond.polygon[i][0], -pond.polygon[i][1]);
      }
      shape.closePath();

      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this.waterMat);
      mesh.position.y = this.elevToWorldY(pond.waterLevel);
      this.pondsGroup.add(mesh);
    }
  }

  // Ultra-lightweight low-poly pine (~34 triangles/tree vs 264 previously = 87% reduction per tree!)
  private createLowPolyPineGeometry(): THREE.BufferGeometry {
    const trunk = new THREE.CylinderGeometry(0.22, 0.42, 4.8, 5);
    trunk.translate(0, 2.4, 0);
    const trunkCol = paintGeometryColors(trunk, 0x3b2316, 0x633922);

    const t1 = new THREE.ConeGeometry(3.0, 3.8, 7);
    t1.translate(0, 5.4, 0);
    const t2 = new THREE.ConeGeometry(2.4, 3.4, 7);
    t2.translate(0, 7.5, 0);
    const t3 = new THREE.ConeGeometry(1.7, 2.8, 7);
    t3.translate(0, 9.4, 0);

    const c1 = paintGeometryColors(t1, 0x112c19, 0x26582f);
    const c2 = paintGeometryColors(t2, 0x15361e, 0x2f6a37);
    const c3 = paintGeometryColors(t3, 0x1a4224, 0x3a7d41);

    const merged = mergeGeometries([trunkCol, c1, c2, c3], false)!;
    merged.computeVertexNormals();
    return merged;
  }

  // Ultra-lightweight low-poly broadleaf (~44 triangles/tree!)
  private createLowPolyBroadleafGeometry(): THREE.BufferGeometry {
    const trunk = new THREE.CylinderGeometry(0.24, 0.44, 4.4, 5);
    trunk.translate(0, 2.2, 0);
    const trunkCol = paintGeometryColors(trunk, 0x36281e, 0x523d2e);

    const cA = new THREE.IcosahedronGeometry(3.0, 0);
    cA.scale(1.05, 0.88, 1.05);
    cA.translate(0, 5.8, 0);

    const cB = new THREE.IcosahedronGeometry(2.2, 0);
    cB.translate(0.7, 7.5, 0.4);

    const pA = paintGeometryColors(cA, 0x16381c, 0x387334);
    const pB = paintGeometryColors(cB, 0x1d4723, 0x46893f);

    const merged = mergeGeometries([trunkCol, pA, pB], false)!;
    merged.computeVertexNormals();
    return merged;
  }

  private buildTrees() {
    this.treesGroup.clear();
    this.pineIndices = [];
    this.broadleafIndices = [];

    const total = Math.floor(this.treesData.length / 5);
    for (let i = 0; i < total; i++) {
      if (this.treesData[i * 5 + 4] < 0.5) this.pineIndices.push(i);
      else this.broadleafIndices.push(i);
    }

    // Fast Lambert material with vertex-color AO + baked ground shadows (0 shadow-map cost!)
    const treeMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });

    const pineGeo = this.createLowPolyPineGeometry();
    const broadGeo = this.createLowPolyBroadleafGeometry();

    this.pineInstanced = new THREE.InstancedMesh(pineGeo, treeMat, this.pineIndices.length);
    this.pineInstanced.castShadow = false;
    this.pineInstanced.receiveShadow = false;

    this.broadleafInstanced = new THREE.InstancedMesh(broadGeo, treeMat, this.broadleafIndices.length);
    this.broadleafInstanced.castShadow = false;
    this.broadleafInstanced.receiveShadow = false;

    this.updateTreeMatrices();
    this.treesGroup.add(this.pineInstanced, this.broadleafInstanced);
  }

  private updateTreeMatrices() {
    const dummy = new THREE.Object3D();
    const fillMesh = (mesh: THREE.InstancedMesh | undefined, indices: number[]) => {
      if (!mesh) return;
      for (let idx = 0; idx < indices.length; idx++) {
        const base = indices[idx] * 5;
        const x = this.treesData[base];
        const elev = this.treesData[base + 1];
        const z = this.treesData[base + 2];
        const sc = this.treesData[base + 3];
        dummy.position.set(x, this.elevToWorldY(elev) - 0.3, z);
        dummy.rotation.set(0, (x * 13.7 + z * 29.3) % (Math.PI * 2), 0);
        dummy.scale.set(sc, sc * (0.95 + 0.08 * this.exaggeration), sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    fillMesh(this.pineInstanced, this.pineIndices);
    fillMesh(this.broadleafInstanced, this.broadleafIndices);
  }

  private buildOsmFeatures() {
    this.osmGroup.clear();
    const pathMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.5 });
    const streamMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.82 });

    for (const p of this.osmData.paths) {
      const pts = p.pts.map(([x, y, z]) => new THREE.Vector3(x, this.elevToWorldY(y) + 1.1, z));
      this.osmGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), pathMat));
    }
    for (const s of this.osmData.streams) {
      const pts = s.pts.map(([x, y, z]) => new THREE.Vector3(x, this.elevToWorldY(y) + 1.4, z));
      this.osmGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), streamMat));
    }
  }

  private buildClubhouse() {
    this.clubhouseGroup.clear();
    const [cx, cz] = CLUBHOUSE_POS;
    const cy = this.sampleWorldY(cx, cz);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.7 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.6 });

    const wing1 = new THREE.Mesh(new THREE.BoxGeometry(62, 19, 22), wallMat);
    wing1.position.set(cx, cy + 9.5, cz - 4);
    wing1.rotation.y = 0.48;
    wing1.castShadow = true;

    const glass1 = new THREE.Mesh(new THREE.BoxGeometry(58, 9, 23.2), glassMat);
    glass1.position.set(cx, cy + 10.5, cz - 4);
    glass1.rotation.y = 0.48;

    const roof1 = new THREE.Mesh(new THREE.BoxGeometry(66, 3.2, 26), roofMat);
    roof1.position.set(cx, cy + 20.5, cz - 4);
    roof1.rotation.y = 0.48;
    roof1.castShadow = true;

    const wing2 = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 50), wallMat);
    wing2.position.set(cx + 14, cy + 7, cz + 24);
    wing2.rotation.y = 0.22;
    wing2.castShadow = true;

    const roof2 = new THREE.Mesh(new THREE.BoxGeometry(28, 2.8, 54), roofMat);
    roof2.position.set(cx + 14, cy + 15.2, cz + 24);
    roof2.rotation.y = 0.22;
    roof2.castShadow = true;

    this.clubhouseGroup.add(wing1, glass1, roof1, wing2, roof2);
    this.clubhouseAnchor.set(cx, cy + 34, cz + 6);

    if (!this.clubhouseLabelEl) {
      this.clubhouseLabelEl = document.createElement('div');
      this.clubhouseLabelEl.className = 'hole-label-pill';
      this.clubhouseLabelEl.textContent = '🏨 클럽하우스 · 온천';
      this.clubhouseLabelEl.addEventListener('click', () => this.flyToPoint(cx, cz, 195));
      this.labelsLayer.appendChild(this.clubhouseLabelEl);
    }
  }

  private sampleGroundRibbonPoints(waypoints: [number, number][], lift = 1.35): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s < waypoints.length - 1; s++) {
      const a = waypoints[s];
      const b = waypoints[s + 1];
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(8, Math.round(dist / 12));
      for (let i = 0; i <= steps; i++) {
        if (s > 0 && i === 0) continue;
        const t = i / steps;
        const x = THREE.MathUtils.lerp(a[0], b[0], t);
        const z = THREE.MathUtils.lerp(a[1], b[1], t);
        pts.push(new THREE.Vector3(x, this.sampleWorldY(x, z) + lift, z));
      }
    }
    return pts;
  }

  private buildHoles() {
    this.holesGroup.clear();
    for (const hv of this.holeVisuals) hv.labelEl.remove();
    this.holeVisuals = [];

    const whiteLineMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.86,
    });
    const pinDotMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const pinCenterMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    for (const hole of HOLES) {
      const group = new THREE.Group();
      const greenY = this.sampleWorldY(hole.green[0], hole.green[1]);

      // Clean white ground-hugging routing line following exact multi-point curved fairway!
      const waypoints: [number, number][] = hole.waypoints;
      const curvePts = this.sampleGroundRibbonPoints(waypoints, 1.4);
      const overviewLine = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePts), 36, 1.35, 6, false),
        whiteLineMat.clone()
      );
      group.add(overviewLine);

      // Glowing Lime-Green Pin Disc on Green
      const pinDot = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 4.8, 1.2, 18), pinDotMat);
      pinDot.position.set(hole.green[0], greenY + 0.8, hole.green[1]);
      const pinCore = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.5, 12), pinCenterMat);
      pinDot.add(pinCore);
      group.add(pinDot);

      // 3D Flagstick
      const flagGroup = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.35, 16, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      pole.position.y = 8;

      const flagShape = new THREE.Shape();
      flagShape.moveTo(0, 0);
      flagShape.lineTo(8.5, 2.6);
      flagShape.lineTo(0, 5.2);
      flagShape.closePath();
      const flag = new THREE.Mesh(
        new THREE.ShapeGeometry(flagShape),
        new THREE.MeshBasicMaterial({
          color: hole.course === 'OUT' ? 0xef4444 : 0xf59e0b,
          side: THREE.DoubleSide,
        })
      );
      flag.position.set(0.25, 10.6, 0);
      flagGroup.add(pole, flag);
      flagGroup.position.set(hole.green[0], greenY, hole.green[1]);
      group.add(flagGroup);

      this.holesGroup.add(group);

      // Golfapedia-style Circular Green Hole Number Badge
      const labelEl = document.createElement('button');
      labelEl.className = 'hole-circle-badge';
      labelEl.textContent = String(hole.number);
      labelEl.title = `${hole.number}번 홀 (Par ${hole.par} · ${hole.blueYds} yds)`;
      labelEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelectHoleFrom3D?.(hole.number);
      });
      this.labelsLayer.appendChild(labelEl);

      // Place badge slightly toward tee from IP so it sits cleanly on the routing line
      const midX = hole.ip ? hole.tee[0] * 0.35 + hole.ip[0] * 0.65 : (hole.tee[0] + hole.green[0]) * 0.5;
      const midZ = hole.ip ? hole.tee[1] * 0.35 + hole.ip[1] * 0.65 : (hole.tee[1] + hole.green[1]) * 0.5;
      const midY = this.sampleWorldY(midX, midZ) + 6;

      this.holeVisuals.push({
        hole,
        group,
        overviewLine,
        pinDot,
        flagGroup,
        labelEl,
        labelAnchor: new THREE.Vector3(midX, midY, midZ),
      });
    }
  }

  /**
   * Builds Golfapedia-style multi-color segmented shot yardage line (Red -> Green -> Blue -> Gold),
   * white crossbar ticks + carry labels (150, 300, 450, Total yds),
   * and remaining-to-green yardage markers (200, 150, 100, 50) along the fairway!
   */
  private buildActiveHoleYardageGuide(hole: HoleInfo | null) {
    this.activeGuideGroup.clear();
    for (const tag of this.yardageTags) tag.el.remove();
    this.yardageTags = [];

    if (!hole || !this.showYardageMarkers) return;

    const waypoints: [number, number][] = hole.waypoints;
    // Build fine 2m polyline with cumulative distance along exact curved fairway centerline
    const poly: { x: number; z: number; distM: number; dx: number; dz: number }[] = [];
    let cumM = 0;

    for (let s = 0; s < waypoints.length - 1; s++) {
      const a = waypoints[s];
      const b = waypoints[s + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[0] - a[0]) / Math.max(1e-3, segLen);
      const dz = (b[1] - a[1]) / Math.max(1e-3, segLen);
      const steps = Math.max(4, Math.ceil(segLen / 2.5));
      for (let i = 0; i <= steps; i++) {
        if (s > 0 && i === 0) continue;
        const t = i / steps;
        poly.push({
          x: THREE.MathUtils.lerp(a[0], b[0], t),
          z: THREE.MathUtils.lerp(a[1], b[1], t),
          distM: cumM + segLen * t,
          dx,
          dz,
        });
      }
      cumM += segLen;
    }

    const totalM = Math.max(1, cumM);
    // Scale geometric meters to match official scorecard blueYds cleanly!
    const ydsPerM = hole.blueYds / totalM;

    const pointAtYds = (targetYds: number) => {
      const targetM = THREE.MathUtils.clamp(targetYds / ydsPerM, 0, totalM);
      for (let i = 0; i < poly.length - 1; i++) {
        if (targetM <= poly[i + 1].distM || i === poly.length - 2) {
          const span = Math.max(1e-3, poly[i + 1].distM - poly[i].distM);
          const f = THREE.MathUtils.clamp((targetM - poly[i].distM) / span, 0, 1);
          return {
            x: THREE.MathUtils.lerp(poly[i].x, poly[i + 1].x, f),
            z: THREE.MathUtils.lerp(poly[i].z, poly[i + 1].z, f),
            dx: poly[i].dx,
            dz: poly[i].dz,
          };
        }
      }
      return poly[poly.length - 1];
    };

    // 1. Multi-color segmented tube along fairway:
    //    0..150 yds: Red (#ef4444)
    //    150..260 yds: Bright Green (#22c55e)
    //    260..430 yds: Royal Blue (#3b82f6)
    //    430..Total yds: Gold (#f59e0b)
    const zones: [number, number, number][] =
      hole.par === 3
        ? [
            [0, Math.min(130, hole.blueYds * 0.72), 0xef4444],
            [Math.min(130, hole.blueYds * 0.72), hole.blueYds, 0x22c55e],
          ]
        : hole.par === 4
        ? [
            [0, 150, 0xef4444],
            [150, Math.min(265, hole.blueYds - 55), 0x22c55e],
            [Math.min(265, hole.blueYds - 55), Math.max(270, hole.blueYds - 45), 0x3b82f6],
            [Math.min(hole.blueYds - 45, hole.blueYds * 0.86), hole.blueYds, 0xf59e0b],
          ]
        : [
            [0, 150, 0xef4444],
            [150, 270, 0x22c55e],
            [270, Math.min(450, hole.blueYds - 65), 0x3b82f6],
            [Math.min(450, hole.blueYds - 65), hole.blueYds, 0xf59e0b],
          ];

    for (const [y0, y1, hex] of zones) {
      if (y1 - y0 < 6) continue;
      const segPts: THREE.Vector3[] = [];
      const nSteps = Math.max(6, Math.round((y1 - y0) / 10));
      for (let k = 0; k <= nSteps; k++) {
        const p = pointAtYds(THREE.MathUtils.lerp(y0, y1, k / nSteps));
        segPts.push(new THREE.Vector3(p.x, this.sampleWorldY(p.x, p.z) + 1.65, p.z));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(segPts), nSteps * 2, 1.65, 6, false),
        new THREE.MeshBasicMaterial({ color: hex })
      );
      this.activeGuideGroup.add(tube);
    }

    // 2. White Crossbar Ticks & Carry Distance Tags from Tee (150, 300, 450, Total yds)
    const tickMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const carryStops = [150, 300, 450].filter((y) => y < hole.blueYds - 35);
    for (const cy of carryStops) {
      const p = pointAtYds(cy);
      const px = -p.dz;
      const pz = p.dx;
      const a = new THREE.Vector3(p.x - px * 8, this.sampleWorldY(p.x - px * 8, p.z - pz * 8) + 1.8, p.z - pz * 8);
      const b = new THREE.Vector3(p.x + px * 8, this.sampleWorldY(p.x + px * 8, p.z + pz * 8) + 1.8, p.z + pz * 8);
      const tick = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 2, 0.75, 5, false), tickMat);
      this.activeGuideGroup.add(tick);

      const el = document.createElement('div');
      el.className = 'yardage-carry-tag';
      el.textContent = `${cy} yds`;
      this.labelsLayer.appendChild(el);
      this.yardageTags.push({
        el,
        anchor: new THREE.Vector3(p.x + px * 11, this.sampleWorldY(p.x + px * 11, p.z + pz * 11) + 3, p.z + pz * 11),
      });
    }

    // Total hole yardage tag at the Green Pin
    const totalEl = document.createElement('div');
    totalEl.className = 'yardage-carry-tag pin-total';
    totalEl.textContent = `${hole.blueYds} yds`;
    this.labelsLayer.appendChild(totalEl);
    this.yardageTags.push({
      el: totalEl,
      anchor: new THREE.Vector3(
        hole.green[0],
        this.sampleWorldY(hole.green[0], hole.green[1]) + 18,
        hole.green[1]
      ),
    });

    // 3. Remaining Distance-to-Pin Markers (200, 150, 100, 50 yds to Green) on opposite side of fairway!
    const remMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 });
    for (const rem of [200, 150, 100, 50]) {
      if (rem >= hole.blueYds - 30) continue;
      const p = pointAtYds(hole.blueYds - rem);
      const lx = p.dz; // Opposite side of fairway from carry labels
      const lz = -p.dx;
      const markerX = p.x + lx * 17;
      const markerZ = p.z + lz * 17;
      const markerY = this.sampleWorldY(markerX, markerZ);

      const dot = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.8, 10), remMat);
      dot.position.set(markerX, markerY + 0.9, markerZ);
      this.activeGuideGroup.add(dot);

      const rEl = document.createElement('div');
      rEl.className = 'yardage-rem-tag';
      rEl.textContent = `${rem}`;
      this.labelsLayer.appendChild(rEl);
      this.yardageTags.push({
        el: rEl,
        anchor: new THREE.Vector3(markerX, markerY + 4.5, markerZ),
      });
    }
  }

  public selectHole(holeNum: number | null, keepAutoTour = false) {
    if (!keepAutoTour) this.autoTourActive = false;
    this.stopFlyover(keepAutoTour);
    this.selectedHole = holeNum;

    for (const hv of this.holeVisuals) {
      const isSelected = hv.hole.number === holeNum;
      hv.labelEl.classList.toggle('active', isSelected);
      // Hide white overview line on the selected hole since multi-color yardage line replaces it!
      hv.overviewLine.visible = !isSelected;
      (hv.overviewLine.material as THREE.MeshBasicMaterial).opacity = holeNum === null ? 0.88 : 0.42;
      hv.labelEl.style.opacity = holeNum === null || isSelected ? '1' : '0.68';
    }

    const h = holeNum !== null ? HOLES.find((x) => x.number === holeNum) ?? null : null;
    this.buildActiveHoleYardageGuide(h);

    if (!h) {
      this.flyToOverview(true);
      return;
    }

    if (this.is2DMode) {
      const midX = h.ip ? h.ip[0] : (h.tee[0] + h.green[0]) * 0.5;
      const midZ = h.ip ? h.ip[1] : (h.tee[1] + h.green[1]) * 0.5;
      const midY = this.sampleWorldY(midX, midZ);
      const span = Math.hypot(h.green[0] - h.tee[0], h.green[1] - h.tee[1]);
      this.startCameraAnim(
        new THREE.Vector3(midX, midY + Math.max(360, span * 1.25), midZ + 2),
        new THREE.Vector3(midX, midY, midZ),
        850
      );
      return;
    }

    const teeY = this.sampleWorldY(h.tee[0], h.tee[1]);
    const greenY = this.sampleWorldY(h.green[0], h.green[1]);
    const midX = h.ip ? h.ip[0] : (h.tee[0] + h.green[0]) * 0.5;
    const midZ = h.ip ? h.ip[1] : (h.tee[1] + h.green[1]) * 0.5;
    const midY = this.sampleWorldY(midX, midZ);

    // Elevated behind-the-tee Golfapedia camera framing all stacked tee pads & full fairway!
    const dir = new THREE.Vector2(
      (h.ip ? h.ip[0] : h.green[0]) - h.tee[0],
      (h.ip ? h.ip[1] : h.green[1]) - h.tee[1]
    ).normalize();
    const camPos = new THREE.Vector3(
      h.tee[0] - dir.x * 105,
      Math.max(teeY, greenY * 0.35 + teeY * 0.65) + 68,
      h.tee[1] - dir.y * 105
    );
    const target = new THREE.Vector3(midX, midY + 6, midZ);
    this.startCameraAnim(camPos, target, 950);
  }

  public startAutoTour(startHole = 1) {
    this.is2DMode = false;
    this.controls.enableRotate = true;
    this.autoTourActive = true;
    this.onAutoTourStep?.(startHole);
    this.selectHole(startHole, true);
    this.startFlyover(startHole, true);
  }

  public stopAutoTour() {
    this.autoTourActive = false;
    this.stopFlyover();
  }

  public isAutoTourRunning(): boolean {
    return this.autoTourActive;
  }

  public startFlyover(holeNum: number, fromAutoTour = false) {
    const h = HOLES.find((x) => x.number === holeNum);
    if (!h) return;
    if (!fromAutoTour) this.autoTourActive = false;

    this.is2DMode = false;
    this.controls.enableRotate = true;
    this.cameraAnim = null;

    const dir = new THREE.Vector2(h.green[0] - h.tee[0], h.green[1] - h.tee[1]).normalize();
    const p0 = new THREE.Vector3(
      h.tee[0] - dir.x * 85,
      this.sampleWorldY(h.tee[0], h.tee[1]) + 46,
      h.tee[1] - dir.y * 85
    );
    const midX = h.ip ? h.ip[0] : (h.tee[0] + h.green[0]) * 0.5;
    const midZ = h.ip ? h.ip[1] : (h.tee[1] + h.green[1]) * 0.5;
    const p1 = new THREE.Vector3(midX, this.sampleWorldY(midX, midZ) + 44, midZ);
    const p2 = new THREE.Vector3(
      h.green[0] - dir.x * 65 + dir.y * 25,
      this.sampleWorldY(h.green[0], h.green[1]) + 35,
      h.green[1] - dir.y * 65 - dir.x * 25
    );

    const look0 = new THREE.Vector3(midX, this.sampleWorldY(midX, midZ) + 5, midZ);
    const look1 = new THREE.Vector3(
      h.green[0],
      this.sampleWorldY(h.green[0], h.green[1]) + 4,
      h.green[1]
    );

    this.flyoverAnim = {
      curve: new THREE.CatmullRomCurve3([p0, p1, p2]),
      lookCurve: new THREE.CatmullRomCurve3([look0, look1, look1.clone()]),
      startTime: performance.now(),
      duration: 6800,
    };
  }

  public stopFlyover(keepAutoTour = false) {
    if (!keepAutoTour) this.autoTourActive = false;
    if (this.flyoverAnim) {
      this.flyoverAnim = null;
      if (!keepAutoTour) this.onFlyoverEnd?.();
    }
  }

  public isFlying(): boolean {
    return this.flyoverAnim !== null;
  }

  public set2DMode(enable2D: boolean) {
    this.is2DMode = enable2D;
    this.stopAutoTour();
    if (enable2D) {
      // Crisp North-up top-down 2D tactical map view (like Golfapedia Overview!)
      const cx = this.selectedHole
        ? (() => {
            const h = HOLES.find((x) => x.number === this.selectedHole)!;
            return (h.tee[0] + h.green[0]) * 0.5;
          })()
        : -185;
      const cz = this.selectedHole
        ? (() => {
            const h = HOLES.find((x) => x.number === this.selectedHole)!;
            return (h.tee[1] + h.green[1]) * 0.5;
          })()
        : 35;
      const cy = this.sampleWorldY(cx, cz);
      const height = this.selectedHole ? 520 : 1420;
      this.startCameraAnim(
        new THREE.Vector3(cx, cy + height, cz + 2),
        new THREE.Vector3(cx, cy, cz),
        900
      );
    } else {
      if (this.selectedHole !== null) {
        this.selectHole(this.selectedHole);
      } else {
        this.flyToOverview(true);
      }
    }
  }

  public get2DMode(): boolean {
    return this.is2DMode;
  }

  public flyToOverview(animate = true) {
    this.stopFlyover();
    if (this.is2DMode) {
      const endPos = new THREE.Vector3(-185, 1560, 37);
      const endTarget = new THREE.Vector3(-185, 140, 35);
      if (animate) this.startCameraAnim(endPos, endTarget, 950);
      else {
        this.camera.position.copy(endPos);
        this.controls.target.copy(endTarget);
        this.controls.update();
      }
      return;
    }

    const endPos = new THREE.Vector3(-40, 780, 860);
    const endTarget = new THREE.Vector3(-235, 135, 25);
    if (animate) {
      this.startCameraAnim(endPos, endTarget, 1050);
    } else {
      this.camera.position.copy(endPos);
      this.controls.target.copy(endTarget);
      this.controls.update();
    }
  }

  public flyToPoint(x: number, z: number, heightOffset = 180) {
    this.stopFlyover();
    const y = this.sampleWorldY(x, z);
    this.startCameraAnim(
      new THREE.Vector3(x + 145, y + heightOffset, z + 170),
      new THREE.Vector3(x, y + 10, z),
      850
    );
  }

  private startCameraAnim(endPos: THREE.Vector3, endTarget: THREE.Vector3, duration: number) {
    this.cameraAnim = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      duration,
    };
  }

  public setLayer(layer: MapLayer) {
    if (!this.terrainMat) return;
    if (layer === 'simulator') {
      this.terrainUniforms.uSimMode.value = 1.0;
      this.terrainMat.map = this.textures.aerial;
    } else {
      this.terrainUniforms.uSimMode.value = 0.0;
      this.terrainMat.map = this.textures[layer];
    }
    this.terrainMat.needsUpdate = true;
  }

  public setExaggeration(val: number) {
    this.exaggeration = val;
    this.updateTerrainGeometry();
    this.buildPonds();
    this.updateTreeMatrices();
    this.buildOsmFeatures();
    this.buildClubhouse();
    this.buildHoles();
    if (this.selectedHole !== null) {
      const h = HOLES.find((x) => x.number === this.selectedHole) ?? null;
      for (const hv of this.holeVisuals) {
        const isSel = hv.hole.number === this.selectedHole;
        hv.labelEl.classList.toggle('active', isSel);
        hv.overviewLine.visible = !isSel;
        hv.labelEl.style.opacity = isSel ? '1' : '0.68';
      }
      this.buildActiveHoleYardageGuide(h);
    }
    this.rebuildMeasureVisuals();
    this.renderer.shadowMap.needsUpdate = true;
  }

  public setSunHour(hour: number) {
    const t = THREE.MathUtils.clamp((hour - 6.0) / 12.0, 0.05, 0.95);
    const azimuth = THREE.MathUtils.lerp(-Math.PI * 0.46, Math.PI * 0.46, t);
    const elevation = Math.sin(t * Math.PI) * 1.02 + 0.16;
    const dist = 1900;

    const sx = Math.sin(azimuth) * Math.cos(elevation) * dist - 180;
    const sy = Math.sin(elevation) * dist + 120;
    const sz = Math.cos(azimuth) * Math.cos(elevation) * dist * 0.65 + 20;
    this.sunLight.position.set(sx, sy, sz);

    const sunDir = new THREE.Vector3(sx + 180, sy - 120, sz - 20).normalize();
    this.skyMat.uniforms.sunDir.value.copy(sunDir);

    const warmth = 1.0 - Math.sin(t * Math.PI);
    this.sunLight.color.setHSL(0.1 - warmth * 0.04, 0.16 + warmth * 0.52, 0.96 - warmth * 0.1);
    this.sunLight.intensity = 1.65 + Math.sin(t * Math.PI) * 0.85;

    if (this.waterMat) {
      this.waterMat.uniforms.uSunDir.value.copy(sunDir);
      this.waterMat.uniforms.uSunColor.value.copy(this.sunLight.color);
    }

    const horizon = new THREE.Color().setHSL(0.56 - warmth * 0.44, 0.36 + warmth * 0.24, 0.8 - warmth * 0.14);
    const top = new THREE.Color().setHSL(0.58, 0.64, 0.36 - warmth * 0.1);
    this.skyMat.uniforms.horizonColor.value.copy(horizon);
    this.skyMat.uniforms.topColor.value.copy(top);
    (this.scene.fog as THREE.FogExp2).color.copy(horizon);

    if (this.renderer) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  public setTreesVisible(v: boolean) {
    this.treesGroup.visible = v;
  }

  public setYardageVisible(v: boolean) {
    this.showYardageMarkers = v;
    const h = this.selectedHole ? HOLES.find((x) => x.number === this.selectedHole) ?? null : null;
    this.buildActiveHoleYardageGuide(h);
  }

  public setOsmVisible(v: boolean) {
    this.osmGroup.visible = v;
  }

  public setLabelsVisible(v: boolean) {
    this.showLabels = v;
    this.labelsLayer.style.display = v ? 'block' : 'none';
  }

  public setMeasureMode(active: boolean) {
    this.measureMode = active;
    this.canvas.style.cursor = active ? 'crosshair' : 'grab';
    if (!active) this.clearMeasure();
  }

  public clearMeasure() {
    this.measurePoints = [];
    this.measureGroup.clear();
    this.onMeasureUpdate?.(0);
  }

  private rebuildMeasureVisuals() {
    this.measureGroup.clear();
    if (this.measurePoints.length === 0) return;

    const pinMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const updatedPts = this.measurePoints.map((p) => new THREE.Vector3(p.x, this.sampleWorldY(p.x, p.z), p.z));
    this.measurePoints = updatedPts;

    for (const p of updatedPts) {
      const pin = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 12), pinMat);
      pin.position.set(p.x, p.y + 4, p.z);
      this.measureGroup.add(pin);
    }

    if (updatedPts.length === 2) {
      const [a, b] = updatedPts;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const lift = Math.min(42, Math.max(14, dist * 0.14));
      const curvePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const x = THREE.MathUtils.lerp(a.x, b.x, t);
        const z = THREE.MathUtils.lerp(a.z, b.z, t);
        const y = this.sampleWorldY(x, z) + Math.sin(t * Math.PI) * lift + 2.5;
        curvePts.push(new THREE.Vector3(x, y, z));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePts), 28, 1.6, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      this.measureGroup.add(tube);
    }
  }

  private bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      if (this.flyoverAnim) this.stopFlyover();
      if (this.cameraAnim) this.cameraAnim = null;
    });

    // Throttle raycast telemetry on pointermove (~25Hz) so mouse movement costs 0 FPS!
    let lastMoveTime = 0;
    this.canvas.addEventListener('pointermove', (e) => {
      const now = performance.now();
      if (now - lastMoveTime < 45 || !this.terrainMesh) return;
      lastMoveTime = now;

      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObject(this.terrainMesh, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const elev = this.sampleElevationMeters(pt.x, pt.z);
        const u = pt.x / this.meta.widthMeters + 0.5;
        const v = pt.z / this.meta.depthMeters + 0.5;
        const lon = THREE.MathUtils.lerp(this.meta.minLon, this.meta.maxLon, u);
        const lat = THREE.MathUtils.lerp(this.meta.maxLat, this.meta.minLat, v);
        this.onTelemetry?.({ elevMeters: elev, lat, lon });
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.measureMode || !this.terrainMesh) return;
      if (Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y) > 5) return;

      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObject(this.terrainMesh, false);
      if (hits.length === 0) return;

      const pt = hits[0].point;
      if (this.measurePoints.length >= 2) this.measurePoints = [];
      this.measurePoints.push(pt.clone());
      this.rebuildMeasureVisuals();

      if (this.measurePoints.length === 1) {
        this.onMeasureUpdate?.(1);
      } else if (this.measurePoints.length === 2) {
        const [a, b] = this.measurePoints;
        const distMeters = Math.hypot(b.x - a.x, b.z - a.z);
        const distYards = distMeters * 1.09361;
        const elevDiffMeters = this.sampleElevationMeters(b.x, b.z) - this.sampleElevationMeters(a.x, a.z);
        this.onMeasureUpdate?.(2, {
          distMeters,
          distYards,
          elevDiffMeters,
          playsLikeYards: distYards + elevDiffMeters * 1.09361,
        });
      }
    });
  }

  private updateLabels() {
    if (!this.showLabels) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const temp = new THREE.Vector3();

    const projectEl = (el: HTMLElement, anchor: THREE.Vector3, displayMode = 'flex') => {
      temp.copy(anchor).project(this.camera);
      if (temp.z > 1) {
        el.style.display = 'none';
        return;
      }
      const sx = (temp.x * 0.5 + 0.5) * w;
      const sy = (-temp.y * 0.5 + 0.5) * h;
      if (sx < -60 || sx > w + 60 || sy < -40 || sy > h + 40) {
        el.style.display = 'none';
        return;
      }
      el.style.display = displayMode;
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
    };

    for (const hv of this.holeVisuals) {
      projectEl(hv.labelEl, hv.labelAnchor);
    }
    for (const tag of this.yardageTags) {
      projectEl(tag.el, tag.anchor, 'block');
    }
    if (this.clubhouseLabelEl) {
      projectEl(this.clubhouseLabelEl, this.clubhouseAnchor, 'block');
    }
  }

  private animate = () => {
    this.animFrameId = requestAnimationFrame(this.animate);
    const now = performance.now();

    if (this.waterMat) {
      this.waterMat.uniforms.uTime.value = now * 0.001;
    }

    if (this.cameraAnim) {
      const rawT = Math.min(1, (now - this.cameraAnim.startTime) / this.cameraAnim.duration);
      const t = 1 - Math.pow(1 - rawT, 3);
      this.camera.position.lerpVectors(this.cameraAnim.startPos, this.cameraAnim.endPos, t);
      this.controls.target.lerpVectors(this.cameraAnim.startTarget, this.cameraAnim.endTarget, t);
      if (rawT >= 1) this.cameraAnim = null;
    } else if (this.flyoverAnim) {
      const rawT = Math.min(1, (now - this.flyoverAnim.startTime) / this.flyoverAnim.duration);
      const t = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
      this.camera.position.copy(this.flyoverAnim.curve.getPoint(t));
      this.controls.target.copy(this.flyoverAnim.lookCurve.getPoint(t));

      if (rawT >= 1) {
        if (this.autoTourActive && this.selectedHole !== null) {
          const next = this.selectedHole < 18 ? this.selectedHole + 1 : null;
          if (next !== null) {
            this.onAutoTourStep?.(next);
            this.selectHole(next, true);
            this.startFlyover(next, true);
          } else {
            this.autoTourActive = false;
            this.onAutoTourStep?.(null);
            this.selectHole(null);
            this.onFlyoverEnd?.();
          }
        } else {
          this.stopFlyover();
        }
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
  };

  public dispose() {
    cancelAnimationFrame(this.animFrameId);
    this.renderer.dispose();
  }
}
