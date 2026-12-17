import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { generate,coverage,shortcode,WIDTHS } from './cases.mjs';
import { intersection,inspect,collect } from './oracle.mjs';
import { classifyGalleryState,compareGeometry,GEOMETRY_TOLERANCE } from './contracts.mjs';
import { movePointerToReveal,activateControlAtPoint } from './interactions.mjs';
import { RUN_LEVELS,selectRunLevel,selectShard,viewerPairKey } from './profiles.mjs';
import { aggregateIssues,buildRunSummary } from './reports.mjs';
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
test('browser oracle ignores collisions behind an ancestor overflow clip',()=>{
  const dom=new JSDOM('<div class="shell" style="overflow:hidden;height:100px"><div id="album" class="jzsa-album" data-mode="gallery" style="overflow:visible"><div class="jzsa-gallery-item" style="overflow:visible"><div class="jzsa-info-box jzsa-info-top-secondary">Top</div><div class="jzsa-info-box jzsa-info-bottom">Bottom</div></div></div></div>');
  const previous={document:globalThis.document,getComputedStyle:globalThis.getComputedStyle,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
  globalThis.document=dom.window.document;
  globalThis.getComputedStyle=dom.window.getComputedStyle.bind(dom.window);
  globalThis.innerWidth=800;globalThis.innerHeight=600;
  const bounds=(node,value)=>{node.getBoundingClientRect=()=>({x:value.left,y:value.top,left:value.left,top:value.top,right:value.right,bottom:value.bottom,width:value.right-value.left,height:value.bottom-value.top});};
  const shell=document.querySelector('.shell'),album=document.querySelector('#album'),tile=document.querySelector('.jzsa-gallery-item');
  bounds(shell,{left:0,top:0,right:320,bottom:100});
  bounds(album,{left:0,top:0,right:320,bottom:300});
  bounds(tile,{left:0,top:80,right:320,bottom:180});
  bounds(tile.children[0],{left:10,top:105,right:310,bottom:145});
  bounds(tile.children[1],{left:10,top:103,right:310,bottom:143});
  try {
    assert.deepEqual(collect(album).items,[]);
  } finally {
    globalThis.document=previous.document;globalThis.getComputedStyle=previous.getComputedStyle;
    globalThis.innerWidth=previous.innerWidth;globalThis.innerHeight=previous.innerHeight;dom.window.close();
  }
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
test('stress levels are deterministic, nested, balanced and preserve viewer parity pairs',()=>{
  const manifest=generate(20261216,1000,'quick');
  const smoke=selectRunLevel(manifest,'smoke');
  const focused=selectRunLevel(manifest,'focused');
  const broad=selectRunLevel(manifest,'broad');
  const full=selectRunLevel(manifest,'full');
  const ids=value=>new Set(value.cases.map(testCase=>testCase.id));
  const smokeIds=ids(smoke),focusedIds=ids(focused),broadIds=ids(broad),fullIds=ids(full);
  assert.deepEqual(RUN_LEVELS,{smoke:400,focused:1200,broad:3600,full:null});
  assert.deepEqual([...smokeIds],[...ids(selectRunLevel(manifest,'smoke'))]);
  assert.equal(smokeIds.size,400);assert.equal(focusedIds.size,1200);assert.equal(broadIds.size,3600);assert.equal(fullIds.size,7192);
  assert.ok([...smokeIds].every(id=>focusedIds.has(id)));
  assert.ok([...focusedIds].every(id=>broadIds.has(id)));
  assert.ok([...broadIds].every(id=>fullIds.has(id)));
  for(const key of ['style','mode','path'])assert.equal(new Set(smoke.cases.map(testCase=>testCase[key])).size,{style:4,mode:3,path:4}[key]);
  const pairs=new Map();
  for(const testCase of focused.cases){
    if(!['fullscreen','via-lightbox'].includes(testCase.path))continue;
    const key=viewerPairKey(testCase),pair=pairs.get(key)??new Set();pair.add(testCase.path);pairs.set(key,pair);
  }
  assert.ok([...pairs.values()].filter(pair=>pair.size===2).length>=252);
  for(let shard=1;shard<=8;shard++){
    const shardCases=selectShard(focused.cases,shard,8),shardIds=new Set(shardCases.map(testCase=>testCase.id));
    for(const [key,pairPaths] of pairs){
      if(pairPaths.size!==2)continue;
      const members=focused.cases.filter(testCase=>viewerPairKey(testCase)===key&&['fullscreen','via-lightbox'].includes(testCase.path));
      assert.equal(members.length,2);
      const shardMembers=members.filter(testCase=>shardIds.has(testCase.id)).length;
      assert.ok(shardMembers===0||shardMembers===2);
    }
  }
});
test('run report distinguishes finding occurrences, affected cases and runner errors',()=>{
  const rows=[
    {id:'a',group:'g1',status:'issues',issues:[{rule:'GEO-05',phase:'inline'},{rule:'GEO-05',phase:'lightbox'}],degradations:[]},
    {id:'b',group:'g1',status:'issues',issues:[{rule:'GEO-05',phase:'inline'}],degradations:[]},
    {id:'c',group:'g2',status:'clean',issues:[],degradations:[]},
    {id:'d',group:'g2',status:'error',issues:[],degradations:[]},
  ];
  const findings=aggregateIssues(rows);
  assert.equal(findings.issueOccurrences,3);
  assert.equal(findings.scenariosWithFindings,2);
  assert.deepEqual(findings.byRule['GEO-05'],{occurrences:3,scenarios:2});
  const report=buildRunSummary({status:'complete',level:'smoke',startedAt:'start',finishedAt:'finish',elapsedMs:8000,
    expectedCases:4,recordedCases:rows,plannedCases:rows,runnerErrors:0,coverage:{coveredTargetedPairs:4},metadata:{runnerVersion:4}});
  assert.equal(report.casesPerSecond,0.5);
  assert.equal(report.candidateCases,2);
  assert.equal(report.degradedCases,0);
  assert.equal(report.degradations,0);
  assert.equal(report.errors,1);
  assert.equal(report.caseErrors,1);
  assert.equal(report.runnerErrors,0);
  assert.equal(report.groups.g1.expected,2);
  assert.equal(report.findings.byRule['GEO-05'].scenarios,2);
});
test('intentional PDL suppressions are reported separately from defects',()=>{
  const rows=[{id:'degraded',group:'g',status:'degraded',issues:[],degradations:[
    {phase:'inline-revealed',rule:'PDL-SUPPRESSED',role:'download',surface:'root'},
    {phase:'inline-revealed',rule:'PDL-SUPPRESSED',role:'top',surface:'root'},
  ]}];
  const report=buildRunSummary({status:'complete',level:'smoke',startedAt:'start',finishedAt:'finish',elapsedMs:1000,
    expectedCases:1,recordedCases:rows,plannedCases:rows,runnerErrors:0,coverage:{coveredTargetedPairs:0},metadata:{runnerVersion:4}});
  assert.equal(report.clean,0);
  assert.equal(report.degradedCases,1);
  assert.equal(report.degradations,2);
  assert.equal(report.candidateCases,0);
  assert.equal(report.issues,0);
});
test('comparison rejects mismatched environments and inconsistent run summaries',()=>{
  const dir=mkdtempSync(join(tmpdir(),'jzsa-layout-compare-'));
  const runner=resolve('tests/layout-stress/run.mjs');
  const makeRun=(environment='same',summaryOverride={},reverseEnvironment=false)=>{
    const env=reverseEnvironment?{php:'same',wordpress:environment}:{wordpress:environment,php:'same'};
    const header={type:'header',version:1,runnerVersion:4,level:'smoke',sourceManifestHash:'source',manifestHash:'manifest',commit:'commit',browser:'chromium',browserVersion:'1',expected:1,environment:env,runnerConfig:{caseIsolation:'one-page-and-context-per-case'}};
    const row={type:'case',id:'case-1',status:'clean',issues:[],degradations:[],snapshots:[],case:{id:'case-1',group:'g',path:'inline'}};
    const summary={type:'summary',schemaVersion:1,status:'complete',expected:1,recorded:1,cases:1,issues:0,errors:0,runnerErrors:0,caseErrors:0,clean:1,degradedCases:0,degradations:0,elapsedMs:1000,findings:{issueOccurrences:0,scenariosWithFindings:0,byRule:{},byPhase:{}},...summaryOverride};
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
