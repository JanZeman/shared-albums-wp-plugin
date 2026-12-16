import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate,coverage,shortcode,WIDTHS } from './cases.mjs';
import { intersection,inspect } from './oracle.mjs';
const r=(left,top,right,bottom)=>({left,top,right,bottom});
const item=(id,rect,related=[])=>({id,rect,related});
test('seeded generation is deterministic, unique and reproducible',()=>{
  const a=generate(17,100,'quick'),b=generate(17,100,'quick');
  assert.deepEqual(a,b);assert.equal(new Set(a.cases.map(c=>c.id)).size,a.cases.length);
  assert.notDeepEqual(a,generate(18,100,'quick'));
  assert.ok(a.cases.every(c=>c.path!=='via-lightbox'||c.expand==='both'));
  assert.ok(WIDTHS.every(w=>a.cases.some(c=>c.width===w)));
  assert.ok(a.cases.every(c=>shortcode(c).startsWith('[jzsa-album ')));
  const pairs=coverage(a);assert.equal(pairs.targetedPairs,pairs.coveredTargetedPairs);
});
test('independent intersection oracle detects overlap but not edges or subpixel rounding',()=>{
  assert.equal(intersection(r(0,0,10,10),r(10,0,20,10)),null);
  assert.equal(intersection(r(0,0,10,10),r(9.5,0,20,10)),null);
  assert.deepEqual(intersection(r(0,0,10,10),r(8,3,20,8)),{width:2,height:5,area:10});
  assert.equal(intersection(r(0,0,10,10),r(11,11,20,20)),null);
});
test('related geometry is exempt, independent controls are not',()=>{
  const a=item('button',r(0,0,20,20),['icon']);const b=item('icon',r(4,4,16,16),['button']);
  const c=item('info',r(18,0,40,20));
  assert.deepEqual(inspect({items:[a,b]}),[]);
  assert.equal(inspect({items:[a,b,c]}).filter(i=>i.rule==='GEO-05').length,1);
  assert.equal(inspect({items:[{...a,hitBlocked:'info'}]})[0].rule,'HIT-BLOCKED');
});
