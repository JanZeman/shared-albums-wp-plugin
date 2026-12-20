import { readFileSync,writeFileSync,mkdirSync,appendFileSync } from 'node:fs';
import { createHash,randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve,dirname } from 'node:path';
import { generate,coverage,shortcode,ALBUM,VERSION } from './cases.mjs';
import { collect,inspect } from './oracle.mjs';
import { classifyGalleryState,compareGeometry } from './contracts.mjs';
import { movePointerToReveal,activateControlAtPoint } from './interactions.mjs';
import { RUN_LEVELS,selectRunLevel,selectShard } from './profiles.mjs';
import { buildRunSummary } from './reports.mjs';

const args=process.argv.slice(2), command=args.shift();
function option(name, fallback) { const i=args.indexOf('--'+name); return i<0?fallback:args[i+1]; }
function numeric(name, fallback) { const n=Number(option(name,fallback)); if(!Number.isSafeInteger(n)||n<0) throw Error(`Invalid --${name}`);return n; }
function write(path,data){mkdirSync(dirname(resolve(path)),{recursive:true});writeFileSync(path,data);}
const digest = value => createHash('sha256').update(value).digest('hex');
if(command==='generate') {
  const m=generate(numeric('seed',20261216),numeric('random',10000),option('profile','deep'));
  const path=option('out','layout-stress-manifest.json');write(path,JSON.stringify(m,null,2));
  console.log(JSON.stringify({path,cases:m.cases.length,coverage:coverage(m)},null,2));
} else if(command==='run') {
  await run();
} else if(command==='compare') {
  compare();
} else { throw Error('Use generate, run or compare; see tests/layout-stress/README.md'); }

async function run() {
  if(process.env.JZSA_LAYOUT_STRESS_ALLOW_FIXTURES!=='1') throw Error('Explicit disposable local test database opt-in is required.');
  const manifestPath=option('manifest','layout-stress-manifest.json');const raw=readFileSync(manifestPath,'utf8'),manifest=JSON.parse(raw);
  if(manifest.version!==VERSION||!Array.isArray(manifest.cases)) throw Error('Manifest version mismatch');
  const level=option('level',null);
  if(!level||!Object.hasOwn(RUN_LEVELS,level))throw Error(`Use --level ${Object.keys(RUN_LEVELS).join('|')}`);
  const startedAt=new Date().toISOString(),startedMonotonic=process.hrtime.bigint();
  const sourceManifestHash=digest(raw),levelManifest=selectRunLevel(manifest,level);
  const browserName=option('browser','chromium');
  if(!['chromium','firefox','webkit'].includes(browserName)) throw Error('Invalid browser');
  const shard=option('shard','1/1').split('/').map(Number);
  if(shard.length!==2||!shard.every(Number.isSafeInteger)||shard[0]<1||shard[0]>shard[1])throw Error('Use --shard N/M');
  const baseURL=process.env.PLAYWRIGHT_BASE_URL??'http://127.0.0.1:8080';
  const base=new URL(baseURL);
  if(!['localhost','127.0.0.1','[::1]'].includes(base.hostname))throw Error('Only local disposable WordPress targets are supported');
  const wanted=option('case',null);
  let cases=selectShard(levelManifest.cases,shard[0],shard[1]).filter(c=>!wanted||c.id===wanted);
  if(args.includes('--pilot')){
    const representatives=new Map();
    for(const c of cases){const key=[c.style,c.mode,c.path].join(':');if(!representatives.has(key))representatives.set(key,c);}
    cases=[...representatives.values()];
  }
  const limit=numeric('limit',0);if(limit)cases=cases.slice(0,limit);if(!cases.length)throw Error('No matching cases');
  const out=option('out',`layout-stress-${browserName}-${shard.join('-')}.jsonl`);
  const screenshotDir=option('screenshots',out.replace(/\.jsonl$/,'')+'-screenshots');
  const maxScreens=numeric('max-screenshots',30);let screenshots=0;
  const batches=cases.map(c=>({slug:'jzsa-layout-stress-'+digest(c.id).slice(0,16),cases:[c],content:`<div id="ls-${c.id}">\n${shortcode(c)}\n</div>`}));
  // Dedicated fixture script, existing Docker convention, no production PHP changes.
  const container=process.env.JZSA_E2E_WP_CONTAINER;
  const wpRoot=process.env.WP_ROOT??'/var/www/html';
  const script=process.env.JZSA_LAYOUT_STRESS_SEED_SCRIPT??`${wpRoot}/wp-content/plugins/janzeman-shared-albums-for-google-photos/tests/layout-stress/seed.php`;
  const dockerArgs=container?['exec','-i']:['compose','exec','-T'];
  dockerArgs.push('-e','JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1','-e',`WP_ROOT=${wpRoot}`,container??process.env.JZSA_E2E_WP_SERVICE??'wordpress','php',script);
  const playwright=await import('@playwright/test');
  const runToken=randomBytes(16).toString('hex');
  const fixtureCall=payload=>execFileSync('docker',dockerArgs,{input:JSON.stringify(payload),encoding:'utf8',stdio:['pipe','pipe','inherit'],maxBuffer:32*1024*1024});
  let fixture;
  try{
    fixture=JSON.parse(fixtureCall({action:'seed',run_token:runToken,album:ALBUM,pages:batches.map(({slug,content})=>({slug,content}))}));
    if(!fixture.environment||fixture.seeded_pages!==cases.length)throw Error('Fixture seeder returned incomplete environment data');
  }catch(error){try{fixtureCall({action:'release',run_token:runToken});}catch{}throw error;}
  let commit='unknown';try{commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{}
  let browser=null;
  const manifestHash=digest(JSON.stringify({version:VERSION,sourceManifestHash,level,shard,wanted,pilot:args.includes('--pilot'),caseIds:cases.map(testCase=>testCase.id)}));
  const startedMonotonicMs=Number(startedMonotonic)/1e6;
  const header={type:'header',version:VERSION,runnerVersion:11,level,sourceManifestHash,manifestHash,startedAt,commit,browser:browserName,shard,expected:cases.length,runToken,environment:fixture.environment,runnerConfig:{caseIsolation:'one-page-and-context-per-case',actionTimeoutMs:10000,geometryTolerance:0.75,touchReveal:'synthetic-touch-or-pointer-events-without-click',touchActivation:'touchscreen-tap',progressiveDegradation:'separate-expected-suppressions'}};
  write(out,'');
  const record=row=>appendFileSync(out,JSON.stringify(row)+'\n');
  const summary={cases:0,issues:0,errors:0,clean:0};
  let runError=null,releaseError=null;
  let interruptedBy=null;
  const interrupt=signal=>{interruptedBy??=signal;};
  process.on('SIGINT',interrupt);
  process.on('SIGTERM',interrupt);
  let lastHeartbeat=Date.now();
  try {
    browser=await playwright[browserName].launch({headless:true});
    header.browserVersion=browser.version();write(out,JSON.stringify(header)+'\n');
    for(let index=0;index<batches.length;index++){
      if(interruptedBy)break;
      const batch=batches[index],c=batch.cases[0], [width,height]=c.screen, touch=c.pointer==='touch';
      const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,locale:'en-US',reducedMotion:'reduce'});
      const row={type:'case',id:c.id,group:c.group,case:c,status:'clean',issues:[],degradations:[],interactions:[],snapshots:[]};
      let page=null,stage='context';
      try {
        // A fresh page and context per case prevent galleries, storage, and
        // viewer state from neighboring cases from changing this observation.
        await context.route('**/*',async route=>{
          const u=new URL(route.request().url());
          if(u.origin===base.origin) return route.continue();
          const match=u.hostname==='lh3.googleusercontent.com'&&u.pathname.match(/\/jzsa-layout-stress-(\d+)/);
          if(match){const [w,h]=[[1200,800],[800,1200],[1000,1000],[1600,900]][Number(match[1])%4];return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8b9baf"/></svg>`});}
          return route.abort();
        });
        page=await context.newPage();page.setDefaultTimeout(10000);
        if(process.env.JZSA_LAYOUT_STRESS_CAPTURE_PLAN==='1')await page.addInitScript(()=>{
          const Native=window.IntersectionObserver;if(!Native)return;
          (window).__jzsaIntersectionLog=[];
          window.IntersectionObserver=class extends Native{
            constructor(callback,options){super((entries,observer)=>{
              entries.forEach(entry=>{
                const tile=entry.target.closest?.('.jzsa-gallery-item,.swiper-slide');
                if(!tile)return;
                const album=tile.closest('.jzsa-album');
                (window).__jzsaIntersectionLog.push({tileClass:tile.className,index:album?[...album.querySelectorAll('.jzsa-gallery-item,.swiper-slide')].indexOf(tile):-1,
                  intersecting:entry.isIntersecting,ratio:entry.intersectionRatio,rect:{x:entry.boundingClientRect.x,y:entry.boundingClientRect.y,width:entry.boundingClientRect.width,height:entry.boundingClientRect.height},viewport:{width:innerWidth,height:innerHeight,scrollY}});
              });
              callback(entries,observer);
            },options);}
          };
        });
        const clientErrors=[];page.on('pageerror',error=>clientErrors.push(error.message));
        stage='navigation';
        const response=await page.goto(`${baseURL}/?pagename=${batch.slug}`,{waitUntil:'domcontentloaded',timeout:30000});
        if(!response||response.status()>=400)throw Error(`Fixture page returned HTTP ${response?.status()??'no response'}`);
        const wrapper=page.locator(`#ls-${c.id}`);
        stage='fixture';await wrapper.waitFor({state:'attached',timeout:10000});
        const root=wrapper.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').first();
        const rootFound=await root.count()>0;
        if(rootFound){
          await wrapper.evaluate(el=>el.scrollIntoView({block:'start',inline:'nearest'}));
          try{await page.waitForFunction(id=>{const el=document.querySelector(`#ls-${id} .jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)`);return !el||!el.classList.contains('jzsa-loader-pending');},c.id,{timeout:10000});}
          catch(error){if(error.name!=='TimeoutError')throw error;}
          // Loader completion can precede the next responsive Swiper/image layout.
          // Measure only after fonts, two animation frames and a short settle window.
          await settle(page);
        }
        stage='initialization';
        const state=await wrapper.evaluate(el=>{
          const root=el.querySelector('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)');
          if(!root)return {wrapperFound:true,rootFound:false};
          const r=root.getBoundingClientRect(),style=getComputedStyle(root);let photoCount=0;
          try{photoCount=JSON.parse(root.getAttribute('data-all-photos')||'[]').length;}catch{}
          return {wrapperFound:true,rootFound:true,loading:root.classList.contains('jzsa-loader-pending'),rootRect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height},
            inlineStyle:root.getAttribute('style'),computed:{display:style.display,position:style.position,width:style.width,height:style.height,minHeight:style.minHeight,maxHeight:style.maxHeight},
            slideCount:root.querySelectorAll('.swiper-slide,.jzsa-gallery-item').length,photoCount,className:root.className};
        });
        const readiness=classifyGalleryState(state);
        if(readiness.kind==='runner-error')throw Error(readiness.rule);
        if(clientErrors.length)row.issues.push({phase:'initialization',rule:'CLIENT-JS-ERROR',details:clientErrors});
        if(readiness.kind==='sut-issue'){
          row.issues.push({phase:'initialization',rule:readiness.rule,details:state});
          row.snapshots.push({phase:'initialization',root:state.rootRect??{left:0,top:0,right:0,bottom:0},items:[]});
        }else{
          await root.scrollIntoViewIfNeeded();
          if(!touch)await page.mouse.move(1,1);
          await capture(page,root,'inline-rest',row);
          if(!await reveal(page,root,touch))row.issues.push({phase:'inline-revealed',rule:'REVEAL-POINT-MISSING'});
          await capture(page,root,'inline-revealed',row);
          if(c.mode!=='slider'){
            const tiles=root.locator(c.mode==='gallery'?'.jzsa-gallery-item':'.swiper-slide');
            const visible=await tiles.evaluateAll(nodes=>nodes.map((n,i)=>({i,r:n.getBoundingClientRect(),a:(n.closest('.jzsa-album')||n).getBoundingClientRect()})).filter(({r,a})=>r.width>0&&r.height>0&&r.right>Math.max(0,a.left)&&r.left<Math.min(innerWidth,a.right)&&r.bottom>Math.max(0,a.top)&&r.top<Math.min(innerHeight,a.bottom)).map(v=>v.i));
            for(const i of [...new Set([visible[0],visible[Math.floor(visible.length/2)],visible.at(-1)].filter(x=>x!==undefined))]){
              if(!await reveal(page,tiles.nth(i),touch))row.issues.push({phase:`tile-${i}-revealed`,rule:'REVEAL-POINT-MISSING'});
              await capture(page,root,`tile-${i}-revealed`,row);
            }
          }
          if(c.path!=='inline'){
            const expand=(kind,scope,viewer=false)=>{
              if(viewer)return scope.locator(`:scope > .swiper-button-${kind}`).filter({visible:true}).first();
              const surface=c.mode==='gallery'?scope.locator('.jzsa-gallery-item').first():
                c.mode==='carousel'?scope.locator('.swiper-slide-active').first():scope;
              return surface.locator(`.swiper-button-${kind}`).filter({visible:true}).first();
            };
            if(c.mode!=='slider'&&!await reveal(page,root.locator(c.mode==='gallery'?'.jzsa-gallery-item':'.swiper-slide-active').first(),touch))row.issues.push({phase:'inline-revealed',rule:'REVEAL-POINT-MISSING'});
            if(c.path==='lightbox'||c.path==='via-lightbox'){
              if(await clickControl(page,expand('lightbox',root),row,'inline-revealed','lightbox',touch)){
                const lb=page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
                if(await waitVisible(lb,row,'lightbox','LIGHTBOX-TRANSITION-NOT-OBSERVED')){
                  if(!await reveal(page,lb))row.issues.push({phase:'lightbox',rule:'REVEAL-POINT-MISSING'});
                  await capture(page,lb,'lightbox',row);
                  if(c.path==='via-lightbox'&&await clickControl(page,expand('fullscreen',lb,true),row,'lightbox','fullscreen',touch)){
                    const fs=fullscreenRoot(page);
                    if(await waitVisible(fs,row,'fullscreen','FULLSCREEN-TRANSITION-NOT-OBSERVED')){
                      if(!await reveal(page,fs))row.issues.push({phase:'fullscreen',rule:'REVEAL-POINT-MISSING'});
                      await capture(page,fs,'fullscreen',row);
                    }
                  }
                }
              }
            }else if(await clickControl(page,expand('fullscreen',root),row,'inline-revealed','fullscreen',touch)){
              const fs=fullscreenRoot(page);
              if(await waitVisible(fs,row,'fullscreen','FULLSCREEN-TRANSITION-NOT-OBSERVED')){
                if(!await reveal(page,fs))row.issues.push({phase:'fullscreen',rule:'REVEAL-POINT-MISSING'});
                await capture(page,fs,'fullscreen',row);
              }
            }
          }
        }
      }catch(error){row.status='error';row.errorStage=stage;row.error=String(error);}
      if(row.status!=='error')row.status=row.issues.length?'issues':row.degradations.length?'degraded':'clean';
      if(row.status!=='clean'&&screenshots<maxScreens&&page){mkdirSync(screenshotDir,{recursive:true});const file=resolve(screenshotDir,`${c.id}.png`);try{await page.screenshot({path:file,timeout:10000});row.screenshot=file;screenshots++;}catch{}}
      try{await context.close();}catch(error){row.status='error';row.errorStage='cleanup';row.error=String(error);}
      record(row);summary.cases++;summary.issues+=row.issues.length;if(row.status==='error')summary.errors++;if(row.status==='clean')summary.clean++;
      if(summary.cases%25===0)console.log(`${summary.cases}/${cases.length}`,summary);
      if(Date.now()-lastHeartbeat>=5*60*1000){
        const heartbeat=JSON.parse(fixtureCall({action:'heartbeat',run_token:runToken}));
        if(heartbeat.heartbeat!==true)throw Error('Fixture database lock heartbeat was not confirmed');
        lastHeartbeat=Date.now();
      }
      if(interruptedBy)break;
    }
  }catch(error){runError=String(error);summary.errors++;}
  finally{
    if(browser){try{await browser.close();}catch(error){summary.errors++;runError??=`Browser cleanup failed: ${error}`;}}
    try{fixtureCall({action:'release',run_token:runToken});}catch(error){releaseError=String(error);summary.errors++;}
    process.off('SIGINT',interrupt);
    process.off('SIGTERM',interrupt);
  }
  if(runError)record({type:'run-error',error:runError});
  if(releaseError)record({type:'run-lock-release-error',error:releaseError});
  const casesRecorded=readFileSync(out,'utf8').trim().split('\n').slice(1).map(line=>JSON.parse(line)).filter(row=>row.type==='case');
  const caseErrorCount=casesRecorded.filter(row=>row.status==='error').length;
  const finishedAt=new Date().toISOString();
  const elapsedMs=Math.round(Number(process.hrtime.bigint())/1e6-startedMonotonicMs);
  const status=interruptedBy?'interrupted':runError||releaseError?'failed':'complete';
  const report=buildRunSummary({
    status,level,startedAt,finishedAt,elapsedMs,expectedCases:cases.length,recordedCases:casesRecorded,
    plannedCases:cases,runnerErrors:summary.errors-caseErrorCount,coverage:coverage({...manifest,cases}),
      metadata:{runnerVersion:header.runnerVersion,manifestHash:header.manifestHash,sourceManifestHash,
      commit,browser:browserName,browserVersion:header.browserVersion,shard,environment:fixture.environment,
      runnerConfig:header.runnerConfig},
    runError,releaseError,interruptedBy,
  });
  const summaryPath=out.replace(/\.jsonl$/,'')+'.summary.json';
  record(report);write(summaryPath,JSON.stringify(report,null,2));
  console.log(JSON.stringify({out,summary:summaryPath,...report},null,2));
  // Diagnostic benchmark: report everything instead of aborting at first defect.
  // Infrastructure failures remain nonzero. Existing layout defects are data.
  if(interruptedBy)process.exitCode=interruptedBy==='SIGINT'?130:143;
  else if(summary.errors)process.exitCode=2;
}

async function settle(page){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});await page.waitForTimeout(180);}
async function reveal(page,locator,touch=false){
  await locator.scrollIntoViewIfNeeded({timeout:5000});
  // Scrolling a partly visible slide into view also scrolls the overflow-hidden album, which a
  // visitor cannot do; Swiper resets it the same way when keyboard focus reaches such a slide.
  await locator.evaluate(el=>{const album=el.closest('.jzsa-album');if(album){album.scrollLeft=0;album.scrollTop=0;}});
  if(touch&&await locator.evaluate(el=>el.matches('.jzsa-album.jzsa-gallery-album')))return true;
  const point=await locator.evaluate(el=>{
    const media=[...el.querySelectorAll('img.jzsa-gallery-thumb,img.jzsa-progressive-image,video')].find(node=>{
      const bounds=node.getBoundingClientRect(),style=getComputedStyle(node);
      return bounds.width>1&&bounds.height>1&&style.display!=='none'&&style.visibility!=='hidden'&&Number(style.opacity)>.05;
    });
    const own=el.getBoundingClientRect(),album=el.closest('.jzsa-album'),frame=album&&album!==el?album.getBoundingClientRect():own;
    const host={left:Math.max(own.left,frame.left),top:Math.max(own.top,frame.top),right:Math.min(own.right,frame.right),bottom:Math.min(own.bottom,frame.bottom)};
    host.width=host.right-host.left;host.height=host.bottom-host.top;
    const bounds=(media||el).getBoundingClientRect();
    const clipped={left:Math.max(host.left,bounds.left),top:Math.max(host.top,bounds.top),right:Math.min(host.right,bounds.right),bottom:Math.min(host.bottom,bounds.bottom)};
    clipped.width=clipped.right-clipped.left;clipped.height=clipped.bottom-clipped.top;
    const r=clipped.right-clipped.left>1&&clipped.bottom-clipped.top>1?clipped:host;
    const fractions=[[.5,.5],[.5,.8],[.8,.5],[.2,.5],[.5,.2],[.8,.8],[.2,.8],[.8,.2],[.2,.2],[.5,.95],[.95,.5],[.05,.5],
      [.35,.35],[.65,.35],[.35,.65],[.65,.65],[.5,.4],[.5,.6]];
    for(const [fx,fy] of fractions){
      const x=r.left+r.width*fx,y=r.top+r.height*fy,hit=document.elementFromPoint(x,y);
      if(!hit||!el.contains(hit))continue;
      if(hit.closest('button,a,[role="button"],.swiper-button-prev,.swiper-button-next,.swiper-button-lightbox,.swiper-button-fullscreen,.swiper-button-external-link,.swiper-button-download'))continue;
      return{x,y};
    }
    return null;
  });
  if(!point)return false;
  if(touch){
    const galleryItem=await locator.evaluate(el=>el.matches('.jzsa-gallery-item'));
    if(galleryItem){
      // Gallery thumbnails reveal their controls after a deliberate short
      // touch gesture; a stationary tap is not the same interaction.
      // Exercise the plugin's real touchstart/touchmove/touchend listeners
      // without synthesizing a browser click that would open the thumbnail.
      await locator.evaluate((el,point)=>{
        const target=document.elementFromPoint(point.x,point.y)||el;
        const makeTouch=(x,y)=>new Touch({identifier:1,target,clientX:x,clientY:y,
          screenX:x,screenY:y,pageX:x,pageY:y,force:1,radiusX:1,radiusY:1});
        const start=makeTouch(point.x,point.y);
        target.dispatchEvent(new TouchEvent('touchstart',{touches:[start],targetTouches:[start],changedTouches:[start],bubbles:true,cancelable:true}));
        const moved=makeTouch(point.x+12,point.y);
        target.dispatchEvent(new TouchEvent('touchmove',{touches:[moved],targetTouches:[moved],changedTouches:[moved],bubbles:true,cancelable:true}));
        target.dispatchEvent(new TouchEvent('touchend',{touches:[],targetTouches:[],changedTouches:[moved],bubbles:true,cancelable:true}));
      },point);
    }else{
      // Reveal inline slider/carousel controls without performing the actual
      // tap action, which can open the Lightbox and detach the inline root.
      await locator.evaluate((el,point)=>{
        const target=document.elementFromPoint(point.x,point.y)||el;
        if(window.PointerEvent){
          const init={bubbles:true,cancelable:true,pointerId:91,pointerType:'touch',isPrimary:true,
            clientX:point.x,clientY:point.y,screenX:point.x,screenY:point.y,button:0};
          target.dispatchEvent(new PointerEvent('pointerdown',{...init,buttons:1}));
          target.dispatchEvent(new PointerEvent('pointerup',{...init,buttons:0}));
          return;
        }
        const touch=new Touch({identifier:91,target,clientX:point.x,clientY:point.y,
          screenX:point.x,screenY:point.y,pageX:point.x,pageY:point.y,force:1,radiusX:1,radiusY:1});
        target.dispatchEvent(new TouchEvent('touchstart',{touches:[touch],targetTouches:[touch],changedTouches:[touch],bubbles:true,cancelable:true}));
        target.dispatchEvent(new TouchEvent('touchend',{touches:[],targetTouches:[],changedTouches:[touch],bubbles:true,cancelable:true}));
      },point);
    }
    await settle(page);
  }else{
    await movePointerToReveal(page,point);
  }
  return true;
}
async function waitVisible(locator,row,phase,rule){
  try{await locator.waitFor({state:'visible',timeout:10000});return true;}
  catch(error){if(error.name==='TimeoutError'){row.issues.push({phase,rule});return false;}throw error;}
}
async function clickControl(page,locator,row,phase,role,touch=false){
  const controlCount=await locator.count();
  const controlVisible=controlCount?await locator.isVisible():false;
  if(!controlCount||!controlVisible){
    if(row.degradations.some(item=>item.phase===phase&&item.rule==='PDL-SUPPRESSED'&&item.role===role))return false;
    row.issues.push({phase,rule:'CONTROL-NOT-ACTIONABLE',a:role,details:{count:controlCount,visible:controlVisible,locator:locator.toString()}});return false;
  }
  const surface=locator.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," swiper-slide ") or contains(concat(" ",normalize-space(@class)," ")," jzsa-gallery-item ")][1]');
  if(await surface.count()){
    // Reveal per-tile controls on their actual surface before measuring the
    // hit target; opacity-zero controls intentionally ignore pointer events.
    await reveal(page,surface,touch);
    await settle(page);
  }
  const availability=await locator.evaluate(el=>{
    const style=getComputedStyle(el);
    return {visible:style.visibility!=='hidden'&&style.display!=='none'&&Number(style.opacity)>0.05&&style.pointerEvents!=='none',
      opacity:style.opacity,pointerEvents:style.pointerEvents};
  });
  if(!availability.visible){
    row.interactions.push({phase,role,outcome:'not-revealed',opacity:availability.opacity,pointerEvents:availability.pointerEvents});
    return false;
  }
  const blocker=()=>locator.evaluate(el=>{
    const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    const controlRect={x:r.x,y:r.y,width:r.width,height:r.height};
    const hitPoint={x:r.left+r.width/2,y:r.top+r.height/2,scrollX,scrollY,viewport:{width:innerWidth,height:innerHeight}};
    const control=getComputedStyle(el);
    if(!hit||hit===el||el.contains(hit))return null;
    const owner=hit.closest('button,a,[role="button"]')||hit;
    const classes=[...owner.classList].slice(0,4).join('.');
    const blocked=getComputedStyle(owner);
    const br=owner.getBoundingClientRect();
    const tile=el.closest('.swiper-slide');
    const heading=document.querySelector('h1.wp-block-post-title'),headingStyle=heading&&getComputedStyle(heading),headingRect=heading?.getBoundingClientRect();
    return {name:`${owner.tagName.toLowerCase()}${classes?'.'+classes:''}`,
      hitPoint,heading:headingRect&&{rect:{x:headingRect.x,y:headingRect.y,width:headingRect.width,height:headingRect.height},position:headingStyle.position,top:headingStyle.top,zIndex:headingStyle.zIndex},
      controlRect,blockerRect:{x:br.x,y:br.y,width:br.width,height:br.height},
      controlStyle:{pointerEvents:control.pointerEvents,opacity:control.opacity,zIndex:control.zIndex,position:control.position},
      blockedStyle:{pointerEvents:blocked.pointerEvents,opacity:blocked.opacity,zIndex:blocked.zIndex,position:blocked.position},
      hover:{tile:!!tile&&tile.matches(':hover'),control:el.matches(':hover'),media:matchMedia('(hover: hover) and (pointer: fine)').matches,
        tileClass:tile?tile.className:'',albumClass:el.closest('.jzsa-album')?.className||'',path:[...document.querySelectorAll(':hover')].map(node=>
          `${node.tagName.toLowerCase()}${typeof node.className==='string'&&node.className?'.'+node.className.trim().split(/\\s+/).slice(0,3).join('.'):''}`).slice(-8)}};
  });
  let blockedBy;
  if(!touch)try { blockedBy=await blocker(); } catch { blockedBy=null; }
  try {
    // Let Playwright perform its real actionability hit test before classifying
    // a centre-point sample as blocked. Touch contexts use the real touchscreen
    // tap below because a mouse trial does not represent their input path.
    if(!touch)await locator.click({trial:true,timeout:10000});
  } catch(error) {
    if(blockedBy||String(error).includes('intercepts pointer events')){
      row.issues.push({phase,rule:'HIT-BLOCKED',a:role,by:blockedBy?.name??'pointer-intercept',hitPoint:blockedBy?.hitPoint,controlRect:blockedBy?.controlRect,blockerRect:blockedBy?.blockerRect,controlStyle:blockedBy?.controlStyle,blockedStyle:blockedBy?.blockedStyle,hover:blockedBy?.hover});return false;
    }
    if(error.name==='TimeoutError'){row.issues.push({phase,rule:'CONTROL-ACTION-TIMEOUT',a:role});return false;}
    throw error;
  }
  try {
    const activated=await activateControlAtPoint(page,locator,touch);
    if(!activated)row.issues.push({phase,rule:'CONTROL-NOT-ACTIONABLE',a:role});
    return activated;
  }
  catch(error){
    if(String(error).includes('intercepts pointer events')){
      row.issues.push({phase,rule:'HIT-BLOCKED',a:role,by:'pointer-intercept'});return false;
    }
    if(error.name==='TimeoutError'){
      row.issues.push({phase,rule:'CONTROL-ACTION-TIMEOUT',a:role});return false;
    }
    throw error;
  }
}
function fullscreenRoot(page){return page.locator('.jzsa-album.jzsa-is-fullscreen,.jzsa-album.jzsa-pseudo-fullscreen').first();}
async function capture(page,root,phase,row){
  await settle(page);const snapshot=await root.evaluate(collect);
  if(snapshot.root.right<=snapshot.root.left||snapshot.root.bottom<=snapshot.root.top){row.issues.push({phase,rule:'ZERO-SIZE-ROOT'});row.snapshots.push({phase,...snapshot});return;}
  const roles=new Set(snapshot.items.map(x=>x.role));
  const suppressedRoles=new Set((snapshot.suppressed??[]).map(x=>x.role));
  for(const item of snapshot.suppressed??[])row.degradations.push({phase,rule:'PDL-SUPPRESSED',role:item.role,surface:item.surface});
  if(phase==='lightbox'&&!roles.has('close'))row.issues.push({phase,rule:'VIEW-02-MISSING-CLOSE'});
  // PDL suppression is an expected outcome. Keep it separate from defects, and
  // report a missing expected control only if it was not hidden by the adapter.
  const c=row.case, viewer=['lightbox','fullscreen'].includes(phase);
  if(phase==='inline-revealed'&&c.mode==='slider'||viewer){
    const expected=[];
    if(c.actions&1)expected.push(['open']);if(c.actions&2)expected.push(['download']);
    const navigation=phase==='lightbox'&&c.viewerOverride==='different'?!c.navigation:c.navigation;
    if(navigation)expected.push(['prev','next']);
    const overrideTop=viewer&&c.viewerOverride!=='same';
    const emptyViewer=c.viewerOverride==='empty-lightbox';
    if(!emptyViewer&&(c.boxes&1||overrideTop))expected.push(['top']);
    if(!emptyViewer&&(c.boxes&2))expected.push(['top-secondary']);
    if(c.boxes&4)expected.push(['bottom','counter']);
    if(phase==='inline-revealed'&&['lightbox','both'].includes(c.expand))expected.push(['lightbox']);
    if(phase==='inline-revealed'&&['fullscreen','both'].includes(c.expand))expected.push(['fullscreen']);
    for(const alternatives of expected)if(!alternatives.some(r=>roles.has(r))&&!alternatives.some(r=>suppressedRoles.has(r)))row.issues.push({phase,rule:'EXPECTED-NOT-OBSERVED',a:alternatives.join('|')});
  }
  const issues=inspect(snapshot).map(i=>({phase,...i}));row.issues.push(...issues);
  const layoutPlan=process.env.JZSA_LAYOUT_STRESS_CAPTURE_PLAN==='1'?await root.evaluate(el=>{
    const adapter=window.JZSALayoutInlineAdapter,engine=window.JZSALayoutEngine;
    if(!adapter||!engine)return null;
    const plan=adapter.plan(el,engine,true);
    const restore=plan&&adapter.apply(el,plan);
    const applied=typeof restore==='function';
    if(applied)restore();
    const input=adapter.snapshot(el,true);
    const fallback={status:'ok',placements:[],hidden:input?input.items.filter(item=>!item.pinned).map(item=>item.id):[]};
    const safeRestore=adapter.apply(el,fallback);
    const safeApplied=typeof safeRestore==='function';
    const safeHidden=el.querySelectorAll('[aria-hidden="true"][style*="display: none"]').length;
    if(safeApplied)safeRestore();
    const tileLayouts=[...el.querySelectorAll('.jzsa-gallery-item,.swiper-slide')].map((tile,index)=>{
      const tileInput=adapter.snapshot(tile,true),tilePlan=adapter.plan(tile,engine,true),r=tile.getBoundingClientRect();
      const restoreTile=tilePlan&&adapter.apply(tile,tilePlan),tileApplied=typeof restoreTile==='function';
      if(tileApplied)restoreTile();
      return {id:`tile-${index}`,stage:{x:r.x,y:r.y,width:r.width,height:r.height},inputItems:tileInput&&tileInput.items.map(item=>item.id),
        obstacles:tileInput&&tileInput.obstacles,placements:tilePlan&&(tilePlan.placements||[]).map(item=>({id:item.id,rect:item.rect})),
        hidden:tilePlan&&tilePlan.hidden||[],status:tilePlan&&tilePlan.status,reason:tilePlan&&tilePlan.reason,applied:tileApplied};
    });
    return {inputItems:input&&input.items.map(item=>item.id),actions:[...el.querySelectorAll(':scope > .swiper-button-prev, :scope > .swiper-button-next, :scope > .swiper-button-fullscreen, :scope > .swiper-button-lightbox, :scope > .swiper-button-external-link, :scope > .swiper-button-download, :scope > .swiper-button-play-pause')].map(button=>({className:button.className,rect:(()=>{const r=button.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}})()})),tileLayouts,intersectionLog:(window.__jzsaIntersectionLog||[]).slice(-80),viewport:{width:innerWidth,height:innerHeight,scrollY},applied,safeApplied,safeHidden,
      status:plan&&plan.status,reason:plan&&plan.reason,profile:plan&&plan.profile&&plan.profile.profile,
      hidden:plan&&plan.hidden||[],placements:plan&&(plan.placements||[]).map(item=>({id:item.id,rect:item.rect}))};
  }):undefined;
  // Store geometry for every phase; compare normalized positions, not screenshots.
  row.snapshots.push({phase,...snapshot,...(layoutPlan===undefined?{}:{layoutPlan})});
}
function readRun(file){
  const rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
  const headers=rows.filter(r=>r.type==='header'),summaries=rows.filter(r=>r.type==='summary');
  const header=headers[0],cases=rows.filter(r=>r.type==='case'),summary=summaries[0];
  if(headers.length!==1||summaries.length!==1||!header||!summary)throw Error(`Incomplete or ambiguous run: ${file}`);
  if(summary.status!=='complete'||summary.recorded!==cases.length||summary.expected!==cases.length)throw Error(`Run did not complete: ${file}`);
  if(rows.some(r=>r.type==='run-error'||r.type==='run-lock-release-error'))throw Error(`Runner-level failure: ${file}`);
  if(new Set(cases.map(c=>c.id)).size!==cases.length)throw Error(`Duplicate IDs: ${file}`);
  if(header.expected!==cases.length||summary.cases!==cases.length)throw Error(`Incomplete case coverage: ${file}`);
  if(!header.environment||!header.runnerConfig||!header.browserVersion||!header.commit)throw Error(`Missing comparison environment metadata: ${file}`);
  if(cases.some(c=>!c.id||!['clean','degraded','issues','error'].includes(c.status)||!Array.isArray(c.issues)||!Array.isArray(c.degradations??[])||!Array.isArray(c.snapshots)))throw Error(`Malformed case record: ${file}`);
  const errorCount=cases.filter(c=>c.status==='error').length,cleanCount=cases.filter(c=>c.status==='clean').length;
  const issueCount=cases.reduce((sum,c)=>sum+c.issues.length,0);
  const degradedCaseCount=cases.filter(c=>(c.degradations??[]).length>0).length;
  const degradationCount=cases.reduce((sum,c)=>sum+(c.degradations??[]).length,0);
  if(summary.caseErrors!==errorCount||summary.errors!==summary.runnerErrors+errorCount||
      summary.clean!==cleanCount||summary.issues!==issueCount||summary.degradedCases!==degradedCaseCount||summary.degradations!==degradationCount)throw Error(`Run summary does not match case records: ${file}`);
  if(cases.some(c=>c.status==='clean'&&(c.issues.length||(c.degradations??[]).length)||c.status==='degraded'&&(!(c.degradations??[]).length||c.issues.length)||c.status==='issues'&&!c.issues.length))throw Error(`Case status does not match findings or degradation: ${file}`);
  return {header,summary,cases:new Map(cases.map(c=>[c.id,c]))};
}
function compare(){
  const a=readRun(option('baseline','baseline.jsonl')),b=readRun(option('candidate','candidate.jsonl'));
  const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'?`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`:JSON.stringify(value);
  for(const k of ['version','runnerVersion','level','sourceManifestHash','manifestHash','browser','browserVersion'])if(a.header[k]!==b.header[k])throw Error(`Incomparable ${k}`);
  for(const k of ['environment','runnerConfig'])if(canonical(a.header[k])!==canonical(b.header[k]))throw Error(`Incomparable ${k}`);
  const repeatability=args.includes('--repeatability');
  if(repeatability&&a.header.commit!==b.header.commit)throw Error('Repeatability mode requires the same plugin commit');
  if(a.cases.size!==b.cases.size||[...a.cases.keys()].some(id=>!b.cases.has(id)))throw Error('Different case coverage; compare identical shards/ranges');
  const runStats=run=>({
    level:run.header.level,commit:run.header.commit,elapsedMs:run.summary.elapsedMs,
    casesPerSecond:run.summary.casesPerSecond,expected:run.summary.expected,recorded:run.summary.recorded,
    missing:run.summary.missing,clean:run.summary.clean,degradedCases:run.summary.degradedCases,degradations:run.summary.degradations,candidateCases:run.summary.candidateCases,
    candidateScenarios:run.summary.findings?.scenariosWithFindings??null,
    issueOccurrences:run.summary.findings?.issueOccurrences??run.summary.issues,
    runnerErrors:run.summary.runnerErrors,caseErrors:run.summary.caseErrors,
    groups:run.summary.groups,coverage:run.summary.coverage,
    findingsByRule:run.summary.findings?.byRule??{},
  });
  const result={baseline:a.header.commit,candidate:b.header.commit,level:a.header.level,total:a.cases.size,comparable:0,baselineClean:0,candidateClean:0,baselineDegradedCases:a.summary.degradedCases,candidateDegradedCases:b.summary.degradedCases,baselineDegradations:a.summary.degradations,candidateDegradations:b.summary.degradations,degradationChanges:[],baselineErrors:0,candidateErrors:0,improved:[],regressed:[],unchanged:0,notComparable:[],runs:{baseline:runStats(a),candidate:runStats(b)},findingsByRule:{},geometry:{comparedCases:0,changedCases:0,changedElements:0,maxDelta:0,details:[]}};
  const rules=new Set([...Object.keys(a.summary.findings?.byRule??{}),...Object.keys(b.summary.findings?.byRule??{})]);
  for(const rule of rules){
    const old=a.summary.findings?.byRule?.[rule]??{occurrences:0,scenarios:0};
    const next=b.summary.findings?.byRule?.[rule]??{occurrences:0,scenarios:0};
    result.findingsByRule[rule]={baseline:old,candidate:next,deltaOccurrences:next.occurrences-old.occurrences,deltaScenarios:next.scenarios-old.scenarios};
  }
  const sig=i=>canonical([i.phase,i.rule,...[i.a,i.b].filter(Boolean).sort(),i.by??null,i.details??null]);
  const parityA=viewerParity(a.cases),parityB=viewerParity(b.cases);result.viewerParity={baseline:parityA,candidate:parityB};
  for(const [id,x] of a.cases){const y=b.cases.get(id);if(x.status==='error')result.baselineErrors++;if(y.status==='error')result.candidateErrors++;
    if(x.status==='error'||y.status==='error'){result.notComparable.push(id);continue;}
    result.comparable++;if(x.status==='clean')result.baselineClean++;if(y.status==='clean')result.candidateClean++;
    const geometry=compareGeometry(x,y);if(x.snapshots?.length&&y.snapshots?.length)result.geometry.comparedCases++;
    if(geometry.changed){result.geometry.changedCases++;result.geometry.changedElements+=geometry.changedElements;result.geometry.maxDelta=Math.max(result.geometry.maxDelta,geometry.maxDelta);if(result.geometry.details.length<100)result.geometry.details.push({id,changes:geometry.changes});}
    const old=new Set(x.issues.map(sig)),next=new Set(y.issues.map(sig));const fixed=[...old].filter(k=>!next.has(k)),added=[...next].filter(k=>!old.has(k));
    const degradationSig=d=>canonical([d.phase,d.rule,d.role,d.surface]);
    const oldDegradations=new Set((x.degradations??[]).map(degradationSig)),newDegradations=new Set((y.degradations??[]).map(degradationSig));
    const removedDegradations=[...oldDegradations].filter(k=>!newDegradations.has(k)),addedDegradations=[...newDegradations].filter(k=>!oldDegradations.has(k));
    if(removedDegradations.length||addedDegradations.length)result.degradationChanges.push({id,removed:removedDegradations,added:addedDegradations});
    if(fixed.length)result.improved.push({id,fixed});if(added.length)result.regressed.push({id,added});if(!fixed.length&&!added.length)result.unchanged++;
  }
  const out=option('out','layout-stress-comparison.json');write(out,JSON.stringify(result,null,2));
  console.log(JSON.stringify({...result,improved:result.improved.length,regressed:result.regressed.length,notComparable:result.notComparable.length,viewerParity:Object.fromEntries(Object.entries(result.viewerParity).map(([k,v])=>[k,{eligible:v.eligible,comparable:v.comparable,differences:v.differences.length,excluded:v.excluded.length}])),out},null,2));
  if(result.notComparable.length||result.regressed.length||(repeatability&&(result.improved.length||result.geometry.changedCases||result.baselineErrors||result.candidateErrors)))process.exitCode=1;
}

function viewerParity(cases){
  const pairs=new Map();
  for(const row of cases.values()){
    const {id,group,path,...settings}=row.case;
    if(!['fullscreen','via-lightbox'].includes(path))continue;
    const key=JSON.stringify(settings);
    if(!pairs.has(key))pairs.set(key,{});pairs.get(key)[path]=row;
  }
  let eligible=0,comparable=0;const differences=[],excluded=[];
  for(const p of pairs.values()){
    const a=p.fullscreen,b=p['via-lightbox'];if(!a||!b)continue;eligible++;
    const x=a.snapshots?.find(s=>s.phase==='fullscreen'),y=b.snapshots?.find(s=>s.phase==='fullscreen');
    if(a.status==='error'||b.status==='error'||!x||!y||x.presentation!==y.presentation||Math.abs((x.root.right-x.root.left)-(y.root.right-y.root.left))>1||Math.abs((x.root.bottom-x.root.top)-(y.root.bottom-y.root.top))>1){excluded.push([a.id,b.id]);continue;}
    comparable++;
    const geom=s=>new Map(s.items.filter(i=>i.id.startsWith('root:')).map(i=>[i.id,[i.raw.left-s.root.left,i.raw.top-s.root.top,i.raw.right-s.root.left,i.raw.bottom-s.root.top]]));
    const gx=geom(x),gy=geom(y),changes=[];
    for(const id of new Set([...gx.keys(),...gy.keys()])){
      const p=gx.get(id),q=gy.get(id);if(!p||!q||p.some((n,i)=>Math.abs(n-q[i])>1))changes.push({id,direct:p??null,viaLightbox:q??null});
    }
    if(changes.length)differences.push({direct:a.id,viaLightbox:b.id,changes});
  }
  return {eligible,comparable,differences,excluded};
}
