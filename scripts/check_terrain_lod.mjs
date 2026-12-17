import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import * as THREE from 'three';

const mod = {exports: {}};
const code = buildSync({
  entryPoints: ['src/scene/TerrainTiles.ts'], bundle: true, format: 'cjs',
  external: ['three'], write: false,
}).outputFiles[0].text;
new Function('module', 'require', code)(mod, createRequire(import.meta.url));

for (const root of ['public', 'public/akamizu']) {
  const {gridWidth:w, gridHeight:h, widthMeters, depthMeters} =
    JSON.parse(readFileSync(root + '/data/terrain_meta.json','utf8'));
  const source = new THREE.PlaneGeometry(widthMeters,depthMeters,w-1,h-1).rotateX(-Math.PI/2);
  const terrain = new mod.exports.TerrainTiles(source);
  terrain.updateBounds();
  assert.equal(terrain.tiles.length,256);
  for (let level=0; level<4; level++) {
    let area = 0;
    for (const tile of terrain.tiles) {
      const indices = tile.levels[level];
      const boundary = new Set();
      function edge(a,b) {
        const reverse = b*w*h+a;
        if (!boundary.delete(reverse)) boundary.add(a*w*h+b);
      }
      for (let i=0; i<indices.length; i+=3) {
        const a=indices[i], b=indices[i+1], c=indices[i+2];
        const twiceArea = (Math.floor(b/w)-Math.floor(a/w))*(c%w-a%w)
                        - (Math.floor(c/w)-Math.floor(a/w))*(b%w-a%w);
        assert(twiceArea > 0);
        area += twiceArea;
        edge(a,b); edge(b,c); edge(c,a);
      }
      if (!level) tile.reference = boundary;
      else assert.deepEqual(boundary,tile.reference,'Tile edge mismatch');
    }
    assert.equal(area,source.index.count/3);
  }
  const camera = new THREE.PerspectiveCamera(45,1,1,12000);
  camera.position.set(0,3500,1);
  camera.lookAt(0,0,0);
  camera.updateMatrixWorld();
  terrain.update(camera,1);
  const overview = terrain.geometry.drawRange.count;
  assert(overview > 0 && overview < source.index.count/5);
  const version = terrain.geometry.index.version;
  terrain.update(camera,1);
  assert.equal(terrain.geometry.index.version,version);
  terrain.setRoute([[0,-150],[0,150]]);
  terrain.update(camera,1);
  assert(terrain.geometry.drawRange.count > overview);
  camera.lookAt(0,5000,1);
  camera.updateMatrixWorld();
  terrain.update(camera,1);
  assert.equal(terrain.geometry.drawRange.count,0);
  assert.equal(source.drawRange.count,Infinity);
  console.log(root,'LOD checks passed');
}
