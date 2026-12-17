import * as THREE from 'three';

type Tile = {
  bounds: THREE.Box3;
  levels: Uint32Array[];
  level: number;
  onRoute: boolean;
};

// Even tile boundaries leave room for a centre vertex in every coarse cell.
function tileIndices(width: number, x0: number, z0: number, x1: number, z1: number, step: number) {
  const indices: number[] = [];
  for (let z = z0; z < z1; z += step) {
    for (let x = x0; x < x1; x += step) {
      const dx = Math.min(step, x1-x), dz = Math.min(step, z1-z);
      const a = z*width+x, b = a+dz*width, c = b+dx, d = a+dx;
      if (step === 1 || (x > x0 && z > z0 && x+dx < x1 && z+dz < z1)) {
        indices.push(a,b,d, b,c,d);
        continue;
      }
      // Retain each original edge segment against adjacent tiles of any LOD.
      const centre = a + (dz/2)*width + dx/2;
      const left = x === x0 ? 1 : dz, right = x+dx === x1 ? 1 : dz;
      const top = z === z0 ? 1 : dx, bottom = z+dz === z1 ? 1 : dx;
      for (let i=a; i<b; i+=left*width) indices.push(centre,i,i+left*width);
      for (let i=b; i<c; i+=bottom) indices.push(centre,i,i+bottom);
      for (let i=c; i>d; i-=right*width) indices.push(centre,i,i-right*width);
      for (let i=d; i>a; i-=top) indices.push(centre,i,i-top);
    }
  }
  return new Uint32Array(indices);
}

export class TerrainTiles {
  readonly geometry = new THREE.BufferGeometry();
  private readonly tiles: Tile[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly index: THREE.BufferAttribute;

  constructor(private source: THREE.PlaneGeometry) {
    for (const name of ['position','normal','uv']) {
      this.geometry.setAttribute(name, source.getAttribute(name));
    }
    this.index = new THREE.BufferAttribute(new Uint32Array(source.index!.count), 1);
    this.index.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setIndex(this.index);
    this.geometry.setDrawRange(0,0);
    this.visit((x,z,endX,endZ,w) => {
      const levels = [1,2,4,8].map(step => tileIndices(w,x,z,endX,endZ,step));
      this.tiles.push({bounds: new THREE.Box3(), levels, level: -2, onRoute: false});
    });
  }

  private visit(fn: (x:number,z:number,endX:number,endZ:number,w:number) => void) {
    const {widthSegments: nx, heightSegments: nz} = this.source.parameters;
    const edge = (i: number, n: number) => 2*Math.round(i*n/32);
    for (let j=0; j<16; j++) {
      for (let i=0; i<16; i++) fn(edge(i,nx),edge(j,nz),edge(i+1,nx),edge(j+1,nz),nx+1);
    }
  }

  updateBounds() {
    const positions = this.source.getAttribute('position');
    let id = 0;
    this.visit((x,z,endX,endZ,w) => {
      const bounds = this.tiles[id++].bounds.makeEmpty();
      for (let j=z; j<=endZ; j++) {
        for (let i=x; i<=endX; i++) bounds.expandByPoint(this.point.fromBufferAttribute(positions,j*w+i));
      }
    });
    this.source.computeBoundingSphere();
    this.geometry.boundingSphere = this.source.boundingSphere!.clone();
  }

  // Retain the surveyed surface under guide lines, tees and greens. Test in
  // plan view so the selection survives vertical exaggeration changes.
  setRoute(path: [number, number][] = []) {
    const ray = new THREE.Ray();
    const box = new THREE.Box3();
    const hit = new THREE.Vector3();
    for (const tile of this.tiles) {
      box.copy(tile.bounds).expandByScalar(20);
      box.min.y = -1;
      box.max.y = 1;
      tile.onRoute = false;
      for (let i=1; i<path.length; i++) {
        const [x,z] = path[i-1], [endX,endZ] = path[i];
        ray.origin.set(x,0,z);
        ray.direction.set(endX-x,0,endZ-z);
        const lengthSq = ray.direction.lengthSq();
        ray.direction.normalize();
        if (box.containsPoint(ray.origin) ||
            (ray.intersectBox(box,hit) && hit.distanceToSquared(ray.origin) <= lengthSq)) {
          tile.onRoute = true;
          break;
        }
      }
    }
  }

  update(camera: THREE.Camera, quality: number) {
    this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    let changed = false;
    for (const tile of this.tiles) {
      let level = -1;
      if (this.frustum.intersectsBox(tile.bounds)) {
        const distance = tile.onRoute ? 0 : tile.bounds.distanceToPoint(camera.position)/quality;
        level = distance < 115 ? 0 : distance < 310 ? 1 : distance < 620 ? 2 : 3;
        // Hysteresis avoids repeated switches near a distance boundary.
        if (tile.level >= 0 && level !== tile.level) {
          const boundary = [115,310,620][Math.min(level,tile.level)];
          if (Math.abs(distance-boundary) < boundary*.06) level = tile.level;
        }
      }
      if (tile.level !== level) changed = true;
      tile.level = level;
    }
    if (!changed) return;

    // All visible tiles share one draw call. No upload while the selection is stable.
    let count = 0;
    for (const tile of this.tiles) {
      if (tile.level < 0) continue;
      const indices = tile.levels[tile.level];
      this.index.array.set(indices,count);
      count += indices.length;
    }
    this.geometry.setDrawRange(0,count);
    if (count) {
      this.index.clearUpdateRanges();
      this.index.addUpdateRange(0,count);
      this.index.needsUpdate = true;
    }
  }
}
