import * as THREE from 'three';
import { playableTrees } from '../data/trees';
import type { HoleInfo, IsolatedCrowns } from '../data/courseLoader';
import type { TerrainMeta } from './GolfScene';

type Tree = { x:number; z:number; size:number; pine:boolean; y:number; tint:number };
type Cluster = { x:number; z:number; bounds:THREE.Sphere; trees:Tree[] };

// Stable positions prevent reshuffling when the camera pans.
function generate(meta: TerrainMeta, forest: Uint8Array, holes: HoleInfo[],
  splat: HTMLImageElement, ponds: {polygon:[number,number][]}[], isolatedCrowns?: IsolatedCrowns) {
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
  // Isolated crowns often land in rough or path pixels after downsampling.
  // Keep the water, bunker and green exclusions and the usual shot clearance.
  const photo = isolatedCrowns ?? { width: 1, height: 1, points: [] };
  const singles:number[]=[];
  for (const [px,py] of photo.points) {
    const u=px/photo.width, v=py/photo.height;
    const offset=4*(Math.floor(v*h)*w+Math.floor(u*w));
    if (zones[offset+1]>80 || zones[offset+2]>80) continue;
    singles.push((u-.5)*width,0,(v-.5)*depth,.85,0);
  }
  const anchors=playableTrees(new Float32Array(singles),holes);
  // Only replace procedural trees within 5 m. Preserve distinct photo pairs.
  const nearby=new Map<number,number[]>();
  for (let i=0;i<anchors.length;i+=5) {
    const bx=Math.floor(anchors[i]/5), bz=Math.floor(anchors[i+2]/5);
    for (let x=bx-1;x<=bx+1;x++) for (let z=bz-1;z<=bz+1;z++) {
      const key=x*1024+z;
      if (!nearby.has(key)) nearby.set(key,[]);
      nearby.get(key)!.push(i);
    }
  }
  let seed=713;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const rows=Array.from(anchors);
  for (let i=4; i<width; i+=6) {
    for (let j=4; j<depth; j+=6) {
      const x=i+3*(random()-.5), z=j+3*(random()-.5);
      const col=Math.floor(x*w/width), row=Math.floor(z*h/depth);
      if (col<1 || col>=w-1 || row<1 || row>=h-1) continue;
      const cell=row*w+col;
      // Combine photo colour with the simulator's dark canopy class.
      const alpha=zones[4*cell+3];
      if (alpha>130 || zones[4*cell]>80 || zones[4*cell+1]>80 || zones[4*cell+2]>80) continue;
      const classified=alpha>=65 && alpha<=77;
      let woods=0;
      for (let k=cell-w;k<=cell+w;k+=w) {
        for (let n=k-1;n<=k+1;n++) if (forest[n] && zones[4*n+3]<131) woods++;
      }
      // Bridge small sunlit gaps while retaining narrow lines of trees.
      if (forest[cell] ? woods<3 : woods<(classified?2:6)) continue;
      const size=.78+random()*.52, pine=random()<.36?1:0;
      const tx=x-width/2, tz=z-depth/2;
      const local=nearby.get(Math.floor(tx/5)*1024+Math.floor(tz/5));
      if (local?.some(k=>(anchors[k]-tx)**2+(anchors[k+2]-tz)**2<25)) continue;
      rows.push(tx,0,tz,size,pine);
    }
  }
  const kept=playableTrees(new Float32Array(rows),holes);
  const groups=new Map<number,Cluster>();
  for (let i=0;i<kept.length;i+=5) {
    const x=kept[i],z=kept[i+2];
    const bx=Math.floor(x/48),bz=Math.floor(z/48),key=bx*1024+bz;
    if (!groups.has(key)) groups.set(key,{x:48*bx+24,z:48*bz+24,bounds:new THREE.Sphere(),trees:[]});
    groups.get(key)!.trees.push({x,z,size:kept[i+3],pine:!!kept[i+4],y:0,tint:.64+random()*.56});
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
  private heightsDirty=true;

  private fullSizeDistance=650;
  private hiddenDistance=850;
  private fade=0;

  get shadowWeight() { return this.group.visible ? this.fade : 0; }

  setOverviewDistance(distance:number) {
    // Fit the fade interval to each course's initial framing, including portrait views.
    this.fullSizeDistance=distance*.60;
    this.hiddenDistance=distance*.80;
    this.lastZoom=-1;
  }

  setFramingDistance(distance:number) {
    // Long holes and portrait views need a wider initial framing. Only fade
    // after the user zooms out beyond that framing, with a little headroom.
    this.fullSizeDistance=Math.max(650, distance*1.1);
    this.hiddenDistance=this.fullSizeDistance+Math.max(200,this.fullSizeDistance*.25);
    this.lastZoom=-1;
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
    private capacity:number, isolatedCrowns?: IsolatedCrowns) {
    this.clusters=generate(meta,forest,holes,splat,ponds,isolatedCrowns);
    const total=this.clusters.reduce((sum,c)=>sum+c.trees.length,0);
    this.meshes=[
      [new THREE.CylinderGeometry(.18,.36,1,3,1,true),0x664933],
      [new THREE.IcosahedronGeometry(1,0),0x49723f],
      [new THREE.ConeGeometry(1,2,4),0x326047],
      [new THREE.OctahedronGeometry(1),0x416c40],
    ].map(([geometry,color],index)=>{
      const distant=index===3;
      const material=new THREE.MeshLambertMaterial({color:color as number,flatShading:true});
      const mesh=new THREE.InstancedMesh(geometry as THREE.BufferGeometry,material,distant?total:capacity);
      mesh.count=0;
      // Only nearby crowns contribute to the shadow map.
      mesh.castShadow=index===1 || index===2;
      mesh.receiveShadow=!distant;
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    });
    this.group.visible=false;
  }

  invalidate() { this.lastZoom=-1; this.heightsDirty=true; }

  private refreshBounds() {
    for (const c of this.clusters) {
      let low=Infinity, high=-Infinity;
      for (const t of c.trees) {
        t.y=this.height(t.x,t.z);
        low=Math.min(low,t.y);
        high=Math.max(high,t.y);
      }
      c.bounds.center.set(c.x,(low+high)/2+9,c.z);
      c.bounds.radius=Math.hypot(34,(high-low)/2)+30;
    }
    this.heightsDirty=false;
  }

  update(camera:THREE.PerspectiveCamera, focus:THREE.Vector3, enabled:boolean, now:number) {
    const zoom=camera.position.distanceTo(focus);

    if (!enabled || zoom>=this.hiddenDistance) {
      const changed=this.group.visible;
      this.group.visible=false;
      this.lastZoom=-1;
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
    if (this.heightsDirty) this.refreshBounds();
    const [trunks,round,pine,distant]=this.meshes;
    trunks.count=round.count=pine.count=distant.count=0;
    this.fade=1-THREE.MathUtils.smoothstep(zoom,this.fullSizeDistance,this.hiddenDistance);
    const extent=400;
    // A 48 m cell extends up to 34 m from its center.
    const candidates=this.clusters.filter(c=>
      (c.x-focus.x)**2+(c.z-focus.z)**2<(extent+34)**2 && this.frustum.intersectsSphere(c.bounds));
    candidates.sort((a,b)=>a.bounds.center.distanceToSquared(camera.position)-b.bounds.center.distanceToSquared(camera.position));
    for (const cluster of candidates) {
      for (const tree of cluster.trees) {
        const {x,y,z,size,tint}=tree;
        const distance=Math.hypot(x-focus.x,z-focus.z);
        if (distance>=extent) continue;
        const scale=size*this.fade*(1-THREE.MathUtils.smoothstep(distance,extent-35,extent));
        if (scale<.05) continue;
        // Include nearby off-screen casters whose shadows can enter the frame.
        this.sphere.center.set(x,y+6,z);
        this.sphere.radius=28;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        const height=(tree.pine?11:8)*scale, radius=(tree.pine?3.3:4.8)*scale;
        // Keep every visible crown even when the detailed tree budget runs out.
        if (trunks.count>=this.capacity || this.sphere.center.distanceToSquared(camera.position)>330**2) {
          const width=radius*1.15;
          distant.setMatrixAt(distant.count,this.matrix.makeScale(width,height*.8,width).setPosition(x,y+height*.7,z));
          distant.setColorAt(distant.count++,this.color.setScalar(tint));
          continue;
        }
        trunks.setMatrixAt(trunks.count++,this.matrix.makeScale(scale,height+2,scale).setPosition(x,y+height/2-1,z));
        const crown=tree.pine?pine:round;
        crown.setMatrixAt(crown.count,this.matrix.makeScale(radius,height*.60,radius).setPosition(x,y+height*.83,z));
        crown.setColorAt(crown.count++,this.color.setScalar(tint));

      }
    }
    for (const mesh of this.meshes) {
      if (!mesh.count) continue;
      for (const attribute of [mesh.instanceMatrix,mesh.instanceColor]) {
        if (!attribute) continue;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0,mesh.count*attribute.itemSize);
        attribute.needsUpdate=true;
      }
    }
    this.group.visible=trunks.count+distant.count>0;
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
