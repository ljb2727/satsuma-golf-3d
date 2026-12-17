import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const result=await build({entryPoints:['src/data/holes.ts'],bundle:true,format:'cjs',write:false});
const trees = await build({entryPoints:['src/data/trees.ts'],bundle:true,format:'esm',write:false});
const {playableTrees} = await import('data:text/javascript;base64,'+Buffer.from(trees.outputFiles[0].text).toString('base64'));

function checkClearance(resort, holes) {
 const base = resort==='akamizu' ? 'public/akamizu' : 'public';
 const source = readFileSync(base+'/data/trees.bin');
 const rows = playableTrees(new Float32Array(source.buffer,source.byteOffset,source.length/4),holes);
 assert.ok(rows.length>source.length/4*.75, 'unexpected loss of trees');
 for (const h of holes) {
  const samples = [[...h.tee,8],[...h.green,15]];
  let distance=0;
  for(let j=1;j<h.waypoints.length;j++) {
   const [x,z]=h.waypoints[j-1], [endX,endZ]=h.waypoints[j];
   const length=Math.hypot(endX-x,endZ-z);
   assert.ok(length>0);
   for(let t=0;t<length;t+=2) {
    samples.push([x+(endX-x)*t/length,z+(endZ-z)*t/length,distance+t<=40?5:1.5]);
   }
   distance+=length;
  }
  for(let i=0;i<rows.length;i+=5) {
   const radius=rows[i+3]*(rows[i+4]?3.3:4.8)*1.18;
   for(const [x,z,buffer] of samples) {
    if((rows[i]-x)**2+(rows[i+2]-z)**2 < (radius+buffer)**2)
     assert.fail(resort+' '+h.number+' crown overlaps route');
   }
  }
 }
 console.log(resort,rows.length/5,'trees checked');
}
for (const [resort,id,n,back,reg] of [
 ['akamizu','all',27,10206,9615],
 ['akamizu','kishimanakadake',18,7078,6616],
 ['akamizu','kishimagairin',18,6679,6303],
 ['akamizu','gairinnakadake',18,6655,6311],
 ['satsuma','all',18,6961,6510]
]) {
 const mod={exports:{}};
 new Function('module','location',result.outputFiles[0].text)(mod,{search:'?resort='+resort+'&round='+id});
 const holes=mod.exports.HOLES;
 if(id==='all') checkClearance(resort,holes);
 const totals=['par','blueYds','whiteYds'].map(k=>holes.reduce((sum,h)=>sum+h[k],0));
 console.log(resort,id,holes.length,totals);
 assert.equal(holes.length,n);
 assert.deepEqual(totals,[n*4,back,reg]);
 if (resort==='satsuma') {
  assert.equal(holes.reduce((sum,h)=>sum+h.goldYds,0),6170);
  assert.equal(holes.reduce((sum,h)=>sum+h.redYds,0),5748);
  assert.deepEqual(holes.map(h=>h.handicap).sort((a,b)=>a-b),Array.from({length:18},(_,i)=>i+1));
 }
 holes.forEach((h,i)=>{
  if(resort==='akamizu') {
   if(h.course!=='가이린') assert.ok(h.frontYds>0);
   assert.equal(h.course,mod.exports.round.courses[Math.floor(i/9)]);
  }
  assert.equal(h.number,i+1);
  assert.deepEqual(h.tee,h.waypoints[0]);
  assert.deepEqual(h.green,h.waypoints.at(-1));
 });
}
