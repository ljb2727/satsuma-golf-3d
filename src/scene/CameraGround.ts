import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

// Keep the orbit radius fixed so repeated downward input does not zoom out.
export function constrainCamera(camera: PerspectiveCamera, target: Vector3,
  ground: (x:number,z:number) => number) {
  const eye = camera.position;
  const dx = eye.x-target.x, dz = eye.z-target.z;
  const span = Math.hypot(dx,dz);
  if (span < 1e-6) return;
  const ux = dx/span, uz = dz/span;
  const near = camera.near;
  const halfHeight = near*Math.tan(MathUtils.degToRad(camera.fov/2))/camera.zoom;
  const halfWidth = halfHeight*camera.aspect;

  // Panning moves the orbit center horizontally, even on an uphill slope.
  const rise = eye.y-target.y;
  const radius = Math.hypot(span,rise);
  const lift = ground(target.x,target.z)-target.y-Math.max(0,rise-radius*.3);
  if (lift > 0) {
    target.y += lift;
    eye.y += lift;
  }

  function clear(horizontal:number, vertical:number) {
    const x = target.x+ux*horizontal, z = target.z+uz*horizontal;
    const y = target.y+vertical;
    if (y < ground(x,z)+3) return false;
    // Check across the near plane, including its downhill-facing bottom edge.
    for (let row=-1;row<=1;row++) {
      const along = (near*horizontal+row*halfHeight*vertical)/radius;
      const height = y+(row*halfHeight*horizontal-near*vertical)/radius;
      for (let col=-1;col<=1;col++) {
        if (height < ground(x-ux*along+uz*col*halfWidth,z-uz*along-ux*col*halfWidth)+1.5) return false;
      }
    }
    return true;
  }

  if (!clear(span,rise)) {
    let low = Math.atan2(rise,span), high = Math.PI/2;
    for (let i=0;i<15;i++) {
      const angle = (low+high)/2;
      if (clear(radius*Math.cos(angle),radius*Math.sin(angle))) high = angle;
      else low = angle;
    }
    const distance = radius*Math.cos(high);
    eye.set(target.x+ux*distance,target.y+radius*Math.sin(high),target.z+uz*distance);
    camera.lookAt(target);
  }
}
