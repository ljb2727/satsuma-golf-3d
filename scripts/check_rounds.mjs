import {build} from 'esbuild';
import assert from 'node:assert/strict';
const result=await build({entryPoints:['src/data/holes.ts'],bundle:true,format:'cjs',write:false});
for (const [resort,id,n,back,reg] of [
 ['akamizu','all',27,10206,9615],
 ['akamizu','kishimanakadake',18,7078,6616],
 ['akamizu','kishimagairin',18,6679,6303],
 ['akamizu','gairinnakadake',18,6655,6311],
 ['satsuma','all',18,6988,6510]
]) {
 const mod={exports:{}};
 new Function('module','location',result.outputFiles[0].text)(mod,{search:'?resort='+resort+'&round='+id});
 const holes=mod.exports.HOLES;
 const totals=['par','blueYds','whiteYds'].map(k=>holes.reduce((sum,h)=>sum+h[k],0));
 console.log(resort,id,holes.length,totals);
 assert.equal(holes.length,n);
 assert.deepEqual(totals,[n*4,back,reg]);
 holes.forEach((h,i)=>{
  assert.equal(h.number,i+1);
  assert.deepEqual(h.tee,h.waypoints[0]);
  assert.deepEqual(h.green,h.waypoints.at(-1));
 });
}
