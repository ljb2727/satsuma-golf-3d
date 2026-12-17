import type { HoleInfo } from './holes';

// The source trees are canopy samples, not surveyed trunks. Keep their
// rendered crowns clear of the tee, the shot corridor and the putting area.
export function playableTrees(rows: Float32Array, holes: HoleInfo[]) {
  const kept = new Float32Array(rows.length);
  let count = 0;
  const segments = holes.flatMap(({ waypoints }) => {
    let distance = 0;
    return waypoints.slice(1).map(([x1,z1], i) => {
      const [x,z] = waypoints[i];
      const dx = x1-x, dz = z1-z;
      const length = Math.hypot(dx,dz);
      const start = distance;
      distance += length;
      return {x,z,dx,dz,length,start};
    });
  });
  trees: for (let i=0; i<rows.length; i+=5) {
    const x = rows[i], z = rows[i+2];
    const crown = (rows[i+4] ? 3.3 : 4.8) * rows[i+3] * 1.18;
    for (const h of holes) {
      if ((x-h.tee[0])**2 + (z-h.tee[1])**2 < (8+crown)**2 ||
          (x-h.green[0])**2 + (z-h.green[1])**2 < (15+crown)**2) continue trees;
    }
    for (const s of segments) {
      const u=x-s.x, v=z-s.z;
      const t=Math.max(0,Math.min(1,(u*s.dx+v*s.dz)/(s.length*s.length)));
      if ((u-t*s.dx)**2+(v-t*s.dz)**2 < (crown+1.5)**2) continue trees;
      // A crown past 40 m can still reach back into the wider tee corridor.
      if (s.start < 40) {
        const f = Math.min(t,(40-s.start)/s.length);
        if ((u-f*s.dx)**2+(v-f*s.dz)**2 < (crown+5)**2) continue trees;
      }
    }
    kept.set(rows.subarray(i,i+5),count);
    count+=5;
  }
  return kept.subarray(0,count);
}
