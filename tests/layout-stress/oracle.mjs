// Pure independent oracle. Do not import LayoutEngine or plugin geometry.
export const EPS = 0.75; // CSS pixels; do not mask substantial collisions.
export function intersection(a,b) {
  const width=Math.min(a.right,b.right)-Math.max(a.left,b.left);
  const height=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
  return width>EPS && height>EPS ? {width,height,area:width*height} : null;
}
export function inspect(snapshot) {
  const issues=[];
  for(const a of snapshot.items) {
    if(!a.rect || Object.values(a.rect).some(n=>!Number.isFinite(n)) || a.rect.right<a.rect.left || a.rect.bottom<a.rect.top) {
      issues.push({rule:'GEO-01',a:a.id}); continue;
    }
    if(a.hitBlocked) issues.push({rule:'HIT-BLOCKED',a:a.id,by:a.hitBlocked});
    if(a.clipped) issues.push({rule:'CONTROL-CLIPPED',a:a.id});
  }
  for(let i=0;i<snapshot.items.length;i++) for(let j=i+1;j<snapshot.items.length;j++) {
    const a=snapshot.items[i], b=snapshot.items[j];
    if(a.related.includes(b.id)||b.related.includes(a.id)) continue; // same logical component, not a blanket z-index exception
    if(!a.rect||!b.rect) continue;
    const overlap=intersection(a.rect,b.rect);
    if(overlap) issues.push({rule:'GEO-05',a:a.id,b:b.id,...overlap});
  }
  return issues;
}
// Runs in the browser, only on public rendered DOM. Never adjusts style, data
// attributes or the engine's output. Only explicit logical leaf elements are
// measured; wrapper boxes and their own children are not separate controls.
export function collect(root) {
  const candidates = [
    ['prev','.swiper-button-prev'],['next','.swiper-button-next'],['open','.swiper-button-external-link'],
    ['download','.swiper-button-download'],['lightbox','.swiper-button-lightbox'],['fullscreen','.swiper-button-fullscreen'],
    ['close','.jzsa-lightbox-close'],['play-pause','.swiper-button-play-pause'],
    ['top-secondary','.jzsa-info-top-secondary,.jzsa-info-top-2'],['top','.jzsa-info-top,.jzsa-info-top-1'],
    ['bottom','.jzsa-info-bottom'],['info','.jzsa-info-box'],['counter','.swiper-pagination'],
    ['progress','.swiper-slideshow-progress'],['activity','.jzsa-activity'],['duration','.jzsa-video-duration'],
    ['video-play','.plyr__control--overlaid'],['video-toolbar','.plyr__controls'],
  ];
  const rect = r => ({left:r.left,top:r.top,right:r.right,bottom:r.bottom});
  const intersect = (a,b) => ({left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)});
  const area = a => Math.max(0,a.right-a.left)*Math.max(0,a.bottom-a.top);
  const clipStage = (surface,stage) => {
    let clipped=intersect(stage,rootRect);
    for(let ancestor=surface;ancestor;ancestor=ancestor.parentElement){
      const style=getComputedStyle(ancestor),bounds=rect(ancestor.getBoundingClientRect());
      if(style.overflowX!=='visible'){
        clipped.left=Math.max(clipped.left,bounds.left);
        clipped.right=Math.min(clipped.right,bounds.right);
      }
      if(style.overflowY!=='visible'){
        clipped.top=Math.max(clipped.top,bounds.top);
        clipped.bottom=Math.min(clipped.bottom,bounds.bottom);
      }
    }
    return intersect(clipped,{left:0,top:0,right:innerWidth,bottom:innerHeight});
  };
  const rootRect=rect(root.getBoundingClientRect());
  const selected=new Map();
  for(const [role,selector] of candidates) for(const node of root.querySelectorAll(selector)) if(!selected.has(node)) selected.set(node,role);
  const tileNodes=[...root.querySelectorAll('.jzsa-gallery-item,.swiper-slide')];
  const active=[];const suppressed=[];const counts=new Map();
  for(const [el,role] of selected) {
    const album=el.closest('.jzsa-album');
    if(album && album!==root && !root.matches('.jzsa-gallery-wrapper')) continue;
    if(role==='counter' && (el.querySelector('.jzsa-info-box') || !el.textContent.trim())) continue;
    if(['info','top','top-secondary','bottom'].includes(role) && !el.textContent.trim() && !el.querySelector('a,button,svg,.jzsa-info-icon')) continue;
    const style=getComputedStyle(el);
    if(el.getAttribute('aria-hidden')==='true'&&style.display==='none'&&
        el.style.getPropertyValue('display')==='none'&&el.style.getPropertyPriority('display')==='important'){
      const tile=el.closest('.jzsa-gallery-item,.swiper-slide');
      suppressed.push({role,surface:tile&&root.getAttribute('data-mode')!=='slider'?'tile-'+tileNodes.indexOf(tile):'root'});
      continue;
    }
    let visible=true;
    for(let n=el;n && n.nodeType===1;n=n.parentElement) {
      const s=getComputedStyle(n);
      if(s.display==='none'||s.visibility==='hidden'||s.visibility==='collapse'||Number(s.opacity)<0.05||n.hidden) {visible=false;break;}
      if(n===root) break;
    }
    if(!visible) continue;
    const bounds=rect(el.getBoundingClientRect());
    if(area(bounds)<=1) continue;
    const tile=el.closest('.jzsa-gallery-item,.swiper-slide');
    // In a slider only the active media slide is meaningful. Carousel tiles are
    // separate visible surfaces; they are checked against global controls too.
    if(tile && root.getAttribute('data-mode')==='slider' && tile.matches('.swiper-slide:not(.swiper-slide-active)')) continue;
    const stage = tile && !root.matches('[data-mode="slider"]') ? rect(tile.getBoundingClientRect()) : rootRect;
    // The browser viewport is only a window onto a scrollable page. A gallery
    // control below the fold is not clipped by the layout; users can scroll to
    // it. Measure the complete gallery/tile surface and use the viewport only
    // for hit-testing controls that can currently receive a pointer event.
    const layoutStage=clipStage(tile||root,stage);
    if(area(layoutStage)<=1) continue;
    const clipped=intersect(bounds,layoutStage);
    if(area(clipped)<=1) continue;
    const surface=tile?'tile-'+tileNodes.indexOf(tile):'root';
    const key=surface+':'+role;const index=counts.get(key)||0;counts.set(key,index+1);
    const id=key+(index?':'+index:'');
    const control=!['info','top','top-secondary','bottom','counter','duration','progress','video-toolbar'].includes(role);
    const disabled=el.matches(':disabled,[aria-disabled="true"],.swiper-button-disabled')||getComputedStyle(el).pointerEvents==='none';
    let hitBlocked=null, blockedStyle=null;
    // Only classify a hit as blocked when another measured logical component
    // owns the centre point. Image/wrapper hits are separately reviewable, not
    // automatically called collisions. No forced clicks in this oracle.
    if(control&&!disabled) {
      const x=(clipped.left+clipped.right)/2,y=(clipped.top+clipped.bottom)/2;
      const inViewport=x>=0&&x<innerWidth&&y>=0&&y<innerHeight;
      const hit=inViewport?document.elementFromPoint(x,y):null;
      if(hit&&!el.contains(hit)&&hit!==el) {
        let owner=hit;while(owner&&!selected.has(owner)) owner=owner.parentElement;
        if(owner&&owner!==el&&!owner.contains(el)&&!el.contains(owner)) {
          hitBlocked=owner;
          const blocked=getComputedStyle(owner);
          blockedStyle={tag:owner.tagName.toLowerCase(),className:typeof owner.className==='string'?owner.className:'',
            pointerEvents:blocked.pointerEvents,opacity:blocked.opacity,zIndex:blocked.zIndex,position:blocked.position};
        }
      }
    }
    // Don't flag a partly visible carousel slide (an intentional UX). A fully
    // visible tile/root, however, must not clip its active control by >1px.
    const fullyVisible=area(layoutStage)>=area(stage)-1;
    const badClip=control&&fullyVisible&&area(clipped)<area(bounds)-Math.max(1,(bounds.right-bounds.left)+(bounds.bottom-bounds.top));
    const diagnosticStyle=(hitBlocked||badClip)?{display:style.display,visibility:style.visibility,pointerEvents:style.pointerEvents,
      opacity:style.opacity,zIndex:style.zIndex,position:style.position,left:style.left,right:style.right,
      top:style.top,bottom:style.bottom,translate:style.translate,transform:style.transform}:null;
    active.push({el,id,role,rect:clipped,raw:bounds,hitBlocked,blockedStyle,diagnosticStyle,clipped:badClip,
      className:typeof el.className==='string'?el.className:'',inlineStyle:el.getAttribute('style'),
      parentChain:(badClip||hitBlocked)?[el.parentElement,el.parentElement?.parentElement,el.parentElement?.parentElement?.parentElement]
        .filter(Boolean).map(parent=>{const s=getComputedStyle(parent),r=parent.getBoundingClientRect();return{tag:parent.tagName.toLowerCase(),className:typeof parent.className==='string'?parent.className:'',width:r.width,height:r.height,position:s.position,transform:s.transform,offsetLeft:parent.offsetLeft,offsetTop:parent.offsetTop}}):null,
      offsetParent:(badClip||hitBlocked)&&el.offsetParent?{tag:el.offsetParent.tagName.toLowerCase(),className:typeof el.offsetParent.className==='string'?el.offsetParent.className:'',left:el.offsetLeft,top:el.offsetTop,width:el.offsetParent.getBoundingClientRect().width}:null});
  }
  const outerMosaic=root.closest('.jzsa-gallery-wrapper')?.querySelector(':scope > .jzsa-mosaic.jzsa-mosaic-pdl-hidden');
  if(outerMosaic) suppressed.push({role:'mosaic',surface:'root'});
  const ids=new Map(active.map(a=>[a.el,a.id]));
  return {root:rootRect,mode:root.getAttribute('data-mode'),presentation:document.fullscreenElement?'native-fullscreen':root.classList.contains('jzsa-pseudo-fullscreen')?'pseudo-fullscreen':root.classList.contains('jzsa-lightbox-active')?'lightbox':'inline',items:active.map(({el,hitBlocked,...a})=>({...a,hitBlocked:ids.get(hitBlocked)||null,related:active.filter(b=>b.el!==el&&(el.contains(b.el)||b.el.contains(el))).map(b=>b.id)})),suppressed};
}
