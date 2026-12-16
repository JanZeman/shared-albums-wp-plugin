import { createHash } from 'node:crypto';

// Keep this module independent of the plugin implementation. Freeze the manifest
// for a before/after run. Adding dimensions changes the benchmark version.
export const VERSION = 1;
export const WIDTHS = [120,160,200,219,220,221,249,250,251,274,275,276,319,320,321,359,360,361,384,512,768,1024];
const STYLES = ['classic','soft','circular','outline'];
const MODES = ['slider','carousel','gallery'];
const PATHS = ['inline','lightbox','fullscreen','via-lightbox'];
const SCREENS = [[320,568],[375,667],[390,844],[768,1024],[1024,768],[1440,900],[844,390]];
const TEXTS = ['short','normal','long','unbreakable','unicode'];
const HEIGHTS = [100,140,180,240,300,500,800];
const BASE = { style:'outline', mode:'slider', path:'inline', width:384, height:300,
  screen:[1024,768], actions:3, expand:'both', navigation:true, boxes:7, text:'normal',
  font:12, family:'sans-serif', align:'center', wrap:true, transparent:false,
  slideshow:'disabled', mosaic:'none', mosaicLayout:'outer', columns:3, galleryLayout:'grid',
  viewerOverride:'same', imageFit:'cover', pointer:'mouse' };
const DOMAINS = {
  style: STYLES, mode: MODES, path: PATHS, width: WIDTHS, height: HEIGHTS, screen: SCREENS,
  actions:[0,1,2,3], expand:['none','lightbox','fullscreen','both'], navigation:[false,true],
  boxes:[0,1,2,3,4,5,6,7], text:TEXTS, font:[8,12,18,24,48], family:['sans-serif','serif','monospace'],
  align:['left','center','right'], wrap:[false,true], transparent:[false,true],
  slideshow:['disabled','manual','auto'], mosaic:['none','top','bottom','left','right'],
  mosaicLayout:['outer','overlay'], columns:[1,2,3,4], galleryLayout:['grid','justified'],
  viewerOverride:['same','different','empty-lightbox'], imageFit:['cover','contain'], pointer:['mouse','touch']
};
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function pick(values, next) { return values[Math.floor(next()*values.length)]; }
function normalize(input) {
  const c = { ...BASE, ...input };
  // Valid public shortcode combinations only. Do not silently turn the intended
  // viewer path into another one. Fix the viewer availability instead.
  if (c.path === 'lightbox' && !['lightbox','both'].includes(c.expand)) c.expand = 'both';
  if (c.path === 'fullscreen' && !['fullscreen','both'].includes(c.expand)) c.expand = 'both';
  if (c.path === 'via-lightbox') c.expand = 'both';
  if (c.mode !== 'slider') c.mosaic = 'none';
  if (c.mode === 'gallery') c.slideshow = 'disabled'; // viewer uses own slideshow setting below
  if (c.mosaic === 'none') c.mosaicLayout = 'outer';
  return c;
}
export function caseId(c) { return createHash('sha256').update(JSON.stringify(c)).digest('hex').slice(0,20); }
export function generate(seed = 20261216, randomCount = 10000, profile = 'deep') {
  if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(randomCount) || randomCount < 0 || !['quick','deep'].includes(profile)) throw Error('Invalid generator options');
  const next = rng(seed), cases = new Map();
  const add = (input, group) => { const c = normalize(input); const id=caseId(c); if (!cases.has(id)) cases.set(id,{id,group,...c}); };
  // Exhaustive corner-action × three-info-box presence × style × width matrix.
  const targetWidths = profile === 'quick' ? [160,250,320,512] : [120,160,200,250,275,320,360,512,768];
  for (const style of STYLES) for (const mode of MODES) for (const width of targetWidths)
    for (const actions of [0,1,2,3]) for (const boxes of [0,1,2,3,4,5,6,7]) {
      add({style,mode,width,actions,boxes,text:'long',wrap:true},'corner-exhaustive');
    }
  // Target compact CSS breakpoints ±1; fonts and alignment vary systematically.
  for (const style of STYLES) for (const width of WIDTHS) for (const wrap of [false,true])
    for (const mode of MODES) add({style,width,mode,wrap,actions:3,boxes:7,text:'unbreakable',font:24,align:'center'},'boundary');
  // Bottom-row competition at short heights, both viewer modes and all mosaic sides.
  for (const style of STYLES) for (const path of ['inline','lightbox','fullscreen'])
    for (const height of [100,180,240,300]) for (const mosaic of ['none','top','bottom','left','right'])
      for (const slideshow of ['manual','auto']) add({style,path,height,mosaic,slideshow,boxes:7,actions:3},'bottom-exhaustive');
  // Matched direct and via-lightbox paths, with deliberately asymmetric viewer settings.
  for (const style of STYLES) for (const mode of MODES) for (const screen of SCREENS)
    for (const viewerOverride of ['same','different','empty-lightbox']) {
      const common = {style,mode,screen,viewerOverride,expand:'both',actions:3,boxes:7,width:320,height:240};
      add({...common,path:'fullscreen'},'viewer-parity'); add({...common,path:'via-lightbox'},'viewer-parity');
    }
  // Every valid normalized pair of values is explicitly targeted against BASE.
  // Record actual achieved coverage below; conditional dimensions can collapse.
  const dimensions = Object.entries(DOMAINS);
  for(let i=0;i<dimensions.length;i++) for(let j=i+1;j<dimensions.length;j++) {
    const [a,av]=dimensions[i], [b,bv]=dimensions[j];
    for(const x of av) for(const y of bv) add({[a]:x,[b]:y},'pairwise-targeted');
  }
  // Arbitrarily extend the deterministic random corpus. Never claim that a
  // particular finite budget covers the whole Cartesian product.
  for(let i=0;i<randomCount;i++) add(Object.fromEntries(dimensions.map(([k,v])=>[k,pick(v,next)])),'random');
  return {version:VERSION,seed,randomCount,profile,cases:[...cases.values()]};
}
export function coverage(manifest) {
  const dimensions = Object.entries(DOMAINS), observed = new Set(), possible = new Set();
  // Feasibility here means a requested pair survives normalization on a BASE
  // case, not a proof of all conditional combinations in the product space.
  const keys=(c,i,j)=>JSON.stringify([dimensions[i][0],c[dimensions[i][0]],dimensions[j][0],c[dimensions[j][0]]]);
  for(let i=0;i<dimensions.length;i++) for(let j=i+1;j<dimensions.length;j++) {
    const [a,av]=dimensions[i], [b,bv]=dimensions[j];
    for(const x of av) for(const y of bv) { const c=normalize({[a]:x,[b]:y}); possible.add(keys(c,i,j)); }
    for(const c of manifest.cases) observed.add(keys(c,i,j));
  }
  return {targetedPairs:possible.size, coveredTargetedPairs:[...possible].filter(k=>observed.has(k)).length, observedPairs:observed.size};
}
const textFor = (kind) => ({short:'Photo', normal:'A photograph from the mountains', long:'A long caption with several words and enough detail to wrap across multiple lines', unbreakable:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(4), unicode:'Příliš žluťoučký kůň 日本語 العربية — Café &amp; fjord'}[kind]);
export const ALBUM = 'https://photos.google.com/share/AF1QipJZSA_LAYOUT_STRESS_FIXTURE?key=JZSA_LAYOUT_STRESS';
export function shortcode(c) {
  const info = textFor(c.text);
  const on = (b) => b ? 'true' : 'false';
  const a = {link:ALBUM,mode:c.mode,width:c.width,height:c.height,limit:8,'album-cache-refresh':168,
    'controls-style':c.style,'show-navigation':on(c.navigation), 'show-link-button':on(c.actions&1), 'show-download-button':on(c.actions&2),
    viewer:c.expand === 'none' ? 'disabled' : c.expand, 'viewer-trigger':'button', 'lightbox-fullscreen':c.expand==='both'?'button':'disabled',
    'info-top':c.boxes&1?info:'', 'info-top-secondary':c.boxes&2?'Secondary '+info:'', 'info-bottom':c.boxes&4?'{item} / {items} '+info:'',
    'info-wrap':on(c.wrap), 'info-font-size':c.font, 'info-font-family':c.family, 'info-text-align':c.align,
    'info-background-color':c.transparent?'transparent':'#333333', 'image-fit':c.imageFit,
    'slideshow':c.slideshow, 'slideshow-delay':60,'viewer-slideshow':c.slideshow,'viewer-slideshow-delay':60,
    'viewer-max-width':c.width,'viewer-max-height':c.height,
    'mosaic':on(c.mosaic!=='none'), 'viewer-mosaic':on(c.mosaic!=='none'), 'viewer-mosaic-layout':c.mosaicLayout,
    'gallery-columns':c.columns,'gallery-columns-tablet':c.columns,'gallery-columns-mobile':c.columns,
    'gallery-layout':c.galleryLayout, 'gallery-rows':2, 'gallery-info-bottom':c.boxes&4?'{page} / {pages}':'',
  };
  if(c.mosaic!=='none'){a['mosaic-position']=c.mosaic;a['viewer-mosaic-position']=c.mosaic;}
  if(c.viewerOverride==='different') {a['lightbox-show-navigation']=on(!c.navigation);a['lightbox-info-font-size']=Math.min(48,c.font+6);a['fullscreen-info-font-size']=c.font;a['lightbox-info-top']='Lightbox '+info;a['fullscreen-info-top']='Fullscreen '+info;}
  if(c.viewerOverride==='empty-lightbox') {a['lightbox-info-top']='';a['lightbox-info-top-secondary']='';a['fullscreen-info-top']=info;}
  return '[jzsa-album '+Object.entries(a).map(([k,v])=>`${k}="${String(v).replaceAll('"','&quot;')}"`).join(' ')+']';
}
