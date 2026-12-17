import * as THREE from 'three';
import { playableTrees } from '../data/trees';
import type { HoleInfo } from '../data/holes';
import type { TerrainMeta } from './GolfScene';

type Tree = { x:number; z:number; size:number; pine:boolean; rank:number; tint:number };
type Cluster = { x:number; z:number; trees:Tree[] };

// Stable positions and thinning ranks prevent reshuffling when the camera pans.
function generate(meta: TerrainMeta, forest: Uint8Array, holes: HoleInfo[],
  splat: HTMLImageElement, ponds: {polygon:[number,number][]}[]) {
  const {gridWidth:w,gridHeight:h,widthMeters:width,depthMeters:depth} = meta;
  const canvas = document.createElement('canvas');
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext('2d')!;
  ctx.drawImage(splat,0,0,w,h);
  for (const pond of ponds) {
    ctx.beginPath();
    for (const [x,z] of pond.polygon) ctx.lineTo((x/width+.5)*w,(z/depth+.5)*h);
    ctx.closePath();
    ctx.fillStyle=ctx.strokeStyle='#fff';
    ctx.lineWidth=4;
    ctx.fill();
    ctx.stroke();
  }
  const zones=ctx.getImageData(0,0,w,h).data;
  let seed=713;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const rows:number[]=[];
  for (let i=4; i<width; i+=7) {
    for (let j=4; j<depth; j+=7) {
      const x=i+4*(random()-.5), z=j+4*(random()-.5);
      const col=Math.floor(x*w/width), row=Math.floor(z*h/depth);
      if (col<1 || col>=w-1 || row<1 || row>=h-1) continue;
      const cell=row*w+col;
      if (!forest[cell] || zones[4*cell+3]>130) continue;
      let woods=0;
      for (let k=cell-w;k<=cell+w;k+=w) {
        for (let n=k-1;n<=k+1;n++) if (forest[n] && zones[4*n+3]<131) woods++;
      }
      if (woods<5) continue;
      rows.push(x-width/2,0,z-depth/2,.78+random()*.52,random()<.36?1:0);
    }
  }
  const kept=playableTrees(new Float32Array(rows),holes);
  const groups=new Map<number,Cluster>();
  for (let i=0;i<kept.length;i+=5) {
    const x=kept[i],z=kept[i+2];
    const bx=Math.floor(x/48),bz=Math.floor(z/48),key=bx*1024+bz;
    if (!groups.has(key)) groups.set(key,{x:48*bx+24,z:48*bz+24,trees:[]});
    groups.get(key)!.trees.push({x,z,size:kept[i+3],pine:!!kept[i+4],rank:random(),tint:.64+random()*.56});
  }
  return [...groups.values()];
}

export class NearbyForest {
  readonly group=new THREE.Group();
  private clusters:Cluster[];
  private meshes:THREE.InstancedMesh[];
  private last=new THREE.Vector3(Infinity,Infinity,Infinity);
  private lastDirection=new THREE.Vector3();
  private lastFocus=new THREE.Vector3();
  private lastZoom=-1;
  private fullSizeDistance=650;
  private hiddenDistance=850;
  private fade=0;

  get shadowWeight() { return this.group.visible ? this.fade : 0; }

  setOverviewDistance(distance:number) {
    // Fit the fade interval to each course's initial framing, including portrait views.
    this.fullSizeDistance=distance*.60;
    this.hiddenDistance=distance*.80;
    this.invalidate();
  }

  setFramingDistance(distance:number) {
    // Long holes and portrait views need a wider initial framing. Only fade
    // after the user zooms out beyond that framing, with a little headroom.
    this.fullSizeDistance=Math.max(650, distance*1.1);
    this.hiddenDistance=this.fullSizeDistance+Math.max(200,this.fullSizeDistance*.25);
    this.invalidate();
  }
  private lastAspect=0;
  private lastUpdate=-Infinity;
  private frustum=new THREE.Frustum();
  private matrix=new THREE.Matrix4();
  private sphere=new THREE.Sphere();
  private color=new THREE.Color();
  private direction=new THREE.Vector3();

  constructor(meta:TerrainMeta, forest:Uint8Array, holes:HoleInfo[], splat:HTMLImageElement,
    ponds:{polygon:[number,number][]}[], private height:(x:number,z:number)=>number,
    private capacity:number) {
    this.clusters=generate(meta,forest,holes,splat,ponds);
    this.meshes=[
      [new THREE.CylinderGeometry(.18,.36,1,4,1,true),0x664933],
      [new THREE.IcosahedronGeometry(1,0),0x49723f],
      [new THREE.ConeGeometry(1,2,6),0x326047],
    ].map(([geometry,color])=>{
      const material=new THREE.MeshLambertMaterial({color:color as number,flatShading:true});
      const mesh=new THREE.InstancedMesh(geometry as THREE.BufferGeometry,material,capacity);
      mesh.count=0;
      mesh.castShadow=mesh.receiveShadow=true;
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    });
    this.group.visible=false;
  }

  invalidate() { this.lastZoom=-1; }

  update(camera:THREE.PerspectiveCamera, focus:THREE.Vector3, enabled:boolean, now:number) {
    const zoom=camera.position.distanceTo(focus);
    const end=this.hiddenDistance;
    if (!enabled || zoom>=end) {
      const changed=this.group.visible;
      this.group.visible=false;
      this.invalidate();
      return changed;
    }
    camera.getWorldDirection(this.direction);
    if (this.lastZoom>=0 && camera.aspect===this.lastAspect &&
        (now-this.lastUpdate<65 || (this.last.distanceToSquared(camera.position)<1 &&
        this.lastFocus.distanceToSquared(focus)<1 && this.lastDirection.distanceToSquared(this.direction)<.00001 &&
        Math.abs(zoom-this.lastZoom)<1))) return false;
    this.lastUpdate=now;
    this.last.copy(camera.position);
    this.lastFocus.copy(focus);
    this.lastDirection.copy(this.direction);
    this.lastZoom=zoom;
    this.lastAspect=camera.aspect;
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const [trunks,round,pine]=this.meshes;
    trunks.count=round.count=pine.count=0;
    this.fade=1-THREE.MathUtils.smoothstep(zoom,this.fullSizeDistance,end);
    const candidates=this.clusters.filter(c=>Math.hypot(c.x-focus.x,c.z-focus.z)<435);
    candidates.sort((a,b)=>((a.x-focus.x)**2+(a.z-focus.z)**2)-((b.x-focus.x)**2+(b.z-focus.z)**2));
    outer: for (const cluster of candidates) {
      for (const tree of cluster.trees) {
        const {x,z,size,rank,tint}=tree;
        const distance=Math.hypot(x-focus.x,z-focus.z);
        const extent=rank<.3?400:rank<.7?250:115;
        if (distance>=extent) continue;
        const scale=size*this.fade*(1-THREE.MathUtils.smoothstep(distance,extent-35,extent));
        if (scale<.05) continue;
        const y=this.height(x,z);
        // Include nearby off-screen casters whose shadows can enter the frame.
        this.sphere.center.set(x,y+6,z);
        this.sphere.radius=28;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        const height=(tree.pine?11:8)*scale, radius=(tree.pine?3.3:4.8)*scale;
        trunks.setMatrixAt(trunks.count++,this.matrix.makeScale(scale,height+2,scale).setPosition(x,y+height/2-1,z));
        const crown=tree.pine?pine:round;
        crown.setMatrixAt(crown.count,this.matrix.makeScale(radius,height*.60,radius).setPosition(x,y+height*.83,z));
        crown.setColorAt(crown.count++,this.color.setScalar(tint));
        if (trunks.count>=this.capacity) break outer;
      }
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate=true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    }
    this.group.visible=trunks.count>0;
    return true;
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
