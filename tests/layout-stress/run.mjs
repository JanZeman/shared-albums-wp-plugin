import { readFileSync,writeFileSync,mkdirSync,appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve,dirname } from 'node:path';
import { generate,coverage,shortcode,ALBUM,VERSION } from './cases.mjs';
import { collect,inspect } from './oracle.mjs';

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
  const hash=digest(raw);const browserName=option('browser','chromium');
  if(!['chromium','firefox','webkit'].includes(browserName)) throw Error('Invalid browser');
  const shard=option('shard','1/1').split('/').map(Number);
  if(shard.length!==2||!shard.every(Number.isSafeInteger)||shard[0]<1||shard[0]>shard[1])throw Error('Use --shard N/M');
  const baseURL=process.env.PLAYWRIGHT_BASE_URL??'http://127.0.0.1:8080';
  const base=new URL(baseURL);
  if(!['localhost','127.0.0.1','[::1]'].includes(base.hostname))throw Error('Only local disposable WordPress targets are supported');
  const wanted=option('case',null);
  let cases=manifest.cases.filter((c,i)=>(i%shard[1])===shard[0]-1&&(!wanted||c.id===wanted));
  if(args.includes('--pilot')){
    const representatives=new Map();
    for(const c of cases){const key=[c.style,c.mode,c.path].join(':');if(!representatives.has(key))representatives.set(key,c);}
    cases=[...representatives.values()];
  }
  const limit=numeric('limit',0);if(limit)cases=cases.slice(0,limit);if(!cases.length)throw Error('No matching cases');
  const out=option('out',`layout-stress-${browserName}-${shard.join('-')}.jsonl`);
  const screenshotDir=option('screenshots',out.replace(/\.jsonl$/,'')+'-screenshots');
  const maxScreens=numeric('max-screenshots',30);let screenshots=0;
  const groups=new Map();
  for(const c of cases){const k=JSON.stringify([c.screen,c.pointer]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(c);}
  const batches=[];const batchSize=8;
  for(const group of groups.values())for(let i=0;i<group.length;i+=batchSize){const batch=group.slice(i,i+batchSize);const slug='jzsa-layout-stress-'+digest(batch.map(c=>c.id).join(',')).slice(0,16);batches.push({slug,cases:batch,content:batch.map(c=>`<div id="ls-${c.id}">\n${shortcode(c)}\n</div>`).join('\n\n')});}
  // Dedicated fixture script, existing Docker convention, no production PHP changes.
  const container=process.env.JZSA_E2E_WP_CONTAINER;
  const wpRoot=process.env.WP_ROOT??'/var/www/html';
  const script=process.env.JZSA_LAYOUT_STRESS_SEED_SCRIPT??`${wpRoot}/wp-content/plugins/janzeman-shared-albums-for-google-photos/tests/layout-stress/seed.php`;
  const dockerArgs=container?['exec','-i']:['compose','exec','-T'];
  dockerArgs.push('-e','JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1','-e',`WP_ROOT=${wpRoot}`,container??process.env.JZSA_E2E_WP_SERVICE??'wordpress','php',script);
  execFileSync('docker',dockerArgs,{input:JSON.stringify({album:ALBUM,pages:batches.map(({slug,content})=>({slug,content}))}),stdio:['pipe','inherit','inherit'],maxBuffer:32*1024*1024});
  const playwright=await import('@playwright/test');
  const browser=await playwright[browserName].launch({headless:true});
  let commit='unknown';try{commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{}
  const header={type:'header',version:VERSION,manifestHash:hash,commit,browser:browserName,browserVersion:browser.version(),shard,expected:cases.length};
  write(out,JSON.stringify(header)+'\n');
  const record=row=>appendFileSync(out,JSON.stringify(row)+'\n');
  const summary={cases:0,issues:0,errors:0,clean:0};
  try {
    for(const batch of batches){
      const [width,height]=batch.cases[0].screen;
      const touch=batch.cases[0].pointer==='touch';
      const context=await browser.newContext({viewport:{width,height},hasTouch:touch,deviceScaleFactor:1,locale:'en-US',reducedMotion:'reduce'});
      // Synthetic pictures: no Google/CDN dependence for pixels. Block all other
      // third-party browser requests. Real plugin assets and AJAX remain local.
      await context.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin===base.origin) return route.continue();
        const match=u.hostname==='lh3.googleusercontent.com'&&u.pathname.match(/\/jzsa-layout-stress-(\d+)/);
        if(match){const [w,h]=[[1200,800],[800,1200],[1000,1000],[1600,900]][Number(match[1])%4];return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8b9baf"/></svg>`});}
        return route.abort();
      });
      const page=await context.newPage();
      page.setDefaultTimeout(5000);
      try {
        await page.goto(`${baseURL}/?pagename=${batch.slug}`,{waitUntil:'domcontentloaded',timeout:30000});
      } catch(e) {for(const c of batch.cases){record({type:'case',id:c.id,group:c.group,status:'error',error:String(e),case:c});summary.cases++;summary.errors++;}await context.close();continue;}
      for(const c of batch.cases){
        const row={type:'case',id:c.id,group:c.group,case:c,status:'clean',issues:[],snapshots:[]};
        try {
          const wrapper=page.locator(`#ls-${c.id}`);
          const root=wrapper.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').first();
          await root.waitFor({state:'visible',timeout:10000});await root.scrollIntoViewIfNeeded();
          await root.locator('.swiper-slide,.jzsa-gallery-item').first().waitFor({state:'attached',timeout:10000});
          await page.waitForFunction(id=>{const el=document.querySelector(`#ls-${id} .jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)`);return el&&!el.classList.contains('jzsa-loader-pending');},c.id,{timeout:10000});
          if(!touch)await page.mouse.move(1,1);
          await capture(page,root,'inline-rest',row);
          if(!await reveal(page,root,touch))row.issues.push({phase:'inline-revealed',rule:'REVEAL-POINT-MISSING'});
          await capture(page,root,'inline-revealed',row);
          // Sample the first, middle and last currently visible tiles; use actual
          // hover/tap rather than faking classes. A global arrow may hit one tile only.
          if(c.mode!=='slider') {
            const tiles=root.locator(c.mode==='gallery'?'.jzsa-gallery-item':'.swiper-slide');
            const visible=await tiles.evaluateAll(nodes=>nodes.map((n,i)=>({i,r:n.getBoundingClientRect()})).filter(({r})=>r.width>0&&r.height>0&&r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight).map(v=>v.i));
            for(const i of [...new Set([visible[0],visible[Math.floor(visible.length/2)],visible.at(-1)].filter(x=>x!==undefined))]) {
              if(!await reveal(page,tiles.nth(i),touch))row.issues.push({phase:`tile-${i}-revealed`,rule:'REVEAL-POINT-MISSING'});
              await capture(page,root,`tile-${i}-revealed`,row);
            }
          }
          if(c.path!=='inline'){
            const expand=(kind,scope)=>scope.locator(`.swiper-button-${kind}`).filter({visible:true}).first();
            if(c.mode!=='slider'&&!await reveal(page,root.locator(c.mode==='gallery'?'.jzsa-gallery-item':'.swiper-slide-active').first(),touch))row.issues.push({phase:'inline-revealed',rule:'REVEAL-POINT-MISSING'});
            if(c.path==='lightbox'||c.path==='via-lightbox'){
              if(await clickControl(page,expand('lightbox',root),row,'inline-revealed','lightbox')){
                const lb=page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
                await lb.waitFor({state:'visible'});
                if(!await reveal(page,lb,touch))row.issues.push({phase:'lightbox',rule:'REVEAL-POINT-MISSING'});
                await capture(page,lb,'lightbox',row);
                if(c.path==='via-lightbox'&&await clickControl(page,expand('fullscreen',lb),row,'lightbox','fullscreen')){
                  const fs=await fullscreenRoot(page);
                  if(!await reveal(page,fs,touch))row.issues.push({phase:'fullscreen',rule:'REVEAL-POINT-MISSING'});
                  await capture(page,fs,'fullscreen',row);
                }
              }
            }else{
              if(await clickControl(page,expand('fullscreen',root),row,'inline-revealed','fullscreen')){
                const fs=await fullscreenRoot(page);
                if(!await reveal(page,fs,touch))row.issues.push({phase:'fullscreen',rule:'REVEAL-POINT-MISSING'});
                await capture(page,fs,'fullscreen',row);
              }
            }
          }
          row.status=row.issues.length?'issues':'clean';
        }catch(e){row.status='error';row.error=String(e);}
        if(row.status!=='clean'&&screenshots<maxScreens){mkdirSync(screenshotDir,{recursive:true});const file=resolve(screenshotDir,`${c.id}.png`);try{await page.screenshot({path:file,timeout:5000});row.screenshot=file;screenshots++;}catch{}}
        record(row);summary.cases++;summary.issues+=row.issues.length;if(row.status==='error')summary.errors++;if(row.status==='clean')summary.clean++;
        // Reset through the actual API/UI, then reload for a subsequent case if
        // a transition failed, so one bad layout cannot poison the entire batch.
        try {
          await page.evaluate(async()=>{if(document.fullscreenElement)await document.exitFullscreen();});
          if(await page.locator('.jzsa-lightbox-backdrop').filter({visible:true}).count())await page.keyboard.press('Escape');
          if(await page.locator('.jzsa-pseudo-fullscreen').filter({visible:true}).count())await page.keyboard.press('Escape');
          if(row.status==='error'||await page.locator('.jzsa-lightbox-backdrop,.jzsa-pseudo-fullscreen').filter({visible:true}).count())await page.goto(`${baseURL}/?pagename=${batch.slug}`,{waitUntil:'domcontentloaded',timeout:30000});
        }catch{try{await page.reload({waitUntil:'domcontentloaded',timeout:30000});}catch{}}
        if(summary.cases%25===0)console.log(`${summary.cases}/${cases.length}`,summary);
      }
      await context.close();
    }
  }finally{await browser.close();}
  record({type:'summary',...summary});console.log(JSON.stringify({out,...summary},null,2));
  // Diagnostic benchmark: report everything instead of aborting at first defect.
  // Infrastructure failures remain nonzero. Existing layout defects are data.
  if(summary.errors)process.exitCode=2;
}
async function settle(page){await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});await page.waitForTimeout(180);}
async function reveal(page,locator,touch){
  await locator.scrollIntoViewIfNeeded();
  const point=await locator.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const fractions=[[.5,.5],[.5,.8],[.8,.5],[.2,.5],[.5,.2],[.8,.8],[.2,.8],[.8,.2],[.2,.2],[.5,.95],[.95,.5],[.05,.5]];
    for(const [fx,fy] of fractions){
      const x=r.left+r.width*fx,y=r.top+r.height*fy,hit=document.elementFromPoint(x,y);
      if(!hit||!el.contains(hit))continue;
      if(hit.closest('button,a,[role="button"],.swiper-button-prev,.swiper-button-next,.swiper-button-lightbox,.swiper-button-fullscreen,.swiper-button-external-link,.swiper-button-download'))continue;
      return{x,y};
    }
    return null;
  });
  if(!point)return false;
  if(touch)await page.touchscreen.tap(point.x,point.y);else await page.mouse.move(point.x,point.y);
  return true;
}
async function clickControl(page,locator,row,phase,role){
  const blocker=()=>locator.evaluate(el=>{
    const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if(!hit||hit===el||el.contains(hit))return null;
    const owner=hit.closest('button,a,[role="button"]')||hit;
    const classes=[...owner.classList].slice(0,4).join('.');
    return `${owner.tagName.toLowerCase()}${classes?'.'+classes:''}`;
  });
  let blockedBy;
  try { blockedBy=await blocker(); } catch { blockedBy=null; }
  if(blockedBy){row.issues.push({phase,rule:'HIT-BLOCKED',a:role,by:blockedBy});return false;}
  try {await locator.click();return true;}
  catch(error){
    if(String(error).includes('intercepts pointer events')){
      row.issues.push({phase,rule:'HIT-BLOCKED',a:role,by:'pointer-intercept'});return false;
    }
    throw error;
  }
}
async function fullscreenRoot(page){
  const fs=page.locator('.jzsa-album.jzsa-is-fullscreen,.jzsa-album.jzsa-pseudo-fullscreen').filter({visible:true}).first();
  await fs.waitFor({state:'visible',timeout:10000});return fs;
}
async function capture(page,root,phase,row){
  await settle(page);const snapshot=await root.evaluate(collect);
  if(snapshot.root.right<=snapshot.root.left||snapshot.root.bottom<=snapshot.root.top)throw Error(`Zero-size root in ${phase}`);
  const roles=new Set(snapshot.items.map(x=>x.role));
  if(phase==='lightbox'&&!roles.has('close'))row.issues.push({phase,rule:'VIEW-02-MISSING-CLOSE'});
  // Guard against a false 'improvement' caused by simply hiding controls.
  // Missing observations are candidates for review, not proof of a defect;
  // Classic, compact layouts and conditional controls may have legitimate rules.
  const c=row.case, viewer=['lightbox','fullscreen'].includes(phase);
  if(phase==='inline-revealed'&&c.mode==='slider'||viewer){
    const expected=[];
    if(c.actions&1)expected.push(['open']);if(c.actions&2)expected.push(['download']);
    const navigation=phase==='lightbox'&&c.viewerOverride==='different'?!c.navigation:c.navigation;
    if(navigation)expected.push(['prev','next']);
    const overrideTop=viewer&&c.viewerOverride!=='same';
    const emptyLightbox=phase==='lightbox'&&c.viewerOverride==='empty-lightbox';
    if(!emptyLightbox&&(c.boxes&1||overrideTop))expected.push(['top']);
    if(!emptyLightbox&&c.boxes&2)expected.push(['top-secondary']);
    if(c.boxes&4)expected.push(['bottom','counter']);
    if(phase==='inline-revealed'&&['lightbox','both'].includes(c.expand))expected.push(['lightbox']);
    if(phase==='inline-revealed'&&['fullscreen','both'].includes(c.expand))expected.push(['fullscreen']);
    for(const alternatives of expected)if(!alternatives.some(r=>roles.has(r)))row.issues.push({phase,rule:'EXPECTED-NOT-OBSERVED',a:alternatives.join('|')});
  }
  const issues=inspect(snapshot).map(i=>({phase,...i}));row.issues.push(...issues);
  // Store geometry for every phase; compare normalized positions, not screenshots.
  row.snapshots.push({phase,...snapshot});
}
function readRun(file){const rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);const header=rows.find(r=>r.type==='header');const cases=rows.filter(r=>r.type==='case');if(!header||!rows.some(r=>r.type==='summary'))throw Error(`Incomplete run: ${file}`);if(new Set(cases.map(c=>c.id)).size!==cases.length)throw Error(`Duplicate IDs: ${file}`);if(header.expected!==cases.length)throw Error(`Incomplete case coverage: ${file}`);return {header,cases:new Map(cases.map(c=>[c.id,c]))};}
function compare(){
  const a=readRun(option('baseline','baseline.jsonl')),b=readRun(option('candidate','candidate.jsonl'));
  for(const k of ['version','manifestHash','browser','browserVersion'])if(a.header[k]!==b.header[k])throw Error(`Incomparable ${k}`);
  if(a.cases.size!==b.cases.size||[...a.cases.keys()].some(id=>!b.cases.has(id)))throw Error('Different case coverage; compare identical shards/ranges');
  const result={baseline:a.header.commit,candidate:b.header.commit,total:a.cases.size,comparable:0,baselineClean:0,candidateClean:0,baselineErrors:0,candidateErrors:0,improved:[],regressed:[],unchanged:0,notComparable:[]};
  const sig=i=>JSON.stringify([i.phase,i.rule,...[i.a,i.b].filter(Boolean).sort(),i.by??null]);
  const parityA=viewerParity(a.cases),parityB=viewerParity(b.cases);result.viewerParity={baseline:parityA,candidate:parityB};
  for(const [id,x] of a.cases){const y=b.cases.get(id);if(x.status==='error')result.baselineErrors++;if(y.status==='error')result.candidateErrors++;
    if(x.status==='error'||y.status==='error'){result.notComparable.push(id);continue;}
    result.comparable++;if(x.status==='clean')result.baselineClean++;if(y.status==='clean')result.candidateClean++;
    const old=new Set(x.issues.map(sig)),next=new Set(y.issues.map(sig));const fixed=[...old].filter(k=>!next.has(k)),added=[...next].filter(k=>!old.has(k));
    if(fixed.length)result.improved.push({id,fixed});if(added.length)result.regressed.push({id,added});if(!fixed.length&&!added.length)result.unchanged++;
  }
  const out=option('out','layout-stress-comparison.json');write(out,JSON.stringify(result,null,2));
  console.log(JSON.stringify({...result,improved:result.improved.length,regressed:result.regressed.length,notComparable:result.notComparable.length,viewerParity:Object.fromEntries(Object.entries(result.viewerParity).map(([k,v])=>[k,{eligible:v.eligible,comparable:v.comparable,differences:v.differences.length,excluded:v.excluded.length}])),out},null,2));
  if(result.notComparable.length||result.regressed.length)process.exitCode=1;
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
