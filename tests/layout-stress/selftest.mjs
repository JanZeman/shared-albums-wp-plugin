import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { generate,coverage,shortcode,WIDTHS } from './cases.mjs';
import { intersection,inspect } from './oracle.mjs';
import { classifyGalleryState,compareGeometry,GEOMETRY_TOLERANCE } from './contracts.mjs';
import { movePointerToReveal,activateControlAtPoint } from './interactions.mjs';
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
test('gallery initialization distinguishes SUT findings from missing fixtures',()=>{
  assert.equal(classifyGalleryState({wrapperFound:false,rootFound:false}).kind,'runner-error');
  assert.deepEqual(classifyGalleryState({wrapperFound:true,rootFound:false}),{kind:'sut-issue',rule:'SHORTCODE_NOT_RENDERED'});
  assert.deepEqual(classifyGalleryState({wrapperFound:true,rootFound:true,loading:true}),{kind:'sut-issue',rule:'SUT_INIT_INCOMPLETE'});
  assert.deepEqual(classifyGalleryState({wrapperFound:true,rootFound:true,loading:false,rootRect:{width:384,height:0},slideCount:0}),{kind:'sut-issue',rule:'ZERO_SIZE_ROOT'});
  assert.deepEqual(classifyGalleryState({wrapperFound:true,rootFound:true,loading:false,rootRect:{width:384,height:240},slideCount:0}),{kind:'sut-issue',rule:'SUT_EMPTY_GALLERY'});
  assert.deepEqual(classifyGalleryState({wrapperFound:true,rootFound:true,loading:false,rootRect:{width:384,height:240},slideCount:8}),{kind:'ready'});
});
test('geometry comparison tolerates subpixel noise and reports real movement',()=>{
  const row=left=>({snapshots:[{phase:'inline',root:{left:10,top:20,right:410,bottom:320},items:[{id:'root:next',raw:{left:350+left,top:250,right:390+left,bottom:290}}]}]});
  assert.equal(compareGeometry(row(0),row(GEOMETRY_TOLERANCE-0.01)).changed,false);
  const moved=compareGeometry(row(0),row(2));
  assert.equal(moved.changed,true);
  assert.equal(moved.changedElements,1);
  assert.equal(moved.maxDelta,2);
  assert.equal(compareGeometry(row(0),{snapshots:[]}).changes[0].kind,'removed');
});
test('touch-capable reveal moves the pointer while control activation uses touch',async()=>{
  const calls=[];
  const page={
    mouse:{move:async(x,y)=>calls.push(['move',x,y])},
    touchscreen:{tap:async(x,y)=>calls.push(['tap',x,y])},
  };
  await movePointerToReveal(page,{x:12,y:34});
  assert.deepEqual(calls,[['move',12,34]]);
  const locator={boundingBox:async()=>({x:10,y:20,width:40,height:30})};
  assert.equal(await activateControlAtPoint(page,locator,true),true);
  assert.deepEqual(calls,[['move',12,34],['tap',30,35]]);
  assert.equal(await activateControlAtPoint(page,{boundingBox:async()=>null},true),false);
  let clicked=false;
  assert.equal(await activateControlAtPoint(page,{click:async options=>{clicked=options.timeout===10000;}},false),true);
  assert.equal(clicked,true);
});
test('comparison rejects mismatched environments and inconsistent run summaries',()=>{
  const dir=mkdtempSync(join(tmpdir(),'jzsa-layout-compare-'));
  const runner=resolve('tests/layout-stress/run.mjs');
  const makeRun=(environment='same',summaryOverride={},reverseEnvironment=false)=>{
    const env=reverseEnvironment?{php:'same',wordpress:environment}:{wordpress:environment,php:'same'};
    const header={type:'header',version:1,runnerVersion:2,manifestHash:'manifest',commit:'commit',browser:'chromium',browserVersion:'1',expected:1,environment:env,runnerConfig:{caseIsolation:'one-page-and-context-per-case'}};
    const row={type:'case',id:'case-1',status:'clean',issues:[],snapshots:[],case:{id:'case-1',group:'g',path:'inline'}};
    const summary={type:'summary',cases:1,issues:0,errors:0,clean:1,...summaryOverride};
    return [header,row,summary].map(value=>JSON.stringify(value)).join('\n')+'\n';
  };
  const baseline=join(dir,'baseline.jsonl'),candidate=join(dir,'candidate.jsonl'),out=join(dir,'comparison.json');
  const compare=()=>execFileSync(process.execPath,[runner,'compare','--baseline',baseline,'--candidate',candidate,'--out',out],{stdio:'pipe'});
  try{
    writeFileSync(baseline,makeRun());writeFileSync(candidate,makeRun('same',{},true));
    assert.doesNotThrow(compare);
    writeFileSync(candidate,makeRun('different'));
    assert.throws(compare,/Incomparable environment/);
    writeFileSync(candidate,makeRun('same',{clean:0}));
    assert.throws(compare,/Run summary does not match case records/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
