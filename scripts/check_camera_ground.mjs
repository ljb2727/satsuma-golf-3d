import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import * as THREE from 'three';

const mod = {exports:{}};
const code = buildSync({
  stdin:{contents:"export * from './src/scene/GolfScene'; export * from './src/scene/CameraGround'",resolveDir:process.cwd()},
  bundle:true, format:'cjs', write:false,
}).outputFiles[0].text;
new Function('module','location',code)(mod,{search:''});
const {GolfScene,constrainCamera} = mod.exports;
for (const root of ['public','public/akamizu']) {
  const scene = Object.create(GolfScene.prototype);
  scene.meta = JSON.parse(readFileSync(root+'/data/terrain_meta.json','utf8'));
  const source = readFileSync(root+'/data/surface.bin');
  scene.surfaceData = new Float32Array(source.buffer,source.byteOffset,source.length/4);
  const ground = (x,z) => scene.elevToWorldY(scene.sampleGrid(x,z,scene.surfaceData,true));
  let buried = 0;
  for (const scale of [1.35,2.2]) for (const aspect of [.55,2.1]) {
    scene.exaggeration = scale;
    const camera = new THREE.PerspectiveCamera(45,aspect,2,12000);
    for (let i=0;i<600;i++) {
      const x = Math.sin(i*13)*540, z = Math.cos(i*17)*490;
      const target = new THREE.Vector3(x,ground(x,z),z);
      const radius = [28,90,240][i%3];
      camera.position.setFromSphericalCoords(radius,Math.PI*.488,i).add(target);
      if (camera.position.y < ground(camera.position.x,camera.position.z)) buried++;
      camera.lookAt(target);
      constrainCamera(camera,target,ground);
      const eye = camera.position;
      assert.ok(eye.y >= ground(eye.x,eye.z)+2.999);
      assert.ok(Math.abs(eye.distanceTo(target)-radius)<1e-6);
      camera.updateMatrixWorld();
      for (const u of [-1,0,1]) for (const v of [-1,0,1]) {
        const p = new THREE.Vector3(u,v,-1).unproject(camera);
        assert.ok(p.y > ground(p.x,p.z));
      }
      const before = eye.clone();
      constrainCamera(camera,target,ground);
      assert.ok(before.distanceTo(eye)<1e-6);
    }
  }
  assert.ok(buried>0);
  console.log(root,buried,'underground positions corrected in 2400 views');
}

// Pan uphill with the old target height, then keep pressing pitch down.
{
  const camera = new THREE.PerspectiveCamera(45,1.8,2,12000);
  const target = new THREE.Vector3(0,0,0);
  const ground = (x,z) => 50+z*.4;
  for (let i=0;i<100;i++) {
    camera.position.setFromSphericalCoords(28,Math.PI*.488,0).add(target);
    camera.lookAt(target);
    constrainCamera(camera,target,ground);
    assert.equal(target.y,50);
    assert.ok(Math.abs(camera.position.distanceTo(target)-28)<1e-6);
    assert.ok(camera.position.y >= ground(0,camera.position.z)+3);
  }
}
