import { CourseShade } from './CourseShade';
import { NearbyForest } from './NearbyForest';
import { constrainCamera } from './CameraGround';
import { TerrainTiles } from './TerrainTiles';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import * as THREE from 'three';
import { WindLayer } from './WindLayer';
import { Daylight } from './Daylight';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HoleInfo, LoadedCourse } from '../data/courseLoader';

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
  islands?: [number, number][][];
}

export interface MeasureResult {
  distMeters: number;
  distYards: number;
  elevDiffMeters: number;
  playsLikeYards: number;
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
  arc?: THREE.Vector3[];
  el: HTMLElement;
  anchor: THREE.Vector3;
}

interface HoleVisual {
  hole: HoleInfo;
  group: THREE.Group;
  overviewLine: THREE.Mesh;
  pinDot: THREE.Mesh;
  flag: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  labelEl: HTMLButtonElement;
  labelAnchor: THREE.Vector3;
}

export class GolfScene {
  private canvas: HTMLCanvasElement;
  private labelsLayer: HTMLElement;
  private course: LoadedCourse;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private meta!: TerrainMeta;
  private heightData!: Float32Array;
  private surfaceData!: Float32Array;
  private pondsData: PondInfo[] = [];
  private osmData!: OsmData;
  private exaggeration = 1.35;
  private is2DMode = false;

  private terrainMesh!: THREE.Mesh;
  private terrainSource!: THREE.Mesh<THREE.PlaneGeometry>;
  private tiles!: TerrainTiles;
  private lastView = new THREE.Matrix4();
  private movingUntil = 0;
  private detailScale = { value: 1 };
  private overlayRange = { value: 600 };
  private aerialMat?: THREE.MeshBasicMaterial;
  private terrainMat!: THREE.MeshStandardMaterial;
  private shade!: CourseShade;
  private forest!: NearbyForest;
  private forestWeight = {value: 0};
  private shadowDirection = new THREE.Vector3();
  private autoQuality = true;
  private pixelCap = 1;
  private frameTotal = 0;
  private frameSamples = 0;
  private lowPower = false;
  private terrainUniforms = {
    uSplatMap: { value: null as THREE.Texture | null },
    uSimMode: { value: 1.0 },
  };
  private skirtMesh!: THREE.Mesh;

  private textures: Record<'aerial' | 'topo' | 'elevation', THREE.Texture> = {} as Record<
    'aerial' | 'topo' | 'elevation',
    THREE.Texture
  >;

  private pondsGroup = new THREE.Group();
  private waterMat!: THREE.ShaderMaterial;

  private osmGroup = new THREE.Group();
  private holesGroup = new THREE.Group();
  private activeGuideGroup = new THREE.Group();
  private measureGroup = new THREE.Group();

  private holeVisuals: HoleVisual[] = [];
  private yardageTags: ProjectedTag[] = [];
  private showYardageMarkers = true;

  private rings = new THREE.Group();
  private ringTags: ProjectedTag[] = [];
  private ringsEnabled = true;
  private gpsCenter?: [number, number];
  private gpsHole?: number;
  private shotCenter?: [number, number];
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
  private onSelectHoleFrom3D?: (holeNum: number) => void;

  private animFrameId = 0;

  constructor(
    canvas: HTMLCanvasElement,
    labelsLayer: HTMLElement,
    course: LoadedCourse,
    callbacks: {
      onMeasureUpdate?: (ptsCount: number, res?: MeasureResult) => void;
      onSelectHoleFrom3D?: (holeNum: number) => void;
      onFlyoverEnd?: () => void;
      onAutoTourStep?: (holeNum: number | null) => void;
    }
  ) {
    this.canvas = canvas;
    this.labelsLayer = labelsLayer;
    this.course = course;
    this.onMeasureUpdate = callbacks.onMeasureUpdate;
    this.onSelectHoleFrom3D = callbacks.onSelectHoleFrom3D;
    this.onFlyoverEnd = callbacks.onFlyoverEnd;
    this.onAutoTourStep = callbacks.onAutoTourStep;

    // Let users override the CPU-based estimate on integrated GPUs.
    const quality = new URLSearchParams(location.search).get('quality');
    const lowPower = quality === 'low' ||
      (quality !== 'high' && navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4);
    const pixelCap = lowPower ? 1 : (window.innerWidth <= 768 ? 2 : 1.5);
    this.lowPower = lowPower;
    this.autoQuality = quality !== 'high' && quality !== 'low';
    this.pixelCap = Math.min(window.devicePixelRatio, pixelCap);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !lowPower,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.pixelCap);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    if (lowPower) this.daylight.key.shadow.mapSize.set(1024,1024);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xbcd6e6, 0.00018);

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 2, 12000);
    this.camera.position.set(340, 520, 790);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    this.controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    this.controls.mouseButtons.MIDDLE = this.controls.mouseButtons.RIGHT;
    this.controls.touches.ONE = THREE.TOUCH.PAN;
    this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    this.controls.screenSpacePanning = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.488;
    this.controls.minDistance = 28;
    this.controls.maxDistance = 5200;
    this.controls.target.set(-180, 140, 25);

    this.setupSkyAndLights();

    this.osmGroup.visible = false;
    this.scene.add(this.pondsGroup);
    this.scene.add(this.osmGroup, this.rings);
    this.scene.add(this.holesGroup);
    this.scene.add(this.activeGuideGroup);
    this.scene.add(this.measureGroup);

    this.bindEvents();
  }

  private daylight = new Daylight();

  public setDaylight(enabled: boolean) {
    this.daylight.setEnabled(enabled);
  }

  private setupSkyAndLights() {
    const skyGeo = new THREE.SphereGeometry(7500, 20, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.daylight.sky,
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
        uniform vec3 sunDir;
        uniform vec3 moonDir;
        uniform vec3 horizonColor;
        uniform bool showBodies;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(vWorldPos - cameraPosition);
          float h = viewDir.y;
          vec3 col;
          float sun = dot(viewDir, sunDir);
          float moon = dot(viewDir, moonDir);
          {
            float daylight = smoothstep(-0.12,0.34,sunDir.y);
            float twilight = smoothstep(-0.15,0.03,sunDir.y) * (1.0-smoothstep(0.04,0.48,sunDir.y));
            float glow = twilight * pow(max(sun,0.0),3.0);
            vec3 haze = mix(horizonColor,vec3(1.0,0.43,0.15),glow*0.65);
            vec3 ground = mix(vec3(0.004,0.009,0.022),vec3(0.025,0.079,0.048),daylight);
            ground += haze * (0.055 + glow*0.11);
            // A steep overview sees only the lower sky. Carry the horizon tint down
            // into that background without changing the course material or lighting.
            if (!showBodies) {
              ground = vec3(0.18,0.36,0.52) * (1.0 - 0.56*smoothstep(0.0,1.0,-h));
            }
            col = mix(haze,topColor,smoothstep(-0.06,0.8,h));
            col = mix(col,ground,1.0-exp(-max(-h,0.0)*7.0));
            // Distant ridges pick up the same atmospheric colour as the sky.
            float a = atan(viewDir.z,viewDir.x);
            float ridge = 0.012*sin(9.0*a)+0.006*sin(24.0*a)+0.003*sin(51.0*a);
            col = mix(col,ground,0.18*(1.0-smoothstep(ridge-0.015,ridge+0.002,h)));
            col = mix(col,ground,0.26*(1.0-smoothstep(-0.048-ridge,-0.036-ridge,h)));
          }
          if (showBodies && sunDir.y >= 0.0) {
            col += vec3(0.68,0.38,0.095) * pow(max(sun,0.0), 65.0);
            col += vec3(0.4,0.28,0.08) * pow(max(sun,0.0), 490.0);
            col = mix(col, vec3(1.0,0.99,0.87), smoothstep(0.99915,0.99925,sun));
          }
          if (showBodies && moonDir.y >= 0.0 && moon > 0.9991) {
            vec3 tangent = (viewDir - moonDir * moon) / 0.039;
            vec3 normal = tangent - moonDir * sqrt(max(0.0,1.0-dot(tangent,tangent)));
            float lit = smoothstep(-0.045,0.055,dot(normal,sunDir));
            vec3 lunar = mix(col * 0.78 + vec3(0.045,0.052,0.08), vec3(0.94,0.96,1.0), lit);
            col = mix(col, lunar, smoothstep(0.99918,0.99928,moon));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    this.scene.add(this.daylight.ambient, this.daylight.key, this.daylight.key.target);
  }

  public async init(onStatus?: (msg: string) => void): Promise<TerrainMeta> {
    const base = this.course.assetBase;
    const hasOsm = this.course.config.features?.hasOsm ?? false;
    onStatus?.('고도 및 코스 데이터를 불러오는 중...');
    const [metaRes, hmRes, surfaceRes, osmRes, pondsRes] = await Promise.all([
      fetch(`${base}/data/terrain_meta.json`),
      fetch(`${base}/data/heightmap.bin`),
      fetch(`${base}/data/surface.bin`),
      hasOsm ? fetch(`${base}/data/osm_features.json`) : null,
      fetch(`${base}/data/ponds.json`),
    ]);

    this.meta = await metaRes.json();
    this.heightData = new Float32Array(await hmRes.arrayBuffer());
    this.surfaceData = new Float32Array(await surfaceRes.arrayBuffer());
    if (this.surfaceData.length !== this.meta.gridWidth * this.meta.gridHeight) {
      throw new Error('Invalid course surface grid');
    }
    this.osmData = osmRes && osmRes.ok ? await osmRes.json() : { paths: [], streams: [] };
    this.pondsData = pondsRes && pondsRes.ok ? await pondsRes.json() : [];

    onStatus?.('코스 텍스처 로드 중...');
    const loader = new THREE.TextureLoader();
    const [splat, aerial, topo, elevation] = await Promise.all([
      loader.loadAsync(`${base}/textures/splat_mask.png`),
      loader.loadAsync(`${base}/textures/aerial.jpg`),
      loader.loadAsync(`${base}/textures/topo.jpg`),
      loader.loadAsync(`${base}/textures/elevation.jpg`),
    ]);

    const maxAniso = Math.min(this.lowPower ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy());
    splat.anisotropy = maxAniso;
    splat.wrapS = THREE.ClampToEdgeWrapping;
    splat.wrapT = THREE.ClampToEdgeWrapping;
    this.terrainUniforms.uSplatMap.value = splat;

    for (const tex of [aerial, topo, elevation]) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
    }
    this.textures = { aerial, topo, elevation };

    onStatus?.(`3D 코스 지형 및 ${this.course.holes.length}홀 야디지 가이드 구성 중...`);
    this.buildTerrain();
    const capacity = this.lowPower ? 2000 : new URLSearchParams(location.search).get('quality') === 'high' ? 10000 : 5000;
    this.forest = new NearbyForest(this.meta, this.shade.canopy, this.course.holes, splat.image,
      this.pondsData, (x,z) => this.sampleWorldY(x,z), capacity, this.course.config.isolatedCrowns);
    this.scene.add(this.forest.group);
    this.createPad();
    this.buildPonds();
    this.buildOsmFeatures();
    this.buildHoles();

    this.flyToOverview(false);
    this.wind = new WindLayer(this.scene, this.meta);
    this.daylight.bind(this.meta.centerLat, this.meta.centerLon);
    window.addEventListener('keydown', this.handleArrow);
    window.addEventListener('keyup', this.handleArrow);
    window.addEventListener('blur', this.clearKeys);
    this.animate();
    return this.meta;
  }

  public sampleElevationMeters(x: number, z: number): number {
    return this.sampleGrid(x, z, this.heightData);
  }

  private sampleGrid(x: number, z: number, grid: Float32Array, matchMesh = false): number {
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
    const h00 = grid[j0 * gw + i0];
    const h10 = grid[j0 * gw + i0 + 1];
    const h01 = grid[(j0 + 1) * gw + i0];
    const h11 = grid[(j0 + 1) * gw + i0 + 1];
    // Near the camera TerrainTiles splits each cell along the h10–h01 diagonal.
    if (matchMesh) return di+dj <= 1
      ? h00*(1-di-dj)+h10*di+h01*dj
      : h11*(di+dj-1)+h10*(1-dj)+h01*(1-di);
    return h00 * (1 - di) * (1 - dj) + h10 * di * (1 - dj) + h01 * (1 - di) * dj + h11 * di * dj;
  }

  public elevToWorldY(elevMeters: number): number {
    return (elevMeters - this.meta.minElev) * this.exaggeration;
  }

  public sampleWorldY(x: number, z: number): number {
    return this.elevToWorldY(this.sampleGrid(x, z, this.surfaceData));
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
    this.shade = new CourseShade(this.meta, this.surfaceData, this.textures.aerial.image);
    this.terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uShade = { value: this.shade.texture };
      shader.uniforms.uForestFocus = { value: this.controls.target };
      shader.uniforms.uForestWeight = this.forestWeight;
      shader.uniforms.uSplatMap = this.terrainUniforms.uSplatMap;
      shader.uniforms.uSimMode = this.terrainUniforms.uSimMode;
      shader.uniforms.uDetailScale = this.detailScale;
      shader.uniforms.uOverlayRange = this.overlayRange;
      shader.uniforms.uReliefDir = {value: this.daylight.relief};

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
           uniform sampler2D uShade;
           uniform vec3 uForestFocus;
           uniform float uForestWeight;
           uniform float uSimMode;
           uniform float uDetailScale;
           uniform float uOverlayRange;
           uniform vec3 uReliefDir;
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
             float metres = distance(cameraPosition, vSimWorldPos);
             float detailDistance = metres / uDetailScale;
             float overlay = 1.0 - smoothstep(uOverlayRange * 0.68, uOverlayRange, metres);
             vec2 wp = vSimWorldPos.xz;
             float footprint = length(fwidth(wp));
             vec3 slope = normalize(cross(dFdx(vSimWorldPos), dFdy(vSimWorldPos)));
             vec2 uvDx = dFdx(vSimUv), uvDy = dFdy(vSimUv);
             if (overlay > 0.0) {
             float photoLum = dot(photoCol, vec3(0.299, 0.587, 0.114));
             // Preserve real z=18 micro-detail (stacked tee ovals, bunker edges, subtle turf variance)
             float photoDetail = clamp(photoLum * 1.65 + 0.52, 0.68, 1.28);

             vec4 splat = textureGrad(uSplatMap, vSimUv, uvDx, uvDy);
             float nFine = 0.5, nBlade = 0.5;
             if (detailDistance < 300.0) {
               nFine = mix(simNoise(wp * 1.4), 0.5, smoothstep(150.0,300.0,detailDistance));
               if (detailDistance < 115.0)
                 nBlade = mix(simNoise(wp * 4.8), 0.5, smoothstep(65.0,115.0,detailDistance));
             }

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
             float stripe = mix(0.5, mix(s1, s2, 0.45), 1.0 - smoothstep(1.0, 4.0, footprint));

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
             gStripe = mix(0.5, gStripe, 1.0 - smoothstep(0.35, 1.5, footprint));
             vec3 colGreen = mix(vec3(0.34, 0.71, 0.23), vec3(0.39, 0.77, 0.27), gStripe);
             courseCol = mix(courseCol, vec3(0.12, 0.35, 0.14), wCollar);
             courseCol = mix(courseCol, colGreen, wGreen);
             simRoughnessOverride = mix(simRoughnessOverride, 0.63, wGreen);

             // Carved Silica Sand Bunkers + Rim Lip AO
             float bkRaw = splat.b;
             float bkRimAO = smoothstep(0.06, 0.35, bkRaw) * (1.0 - smoothstep(0.35, 0.72, bkRaw));
             courseCol *= (1.0 - bkRimAO * 0.38);
             vec3 colSand = mix(vec3(0.79, 0.73, 0.58), vec3(0.91, 0.87, 0.74), nFine);
             float wBk = smoothstep(0.40, 0.68, bkRaw);
             courseCol = mix(courseCol, colSand, wBk);

             float relief = dot(slope, normalize(uReliefDir));
             float shade = clamp(1.0 + 0.92 * (relief - 0.513), 0.55, 1.34);
             shade = mix(shade, clamp(shade, 0.86, 1.12), wGreen);
             vec3 shadowTint = mix(vec3(0.79, 0.9, 1.0), vec3(1.0), smoothstep(0.55, 1.0, shade));
             diffuseColor.rgb = mix(photoCol, courseCol * shade * shadowTint, inCourse * overlay);
             simRoughnessOverride = mix(0.86, simRoughnessOverride, overlay);
             }
             vec2 shadeLayers = texture2D(uShade, vSimUv).rg;
             float localTrees = uForestWeight * (1.0 - smoothstep(90.0,350.0,distance(wp,uForestFocus.xz)));
             diffuseColor.rgb *= 1.0 - 0.54 * mix(shadeLayers.r,shadeLayers.g,localTrees);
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

    // Raycast against the complete surface independently of the display LOD.
    this.terrainSource = new THREE.Mesh(geo, this.terrainMat);
    this.tiles = new TerrainTiles(geo);
    this.terrainMesh = new THREE.Mesh(this.tiles.geometry, this.terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);

    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x132218,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    this.skirtMesh = new THREE.Mesh(new THREE.BufferGeometry(), skirtMat);
    this.scene.add(this.skirtMesh);

    this.updateTerrainGeometry();
  }

  private updateTerrainGeometry() {
    const geo = this.terrainSource.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const gw = this.meta.gridWidth;
    const gh = this.meta.gridHeight;

    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const idx = j * gw + i;
        pos.setY(idx, this.elevToWorldY(this.surfaceData[idx]));
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    this.tiles.updateBounds();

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
      for (const island of pond.islands ?? []) {
        const ring = new THREE.Path(island.map(([x,z]) => new THREE.Vector2(x,-z)));
        ring.closePath();
        shape.holes.push(ring);
      }

      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this.waterMat);
      mesh.position.y = this.elevToWorldY(pond.waterLevel);
      this.pondsGroup.add(mesh);
    }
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

  // Screen-space widths keep the route legible at both tee and overview zoom levels.
  private routeLine(points: THREE.Vector3[], color: number, linewidth: number) {
    const geometry = new LineGeometry().setPositions(points.flatMap(p => [p.x,p.y,p.z]));
    return new Line2(geometry, new LineMaterial({color, linewidth}));
  }

  private readonly teeMarker = new THREE.SphereGeometry(.95, 12, 8);
  private readonly teeMaterial = new THREE.MeshStandardMaterial({ color: 0x287aff, emissive: 0x113577 });

  private buildHoles() {
    this.holesGroup.clear();
    for (const hv of this.holeVisuals) {
      hv.labelEl.remove();
      hv.flag.geometry.dispose();
      hv.flag.material.dispose();
    }
    this.holeVisuals = [];

    const pinDotMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const pinCenterMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    const firstCourse = this.course.holes[0]?.course;
    for (const hole of this.course.holes) {
      const group = new THREE.Group();
      const greenY = this.sampleWorldY(hole.green[0], hole.green[1]);

      // Clean white ground-hugging routing line following exact multi-point curved fairway!
      const waypoints: [number, number][] = hole.waypoints;
      const curvePts = this.sampleGroundRibbonPoints(waypoints, 1.4);
      const overviewLine = this.routeLine(curvePts, 0xffffff, 1.25);
      group.add(overviewLine);

      const [tx, tz] = hole.tee;
      const [ax, az] = waypoints[1];
      const span = Math.hypot(ax-tx, az-tz);
      for (const offset of [-3, 3]) {
        const x = tx - (az-tz)*offset/span;
        const z = tz + (ax-tx)*offset/span;
        const marker = new THREE.Mesh(this.teeMarker, this.teeMaterial);
        marker.position.set(x, this.sampleWorldY(x,z)+.65, z);
        group.add(marker);
      }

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

      const color = hole.course === firstCourse ? 0xef4444 : 0xf59e0b;
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(8.5, 5.2, 24, 4),
        new THREE.MeshLambertMaterial({
          color, emissive: color, emissiveIntensity: .38, side: THREE.DoubleSide
        })
      );
      for (const attribute of [flag.geometry.attributes.position, flag.geometry.attributes.normal]) {
        if (attribute instanceof THREE.BufferAttribute) attribute.setUsage(THREE.DynamicDrawUsage);
      }
      flag.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
      flag.position.set(0, 13.2, 0);
      pole.castShadow = flag.castShadow = true;
      flagGroup.add(pole, flag);
      flagGroup.position.set(hole.green[0], greenY, hole.green[1]);
      group.add(flagGroup);

      this.holesGroup.add(group);

      // Golfapedia-style Circular Green Hole Number Badge
      const labelEl = document.createElement('button');
      labelEl.className = 'hole-circle-badge';
      // Hole badges are only displayed in overview mode.
      if (hole.number === 1) labelEl.classList.add('hole-hint');
      labelEl.dataset.hole = String(hole.number);
      // A badge sits above the canvas and would otherwise swallow wheel zoom.
      labelEl.addEventListener('wheel', event => {
        event.preventDefault();
        this.canvas.dispatchEvent(new WheelEvent('wheel', event));
      }, { passive: false });
      labelEl.textContent = String(hole.number);
      labelEl.title = (this.course.config.holeTitleFormat === 'course_number' ? hole.course + ' · ' : '') + `${hole.number}번 홀 (Par ${hole.par} · ${hole.blueYds} yds)`;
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
        flag,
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
    for (const child of this.activeGuideGroup.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        child.material.dispose();
      }
    }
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

    // Distances along the route from the blue tee, scaled to the listed hole length.
    const par4Finish = Math.max(270, hole.blueYds - 45);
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
            [Math.min(265, hole.blueYds - 55), par4Finish, 0x3b82f6],
            [par4Finish, hole.blueYds, 0xf59e0b],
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
      this.activeGuideGroup.add(this.routeLine(segPts, hex, 2.5));
    }

    // 2. White Crossbar Ticks & Carry Distance Tags from Tee (150, 300, 450, Total yds)

    const carryStops = [150, 300, 450].filter((y) => y < hole.blueYds - 35);
    for (const cy of carryStops) {
      const p = pointAtYds(cy);
      const px = -p.dz;
      const pz = p.dx;
      const a = new THREE.Vector3(p.x - px * 8, this.sampleWorldY(p.x - px * 8, p.z - pz * 8) + 1.8, p.z - pz * 8);
      const b = new THREE.Vector3(p.x + px * 8, this.sampleWorldY(p.x + px * 8, p.z + pz * 8) + 1.8, p.z + pz * 8);
      const tick = this.routeLine([a,b], 0xffffff, 1.5);
      this.activeGuideGroup.add(tick);

      const el = document.createElement('div');
      el.className = 'yardage-carry-tag';
      el.textContent = `티에서 ${cy} yd`;
      this.labelsLayer.appendChild(el);
      this.yardageTags.push({
        el,
        anchor: new THREE.Vector3(p.x + px * 11, this.sampleWorldY(p.x + px * 11, p.z + pz * 11) + 3, p.z + pz * 11),
      });
    }

    // Total hole yardage tag at the Green Pin
    const totalEl = document.createElement('div');
    totalEl.className = 'yardage-carry-tag pin-total';
    totalEl.textContent = `총 ${hole.blueYds} yd`;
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
      rEl.className = 'distance-callout remaining';
      rEl.textContent = `잔여 ${rem} yd`;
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

    this.shotCenter = undefined;
    const h = this.refreshHole();
    this.tiles.setRoute(h?.waypoints);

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
        new THREE.Vector3(midX, midY + Math.max(360, span * 1.55 / Math.min(1, this.camera.aspect)), midZ + 2),
        new THREE.Vector3(midX, midY, midZ),
        850
      );
      return;
    }

    // Match the reference framing with both endpoints on the vertical centerline.
    const tee = new THREE.Vector3(h.tee[0], this.sampleWorldY(...h.tee), h.tee[1]);
    const green = new THREE.Vector3(h.green[0], this.sampleWorldY(...h.green), h.green[1]);
    const forward = green.clone().sub(tee).setY(0);
    const length = forward.length();
    forward.normalize();
    const pitch = THREE.MathUtils.degToRad(58);
    const halfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const slopeAt = (screenY: number) =>
      Math.tan(pitch + Math.atan((2 * screenY - 1) * halfFov));
    // Leave the tee above the wind panel on narrow screens.
    const bottomMargin = window.innerWidth <= 768 ? 175 : 85;
    const near = slopeAt(THREE.MathUtils.clamp(1 - bottomMargin / window.innerHeight, .64, .855));
    const far = slopeAt(Math.max(.20, Math.min(.31, 138 / window.innerHeight)));

    // Intersect the two framing rays using the rendered terrain heights.
    const setback = (length * far + green.y - tee.y) / (near - far);
    const height = setback * near;
    const camPos = tee.clone().addScaledVector(forward, -setback);
    camPos.y += height;
    const grade = (green.y - tee.y) / length;
    const aimDistance = (height + setback * grade) / (Math.tan(pitch) + grade);
    const target = camPos.clone().addScaledVector(forward, aimDistance);
    target.y -= aimDistance * Math.tan(pitch);
    this.startCameraAnim(camPos, target, 950);
  }

  public startAutoTour(startHole = 1) {
    this.is2DMode = false;
    this.controls.enableRotate = true;
    this.pad.classList.remove('flat');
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
    const h = this.course.holes.find((x) => x.number === holeNum);
    if (!h) return;
    if (!fromAutoTour) this.autoTourActive = false;

    this.is2DMode = false;
    this.controls.enableRotate = true;
    this.pad.classList.remove('flat');
    this.cameraAnim = null;

    // Sample by distance along the corrected fairway, including doglegs.
    const route = new THREE.CatmullRomCurve3(h.waypoints.map(([x,z]) => new THREE.Vector3(x,0,z)));
    const length = route.getLength();
    const positions: THREE.Vector3[] = [], targets: THREE.Vector3[] = [];
    for (let i=0; i<=32; i++) {
      const t = i/32;
      const distance = (length-40)*t;
      const pos = route.getPointAt(distance/length);
      if (!i) pos.addScaledVector(route.getTangentAt(0), -6);
      pos.y = this.sampleWorldY(pos.x,pos.z) + 12 + 19*t + 16*Math.sin(Math.PI*t);
      const target = route.getPointAt(Math.min(1,(distance + 42 + 25*Math.sin(Math.PI*t))/length));
      target.y = this.sampleWorldY(target.x,target.z) + 3;
      positions.push(pos);
      targets.push(target);
    }
    this.flyoverAnim = {
      curve: new THREE.CatmullRomCurve3(positions),
      lookCurve: new THREE.CatmullRomCurve3(targets),
      startTime: performance.now(),
      duration: 13600,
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
    this.controls.enableRotate = !enable2D;
    this.pad.classList.toggle('flat', enable2D);
  }

  public get2DMode(): boolean {
    return this.is2DMode;
  }

  public flyToOverview(animate = true) {
    this.stopFlyover();
    const ov = this.course.config.overview;
    if (ov?.mode === 'framed') {
      const [tx, , tz] = window.innerWidth > 768 ? (ov.targetDesktop ?? [-220, 0, 85]) : (ov.targetMobile ?? [0, 0, 85]);
      const target = new THREE.Vector3(tx, this.sampleWorldY(0, 0), tz);
      const span = window.innerWidth > 768 ? (ov.spanDesktop ?? 2690) : (ov.spanMobile ?? 2080);
      const distance = Math.min(ov.maxDistance ?? 5100, Math.max(ov.minDistance ?? 2250, span / this.camera.aspect));
      this.forest.setOverviewDistance(distance);
      const pos = new THREE.Vector3(0, 1, this.is2DMode ? 0.001 : (ov.pitchZ ?? 0.48)).normalize().multiplyScalar(distance).add(target);
      if (animate) this.startCameraAnim(pos, target, 950);
      else {
        this.camera.position.copy(pos);
        this.controls.target.copy(target);
        this.controls.update();
      }
      return;
    }
    if (ov?.mode === 'satsuma') {
      if (this.is2DMode) {
        const [fx, fy, fz] = ov.flatTarget ?? [-185, 140, 35];
        const endPos = new THREE.Vector3(fx, fy + (ov.flatHeight ?? 1580) / Math.min(1, this.camera.aspect), fz + 2);
        const endTarget = new THREE.Vector3(fx, fy, fz);
        this.forest.setOverviewDistance(endPos.distanceTo(endTarget));
        if (animate) this.startCameraAnim(endPos, endTarget, 950);
        else {
          this.camera.position.copy(endPos);
          this.controls.target.copy(endTarget);
          this.controls.update();
        }
        return;
      }
      const endPos = new THREE.Vector3(...(ov.posLandscape ?? [-40, 605, 975]));
      const endTarget = new THREE.Vector3(...(ov.target ?? [-235, 135, 25]));
      if (this.camera.aspect < 1) endPos.set(...(ov.posPortrait ?? [-235, 1100, 460]));
      const fit = Math.max(1, 1.5 / this.camera.aspect);
      endPos.sub(endTarget).multiplyScalar(fit).add(endTarget);
      this.forest.setOverviewDistance(endPos.distanceTo(endTarget));
      if (animate) this.startCameraAnim(endPos, endTarget, 1050);
      else {
        this.camera.position.copy(endPos);
        this.controls.target.copy(endTarget);
        this.controls.update();
      }
      return;
    }

    // Automatic overview framing for any newly added golf course (no manual camera tuning needed!)
    const maxSpan = Math.max(this.meta.widthMeters, this.meta.depthMeters);
    const target = new THREE.Vector3(0, this.sampleWorldY(0, 0), 0);
    const distance = Math.min(5200, Math.max(1200, (maxSpan * 1.15) / Math.min(1.2, this.camera.aspect)));
    this.forest.setOverviewDistance(distance);
    const pos = new THREE.Vector3(0, 1, this.is2DMode ? 0.001 : 0.55).normalize().multiplyScalar(distance).add(target);
    if (animate) this.startCameraAnim(pos, target, 950);
    else {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    }
  }

  private startCameraAnim(endPos: THREE.Vector3, endTarget: THREE.Vector3, duration: number) {
    if (this.selectedHole !== null) this.forest.setFramingDistance(endPos.distanceTo(endTarget));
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
    this.terrainUniforms.uSimMode.value = layer === 'simulator' ? 1 : 0;
    this.pondsGroup.visible = layer === 'simulator';
    if (this.course.config.features?.rawAerialMaterial && layer === 'aerial') {
      // Preserve the calibrated sRGB photo across lighting and weather changes.
      this.aerialMat ??= new THREE.MeshBasicMaterial({
        map: this.textures.aerial, toneMapped: false, fog: false,
      });
      this.terrainMesh.material = this.aerialMat;
      return;
    }
    this.terrainMesh.material = this.terrainMat;
    if (layer === 'simulator') {
      this.terrainMat.map = this.textures.aerial;
    } else {
      this.terrainMat.map = this.textures[layer];
    }
    this.terrainMat.needsUpdate = true;
  }

  public setExaggeration(val: number) {
    this.exaggeration = val;
    this.forest.invalidate();
    this.updateTerrainGeometry();
    this.buildPonds();
    this.buildOsmFeatures();
    this.buildHoles();
    this.refreshHole();
    this.rebuildMeasureVisuals();
  }

  private refreshHole() {
    const hole = this.course.holes.find(h => h.number === this.selectedHole) ?? null;
    for (const hv of this.holeVisuals) {
      const active = hv.hole === hole;
      hv.group.visible = !hole || active;
      hv.labelEl.classList.toggle('active', active);
      hv.overviewLine.visible = !active || !this.showYardageMarkers;
    }
    this.buildActiveHoleYardageGuide(hole);
    this.rebuildRings();
    return hole;
  }

  public setRings(enabled:boolean) {
    this.ringsEnabled = enabled;
    this.rebuildRings();
  }

  public setGpsCenter(center?: [number,number], hole?:number) {
    this.gpsHole = hole;
    this.gpsCenter = center;
    if (!this.shotCenter) this.rebuildRings();
  }

  private clearRings() {
    for (const tag of this.ringTags) tag.el.remove();
    this.ringTags = [];
    for (const line of this.rings.children) {
      if (line instanceof THREE.Line) {
        line.geometry.dispose();
        line.material.dispose();
      }
    }
    this.rings.clear();
  }

  private rebuildRings() {
    this.clearRings();
    const hole = this.course.holes.find(h => h.number === this.selectedHole);
    if (!this.ringsEnabled || !hole) return;
    const [x,z] = this.shotCenter ?? (this.gpsHole === hole.number ? this.gpsCenter : undefined) ?? hole.tee;
    const aim = Math.atan2(hole.green[1]-z, hole.green[0]-x) + .25;
    for (const yards of [100,150,200,250]) {
      const radius = yards * .9144;
      const points = [];
      for (let i=0; i<256; i++) {
        const a = aim + i * Math.PI / 128;
        const px = x + radius*Math.cos(a), pz = z + radius*Math.sin(a);
        points.push(new THREE.Vector3(px,this.sampleWorldY(px,pz)+1.6,pz));
      }
      const material = new THREE.LineBasicMaterial({
        color: 0x36f3f5, transparent:true, opacity:.93
      });
      this.rings.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), material));
      const el = document.createElement('span');
      el.className = 'distance-callout range-tag';
      el.textContent = '반경 ' + yards + ' yd';
      this.labelsLayer.appendChild(el);
      this.ringTags.push({el,anchor:points[0],arc:points.filter((_,i) => i % 4 === 0)});
    }
  }

  public setYardageVisible(v: boolean) {
    this.showYardageMarkers = v;
    this.refreshHole();
  }

  public setOsmVisible(v: boolean) {
    this.osmGroup.visible = v;
  }

  public setLabelsVisible(v: boolean) {
    this.showLabels = v;

  }

  public setMeasureMode(active: boolean) {
    this.measureMode = active;
    this.labelsLayer.classList.toggle('measuring', active);
    this.canvas.style.cursor = active ? 'crosshair' : 'grab';
    if (!active) this.clearMeasure();
  }

  public clearMeasure() {
    if (this.shotCenter) {
      this.shotCenter = undefined;
      this.rebuildRings();
    }
    this.measurePoints = [];
    this.clearPins();
    this.onMeasureUpdate?.(0);
  }

  private measureTags: ProjectedTag[] = [];
  private cupOnly = false;

  private clearPins() {
    for (const tag of this.measureTags) tag.el.remove();
    this.measureTags = [];
    for (const child of this.measureGroup.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        child.material.dispose();
      }
    }
    this.measureGroup.clear();
  }

  public markPin([x,z]: [number,number]) {
    this.cupOnly = true;
    this.measurePoints = [new THREE.Vector3(x,0,z)];
    this.rebuildMeasureVisuals();
  }

  private rebuildMeasureVisuals() {
    this.clearPins();
    if (this.measurePoints.length === 0) return;


    const updatedPts = this.measurePoints.map((p) => new THREE.Vector3(p.x, this.sampleWorldY(p.x, p.z), p.z));
    this.measurePoints = updatedPts;

    updatedPts.forEach((anchor, index) => {
      const el = document.createElement('div');
      el.className = this.cupOnly || index === 1 ? 'measure-dot target' : 'measure-dot';
      if (index === 0) {
        const label = document.createElement('span');
        label.textContent = this.cupOnly ? '홀컵' : '출발';
        const end = updatedPts[1];
        if (end) {
          const meters = Math.hypot(end.x - anchor.x, end.z - anchor.z);
          label.textContent += ` · ${Math.round(meters * 1.09361)} yd`;
        }
        el.appendChild(label);
      }
      this.labelsLayer.appendChild(el);
      this.measureTags.push({el, anchor});
    });

    if (updatedPts.length === 2) {
      const [a, b] = updatedPts;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const lift = Math.min(42, Math.max(14, dist * 0.14));
      const curvePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const x = THREE.MathUtils.lerp(a.x, b.x, t);
        const z = THREE.MathUtils.lerp(a.z, b.z, t);
        const y = this.sampleWorldY(x, z) + Math.sin(t * Math.PI) * lift;
        curvePts.push(new THREE.Vector3(x, y, z));
      }
      const line = this.routeLine(curvePts, 0xff58bd, 2.5);
      line.material.depthTest = false;
      line.material.depthWrite = false;
      line.renderOrder = 100;
      this.measureGroup.add(line);
    }
  }

  private bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.controls.addEventListener('start', () => {
      if (this.is2DMode && this.cameraAnim) {
        this.camera.position.copy(this.cameraAnim.endPos);
        this.controls.target.copy(this.cameraAnim.endTarget);
      }
      this.stopFlyover();
      this.cameraAnim = null;
    });
    let gesture = false;
    const touches = new Map<number, THREE.Vector2>();
    const up = new THREE.Vector3(0, 1, 0);
    const endTouch = (e: PointerEvent) => {
      if (!touches.delete(e.pointerId)) return;
      if (!touches.size) document.body.classList.remove('map-touch');
    };
    this.canvas.addEventListener('pointerup', endTouch);
    this.canvas.addEventListener('pointercancel', endTouch);
    this.canvas.addEventListener('lostpointercapture', endTouch);
    this.canvas.addEventListener('pointerdown', (e) => {
      // Prevent browser autoscroll while rotating with the wheel button.
      if (e.pointerType === 'mouse' && e.button === 1) e.preventDefault();
      if (e.pointerType === 'touch') {
        this.canvas.setPointerCapture(e.pointerId);
        touches.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
        document.body.classList.add('map-touch');
      }
      gesture = !e.isPrimary;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };

    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.buttons && Math.hypot(e.clientX-this.pointerDownPos.x,e.clientY-this.pointerDownPos.y)>5) gesture=true;
      const point = touches.get(e.pointerId);
      if (!point) return;
      // OrbitControls handles pinch and midpoint drag. Add the twist around that midpoint.
      if (touches.size === 2 && this.controls.enableRotate) {
        for (const other of touches.values()) {
          if (point === other) continue;
          const ax = point.x - other.x, ay = point.y - other.y;
          const bx = e.clientX - other.x, by = e.clientY - other.y;
          if (Math.min(Math.hypot(ax,ay), Math.hypot(bx,by)) < 24) continue;
          const twist = Math.atan2(ax*by - ay*bx, ax*bx + ay*by);
          const target = this.controls.target;
          this.camera.position.sub(target).applyAxisAngle(up, twist).add(target);
        }
      }
      point.set(e.clientX,e.clientY);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (gesture || !e.isPrimary || e.button !== 0 || !this.measureMode || !this.terrainMesh) return;
      // A panel can pass a pinch through without placing a measurement under it.
      for (const panel of document.querySelectorAll('.top-right-controls > .glass-panel, .wind-panel')) {
        const rect = panel.getBoundingClientRect();
        if (rect.width && e.clientX >= rect.left && e.clientX <= rect.right &&
            e.clientY >= rect.top && e.clientY <= rect.bottom) return;
      }
      if (Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y) > 5) return;

      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObject(this.terrainSource, false);
      if (hits.length === 0) return;

      const pt = hits[0].point;
      if (this.pickPoint?.([pt.x, pt.z])) return;
      this.addPoint(pt);
    });
  }

  public pickPoint?: (point: [number,number]) => boolean;

  public fromGPS(lat:number, lon:number): [number,number] | null {
    const m = this.meta;
    const u = (lon - m.minLon) / (m.maxLon - m.minLon);
    const v = (m.maxLat - lat) / (m.maxLat - m.minLat);
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
    return [(u - .5)*m.widthMeters, (v - .5)*m.depthMeters];
  }

  public measureTo(start:[number,number], end:[number,number]) {
    this.measurePoints = [new THREE.Vector3(start[0],0,start[1])];
    this.addPoint(new THREE.Vector3(end[0],0,end[1]));
  }

  private addPoint(pt: THREE.Vector3) {
    if (this.measurePoints.length >= 2) this.measurePoints = [];
    this.cupOnly = false;
    this.measurePoints.push(pt.clone());
    const start = this.measurePoints[0];
    this.shotCenter = [start.x,start.z];
    this.rebuildRings();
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
  }

  private updateLabels() {

    const w = window.innerWidth;
    const h = window.innerHeight;
    const temp = new THREE.Vector3();

    const badges: [number, number][] = [];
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
      const labelX = el.classList.contains('pin-total') ? THREE.MathUtils.clamp(sx, 0, w-90) : sx;
      el.style.left = `${labelX}px`;
      let top = sy;
      if (w <= 768 && el.classList.contains('hole-circle-badge')) {
        while (badges.some(([x, y]) => Math.hypot(x - sx, y - top) < 25)) top += 3;
        badges.push([sx, top]);
      }
      el.style.top = `${top}px`;
    };

    for (const hv of this.holeVisuals) {
      if (this.showLabels && this.selectedHole === null) projectEl(hv.labelEl, hv.labelAnchor);
      else hv.labelEl.style.display = 'none';
    }
    for (const tag of this.measureTags) projectEl(tag.el, tag.anchor);
    const remaining: ProjectedTag[] = [];
    for (const tag of this.yardageTags) {
      if (tag.el.classList.contains('remaining')) remaining.push(tag);
      else if (this.ringsEnabled && !tag.el.classList.contains('pin-total')) tag.el.style.display = 'none';
      else projectEl(tag.el, tag.anchor, 'block');
    }
    if (!remaining.length && !this.ringTags.length) return;

    // Project onto opposite sides of the fairway. Keep the leader endpoint on the terrain.
    const sidebarOpen = w > 768 && !document.getElementById('sidebar')?.classList.contains('collapsed');
    const left = sidebarOpen ? 330 : 8;
    const right = w - (w > 768 && !this.is2DMode ? 148 : 8);
    const layout = (tags:ProjectedTag[], side:number) => {
      const visible: {el:HTMLElement, x:number, y:number}[] = [];
      for (const tag of tags) {
        let score = Infinity, x = 0, y = 0;
        // Pick a visible point on the far arc as the camera turns.
        for (const sample of tag.arc ?? [tag.anchor]) {
          temp.copy(sample).project(this.camera);
          const px = (1+temp.x)*w/2, py = (1-temp.y)*h/2;
          if (Math.abs(temp.z)>1 || px<0 || px>w || py<0 || py>h-55) continue;
          const cost = py + Math.abs(px - Math.min(right-90,w*.65)) * .65;
          if (cost < score) { score=cost; x=px; y=py; }
        }
        if (score === Infinity) tag.el.style.display = 'none';
        else visible.push({el:tag.el,x,y});
      }
      if (!visible.length) return;
      visible.sort((a,b)=>a.y-b.y);
      const xs = visible.map(p=>p.x);
      const edge = side < 0
        ? Math.max(left+78, Math.min(w/2-54,Math.min(...xs)-20))
        : Math.min(right-78, Math.max(w/2+54,Math.max(...xs)+20));
      const gap = 26;
      const top = h > 500 ? 122 : 56;
      const bottom = h-80;
      const mid = visible.reduce((sum,p)=>sum+p.y,0)/visible.length;
      let prev = top-gap;
      for (const [i,{el,x,y}] of visible.entries()) {
        const spread = mid + (i-(visible.length-1)/2)*gap;
        const desired = y < mid ? Math.min(y,spread) : Math.max(y,spread);
        const cy = Math.min(bottom-(visible.length-1-i)*gap, Math.max(prev+gap,desired));
        prev = cy;
        el.style.display = 'block';
        el.style.left = edge+'px';
        el.style.top = cy+'px';
        el.style.setProperty('--length', Math.hypot(x-edge,y-cy)+'px');
        el.style.setProperty('--angle', Math.atan2(y-cy,x-edge)+'rad');
      }
    };
    layout(remaining,-1);
    layout(this.ringTags,1);

  }

  private wind?: WindLayer;
  private keys = new Set<string>();
  private pad = document.createElement('div');
  private held = new Map<number,string>();
  private clearKeys = () => {
    this.keys.clear();
    this.held.clear();
  };

  private createPad() {
    this.pad.className = 'map-pad';
    this.pad.setAttribute('role', 'group');
    this.pad.setAttribute('aria-label', '지도 이동');
    for (const [key, label, icon] of [
      ['ArrowUp','위로','↑'], ['ArrowLeft','왼쪽으로','←'],
      ['ArrowRight','오른쪽으로','→'], ['ArrowDown','아래로','↓'],
      ['yawLeft','좌회전','↶'], ['yawRight','우회전','↷'],
      ['higher','위에서 보기','⤒'], ['lower','낮춰 보기','⤓']
    ]) {
      const button = document.createElement('button');
      button.title = label;
      button.dataset.action = key;
      button.type = 'button';
      button.textContent = icon;
      button.setAttribute('aria-label', key.startsWith('Arrow') ? label + ' 이동' : label);
      const step = (id:number) => {
        this.stopFlyover();
        this.cameraAnim = null;
        this.held.set(id,key);
        this.pan(.045);
      };
      button.onpointerdown = e => {
        if (e.button !== 0) return;
        button.setPointerCapture(e.pointerId);
        step(e.pointerId);
      };
      button.onlostpointercapture = button.onpointerup = button.onpointercancel =
        e => { this.held.delete(e.pointerId); };
      button.onclick = e => {
        if (e.detail === 0) { step(-1); this.held.delete(-1); }
      };
      this.pad.append(button);
    }
    document.body.append(this.pad);
  }
  private previousTime = performance.now();
  private handleArrow = (e: KeyboardEvent) => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    if (e.type === 'keyup') {
      this.keys.delete(e.key);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey ||
        (e.target instanceof HTMLElement && (e.target.isContentEditable ||
          e.target.closest('input, textarea, select, [role="slider"]')))) return;
    e.preventDefault();
    this.cameraAnim = null;
    this.stopFlyover();
    if (!this.keys.has(e.key)) {
      this.keys.add(e.key);
      this.pan(.045);
    }
  };

  private pan(dt: number) {
    const pressed = new Set([...this.keys,...this.held.values()]);
    const right = +pressed.has('ArrowRight') - +pressed.has('ArrowLeft');
    const forward = +pressed.has('ArrowUp') - +pressed.has('ArrowDown');
    const yaw = +pressed.has('yawLeft') - +pressed.has('yawRight');
    const pitch = +pressed.has('lower') - +pressed.has('higher');
    if ((yaw || pitch) && !this.is2DMode) {
      const center = this.controls.target;
      const orbit = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(center));
      orbit.theta += yaw * dt * 1.55;
      orbit.phi = THREE.MathUtils.clamp(orbit.phi + pitch * dt, .02, this.controls.maxPolarAngle);
      this.camera.position.setFromSpherical(orbit).add(center);
    }
    const offset = new THREE.Vector3(right, 0, -forward).normalize();
    offset.applyAxisAngle(new THREE.Vector3(0,1,0), this.controls.getAzimuthalAngle());
    const target = this.controls.target;
    offset.multiplyScalar(this.camera.position.distanceTo(target) * dt * 0.42);
    const x = this.meta.widthMeters / 2, z = this.meta.depthMeters / 2;
    offset.x = THREE.MathUtils.clamp(target.x + offset.x, -x, x) - target.x;
    offset.z = THREE.MathUtils.clamp(target.z + offset.z, -z, z) - target.z;
    target.add(offset);
    this.camera.position.add(offset);
  }

  private updateFlags(wind: WindLayer) {
    const strength = wind.flagStrength;
    for (const {flag, group, hole} of this.holeVisuals) {
      if (!group.visible) continue;
      flag.rotation.y = wind.flagYaw;
      const geo = flag.geometry;
      const {width, height, widthSegments: cols, heightSegments: rows} = geo.parameters;
      const pos = geo.attributes.position;
      const phase = wind.flagPhase + hole.number * 1.73;
      // Integrate along the cloth so the pennant can bend without stretching.
      let x = .26, y = 0, z = 0;
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const wave = 8 * u - phase;
        if (i > 0) {
          const bend = strength * Math.sqrt(u) *
            (.85 * Math.sin(wave) + .24 * Math.sin(1.9 * wave + phase * .32));
          const droop = (1-strength) * (1.15 + .28*u) + strength * .17 * u * Math.cos(wave);
          const step = width / cols;
          x += step * Math.cos(droop) * Math.cos(bend);
          y -= step * Math.sin(droop);
          z += step * Math.cos(droop) * Math.sin(bend);
        }
        const twist = .55 * strength * u * Math.sin(wave + 1);
        for (let row = 0; row <= rows; row++) {
          const offset = (.5 - row / rows) * height * (1-u);
          pos.setXYZ(row*(cols+1)+i, x, y + offset*Math.cos(twist), z + offset*Math.sin(twist));
        }
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }

  private animate = () => {
    this.animFrameId = requestAnimationFrame(this.animate);
    const now = performance.now();
    const elapsed = now - this.previousTime;
    if (this.lowPower && elapsed < 32) return;
    if (this.autoQuality && elapsed > 0 && !document.hidden) {
      this.frameTotal += Math.min(120, elapsed);
      if (++this.frameSamples >= 60 || this.frameTotal >= 2000) {
        const avg = this.frameTotal / this.frameSamples;
        const ratio = this.renderer.getPixelRatio();
        const delta = avg > 40 ? -.15 : avg < (this.lowPower ? 35 : 24) ? .1 : 0;
        const floor = this.terrainUniforms.uSimMode.value ? .85 : .65;
        const next = Math.min(this.pixelCap, Math.max(floor, ratio + delta));
        if (Math.abs(next - ratio) > .001) this.renderer.setPixelRatio(next);
        this.frameSamples = this.frameTotal = 0;
      }
    }
    const dt = Math.min(0.08, elapsed / 1000);
    this.previousTime = now;
    if (this.keys.size || this.held.size) this.pan(dt);

    if (this.terrainUniforms.uSimMode.value) {
      if (this.waterMat) this.waterMat.uniforms.uTime.value = now * 0.001;
      this.shade.update(this.daylight.sunlight ? this.daylight.sky.sunDir.value : null, now);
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
          const next = this.selectedHole < this.course.holes.length ? this.selectedHole + 1 : null;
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
    if (!this.is2DMode) {
      constrainCamera(this.camera, this.controls.target, (x,z) =>
        this.elevToWorldY(this.sampleGrid(x,z,this.surfaceData,true)));
    }
    this.wind?.update(dt, this.camera, this.controls.target, this.selectedHole === null, (x,z) => this.sampleWorldY(x,z));
    if (this.wind) this.updateFlags(this.wind);
    if (this.scene.fog) {
      if (this.daylight.sky.showBodies.value) this.scene.fog.color.copy(this.daylight.sky.horizonColor.value);
      else this.scene.fog.color.set(0xbcd6e6);
    }
    const viewCamera = this.daylight.cameraFor(this.camera, this.controls.target);
    viewCamera.updateMatrixWorld();
    if (!this.lastView.equals(viewCamera.matrixWorld)) {
      this.movingUntil = now + 140;
      this.lastView.copy(viewCamera.matrixWorld);
    }
    const performanceScale = this.autoQuality ? this.renderer.getPixelRatio() / this.pixelCap : 1;
    const quality = (this.lowPower ? .76 : 1) * Math.sqrt(performanceScale);
    const targetScale = quality * (now < this.movingUntil ? .78 : 1);
    this.detailScale.value = THREE.MathUtils.damp(this.detailScale.value, targetScale, 10, dt);
    // A long par 5 can require a camera farther away than the overview cutoff.
    const range = this.selectedHole === null ? 620 * this.detailScale.value : 1200;
    this.overlayRange.value = THREE.MathUtils.damp(this.overlayRange.value, range, 8, dt);
    this.tiles.update(viewCamera, this.detailScale.value);
    this.updateForestShadows(viewCamera, now);
    this.renderer.render(this.scene, viewCamera);
    this.daylight.orient(viewCamera, this.controls.getAzimuthalAngle());
    this.updateLabels();
  };

  private updateForestShadows(view: THREE.PerspectiveCamera, now: number) {
    const focus = this.controls.target;
    const active = !!this.terrainUniforms.uSimMode.value && view === this.camera;
    const changed = this.forest.update(view, focus, active, now);
    const nearby = this.forest.group.visible;
    const key = this.daylight.key;
    const daylight = this.daylight.sunlight;
    const cast = (nearby && !this.daylight.sky.showBodies.value) ||
      (daylight && this.terrainMesh.material === this.terrainMat && (!this.lowPower || nearby));
    this.forestWeight.value = cast ? this.forest.shadowWeight : 0;
    key.shadow.autoUpdate = false;
    const toggle = key.castShadow !== cast;
    key.castShadow = cast;
    const offset = this.daylight.lightOffset;
    if (!cast) {
      key.target.position.setScalar(0);
      key.position.copy(offset);
      return;
    }
    if (!toggle && !changed && this.shadowDirection.equals(offset)) return;
    this.shadowDirection.copy(offset);
    if (nearby) key.target.position.copy(focus);
    else key.target.position.setScalar(0);
    key.position.copy(offset).add(key.target.position);
    const extent = nearby ? 460 : 1000;
    const camera = key.shadow.camera;
    Object.assign(camera,{left:-extent,right:extent,top:extent,bottom:-extent});
    camera.updateProjectionMatrix();
    key.shadow.needsUpdate = true;
  }

  public dispose() {
    document.body.classList.remove('map-touch');
    this.daylight.dispose();
    this.teeMaterial.dispose();
    this.teeMarker.dispose();
    this.shade?.texture.dispose();
    this.forest?.dispose();
    this.tiles?.geometry.dispose();
    this.terrainSource?.geometry.dispose();
    this.terrainUniforms.uSplatMap.value?.dispose();
    this.waterMat?.dispose();
    this.terrainMat?.dispose();
    for (const tex of Object.values(this.textures ?? {})) tex.dispose();
    this.aerialMat?.dispose();
    this.pad.remove();

    this.clearRings();
    this.wind?.dispose();
    window.removeEventListener('keydown', this.handleArrow);
    window.removeEventListener('keyup', this.handleArrow);
    window.removeEventListener('blur', this.clearKeys);
    cancelAnimationFrame(this.animFrameId);
    this.renderer.dispose();
  }
}
