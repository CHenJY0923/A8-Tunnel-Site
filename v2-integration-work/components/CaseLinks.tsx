import {useEffect,useMemo,type MutableRefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';

import {cachedFifthPreview} from './compression-space/fifth-preview-cache';

type Case={id:string;image:string;title:string;tags:string[];tunnelTypes?:string[]};

type Card={x:number;y:number;w:number;h:number;z:number;entry:Case;hot:boolean};
type Segment={a:Card;b:Card;x:number;y:number;dx:number;dy:number;length:number;score:number;label:string;key:string};

// A category alone is too broad. A visible pair must share at least two
// keywords, or one keyword and the same tunnel type.
export function commonClues(a:Case,b:Case){
  const tags=a.tags.filter(t=>b.tags.includes(t));
  if(tags.length>=2)return tags.slice(0,2);
  const type=a.tunnelTypes?.find(t=>b.tunnelTypes?.includes(t));
  return tags.length&&type?[tags[0],type]:[];
}

function intersects(s:Segment,r:Card){
  let lo=0,hi=1;
  const clip=(p:number,d:number,size:number)=>{
    if(Math.abs(d)<.001)return Math.abs(p)<size;
    const a=(-size-p)/d,b=(size-p)/d;
    lo=Math.max(lo,Math.min(a,b));
    hi=Math.min(hi,Math.max(a,b));
    return lo<hi;
  };
  return clip(s.x-r.x,s.dx,r.w+6)&&clip(s.y-r.y,s.dy,r.h+6);
}
function crosses(a:Segment,b:Segment){
  const det=a.dx*b.dy-a.dy*b.dx;
  if(Math.abs(det)<.01)return false;
  const x=b.x-a.x,y=b.y-a.y;
  const t=(x*b.dy-y*b.dx)/det,u=(x*a.dy-y*a.dx)/det;
  return t>0&&t<1&&u>0&&u<1;
}

type RelatedCase = { entry: Case; clues: string[] };

const MAX_RELATED_CASES = 3;

// Rank once from catalogue metadata. Scrolling can change how a destination
// is drawn, but its ID and the reason for the link stay the same.
function buildRelations(entries: Case[]) {
  const frequency = new Map<string, number>();
  for (const entry of entries) {
    for (const tag of entry.tags) frequency.set(tag, (frequency.get(tag) ?? 0) + 1);
  }
  return new Map(entries.map(source => {
    const ranked = entries.flatMap(entry => {
      if (entry.id === source.id) return [];
      const tags = source.tags.filter(tag => entry.tags.includes(tag));
      const sharedType = source.tunnelTypes?.find(type => entry.tunnelTypes?.includes(type));
      if (!tags.length && !sharedType) return [];
      const clues = sharedType ? [...tags, sharedType] : tags;
      const rarity = tags.reduce((sum, tag) => sum + 1 / (frequency.get(tag) ?? 1), 0);
      const score = tags.length * 2 + Number(!!sharedType) + rarity;
      return [{entry, clues, score}];
    }).sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
    const strong = ranked.filter(match => match.clues.length >= 2);
    return [source.id, (strong.length ? strong : ranked.slice(0, 1)).slice(0, MAX_RELATED_CASES)];
  }));
}

function makeSegment(a: Card, b: Card, clues: string[], score = 0): Segment | undefined {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const edge = (card: Card) => Math.min((card.w + 2) / Math.abs(vx), (card.h + 2) / Math.abs(vy));
  const from = edge(a);
  const to = 1 - edge(b);
  if (to <= from) return;
  const x = a.x + vx * from;
  const y = a.y + vy * from;
  const dx = vx * (to - from);
  const dy = vy * (to - from);
  return {
    a, b, x, y, dx, dy, length: Math.hypot(dx, dy), score,
    label: clues.join(' · '),
    key: [a.entry.id, b.entry.id].sort().join('|'),
  };
}

function idleSegments(cards: Card[], relations: Map<string, RelatedCase[]>, limit: number, maxLength: number) {
  const byId = new Map(cards.map(card => [card.entry.id, card]));
  const candidates: Segment[] = [];
  for (const a of cards) {
    for (const match of relations.get(a.entry.id) ?? []) {
      const b = byId.get(match.entry.id);
      if (!b || Math.abs(a.z - b.z) > 13) continue;
      const segment = makeSegment(a, b, match.clues);
      if (!segment || segment.length < 22 || segment.length > maxLength) continue;
      if (!cards.some(card => card !== a && card !== b && intersects(segment, card))) {
        candidates.push(segment);
      }
    }
  }
  candidates.sort((a, b) => a.length - b.length);
  const chosen: Segment[] = [];
  const used = new Set<Card>();
  for (const segment of candidates) {
    if (used.has(segment.a) || used.has(segment.b) || chosen.some(other => crosses(segment, other))) continue;
    chosen.push(segment);
    used.add(segment.a);
    used.add(segment.b);
    if (chosen.length === limit) break;
  }
  return chosen;
}

function previewLink(source: Card, match: RelatedCase, cards: Card[], chosen: Segment[], size: {width: number; height: number}) {
  const w = size.width < 650 ? 21 : 31;
  const h = w * .76;
  const header = size.width <= 800 ? 116 : 76;
  let best: Segment | undefined;

  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const x = THREE.MathUtils.clamp(source.x + Math.cos(angle) * (source.w + w + 64), w + 8 - size.width / 2, size.width / 2 - w - 8);
    const y = THREE.MathUtils.clamp(source.y + Math.sin(angle) * (source.h + h + 64), h + 48 - size.height / 2, size.height / 2 - h - header);
    const target = { entry: match.entry, x, y, w, h, z: source.z, hot: false };
    if (chosen.some(({b}) => Math.abs(b.x - x) < b.w + w + 5 && Math.abs(b.y - y) < b.h + h + 5)) continue;
    const segment = makeSegment(source, target, match.clues);
    if (!segment) continue;
    const overlaps = cards.filter(card => card !== source && Math.abs(card.x - x) < card.w + w + 5 && Math.abs(card.y - y) < card.h + h + 5).length;
    const intersections = chosen.filter(other => crosses(segment, other)).length;
    segment.score = overlaps * 150 + intersections * 100 + Math.abs(48 - segment.length);
    if (!best || segment.score < best.score) best = segment;
  }
  return best;
}

function showPreview(image: HTMLImageElement, card: Card, size: {width: number; height: number}) {
  const src = cachedFifthPreview(card.entry)?.src || card.entry.image;
  if (image.getAttribute('src') !== src) image.src = src;
  image.alt = card.entry.title;
  image.dataset.caseId = card.entry.id;
  image.style.left = (size.width / 2 + card.x - card.w) + 'px';
  image.style.top = (size.height / 2 - card.y - card.h) + 'px';
  image.style.width = (card.w * 2) + 'px';
  image.style.height = (card.h * 2) + 'px';
  image.hidden = false;
}

// A single draw call for all hairlines. Coverage at both edges is smoothed
// in CSS pixels, including displays where native WebGL lines round up to 1px.
const vertex=`attribute vec2 style;
varying vec2 vStyle;
void main(){vStyle=style;gl_Position=vec4(position.xy,0.,1.);}`;
const fragment=`uniform float night;
varying vec2 vStyle;
void main(){
  float a=1.-smoothstep(.05,.86,abs(vStyle.x));
  gl_FragColor=vec4(mix(vec3(.18,.23,.28),vec3(.93,.95,1.),night),a*vStyle.y);
}`;

export function CaseLinks({entries,group,night,enabled,note,preview}:{entries:Case[];preview:MutableRefObject<HTMLDivElement|null>;group:MutableRefObject<THREE.Group|null>;night:boolean;enabled:boolean;note:MutableRefObject<HTMLSpanElement|null>}){
  const invalidate=useThree(s=>s.invalidate);
  const relations = useMemo(() => buildRelations(entries), [entries]);
  const lines=useMemo(()=>{
    const geometry=new THREE.BufferGeometry();
    const positions=new THREE.BufferAttribute(new Float32Array(6*6*3),3);
    const style=new THREE.BufferAttribute(new Float32Array(6*6*2),2);
    geometry.setAttribute('position',positions);geometry.setAttribute('style',style);
    const uniforms={night:{value:0}};
    const wire=new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,
      transparent:true,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false});
    wire.forceSinglePass=true;
    const byId=new Map(entries.map(entry=>[entry.id,entry]));
    return {geometry,positions,style,uniforms,wire,byId,opacity:new Map<string,number>()};
  },[entries]);
  useEffect(()=>()=>{lines.geometry.dispose();lines.wire.dispose();},[lines]);
  useEffect(()=>{
    invalidate();
    if(!enabled&&note.current)note.current.textContent='';
    if (!enabled && preview.current) preview.current.hidden = true;
  },[night,enabled,invalidate,note,preview]);
  useFrame(({camera,size},dt)=>{
    if(!group.current||!enabled)return;
    const {byId,positions,style,geometry,uniforms}=lines;
    uniforms.night.value=night?1:0;
    const cards:Card[]=[];
    for(const mesh of group.current.children){
      const entry=byId.get(mesh.userData.entryId);
      if(!mesh.visible||!entry)continue;
      const p=mesh.userData.view as THREE.Vector3;
      const z=-p.z;
      if(!mesh.userData.interactive)continue;
      const focal=size.height*camera.projectionMatrix.elements[5]*.5/z;
      const x=p.x*focal,y=p.y*focal,w=mesh.scale.x*focal*.5,h=mesh.scale.y*focal*.5;
      const hot=mesh.userData.hovered;
      if(!hot&&(mesh.userData.fade<.3||Math.abs(x)+w>size.width*.5-5||Math.abs(y)+h>size.height*.5-6))continue;
      cards.push({x,y,w,h,z,entry,hot});
    }
    const hot = cards.find(card => card.hot);
    const chosen: Segment[] = [];
    const images = preview.current?.querySelectorAll('img');
    let visiblePreviews = 0;
    if (hot) {
      const fixedMatches = relations.get(hot.entry.id) ?? [];
      const byId = new Map(cards.map(card => [card.entry.id, card]));
      for (const match of fixedMatches) {
        const target = byId.get(match.entry.id);
        const direct = target && makeSegment(hot, target, match.clues);
        if (direct && direct.length >= 8 && !cards.some(card => card !== hot && card !== target && intersects(direct, card))) {
          chosen.push(direct);
          continue;
        }
        const fallback = previewLink(hot, match, cards, chosen, size);
        const image = images?.[visiblePreviews];
        if (fallback && image) {
          chosen.push(fallback);
          showPreview(image, fallback.b, size);
          visiblePreviews++;
        }
      }
      // Keep the list of related titles fixed even if a tightly framed view
      // has no room for every thumbnail near the hovered photograph.
      const label = fixedMatches.map(({ entry, clues }) => entry.title + '（' + clues.join(' · ') + '）').join(' / ');
      if (note.current && note.current.textContent !== label) note.current.textContent = label;
    } else {
      chosen.push(...idleSegments(cards, relations, size.width < 650 ? 3 : 6, Math.min(230, size.width * .42, size.height * .32)));
      if (note.current?.textContent) note.current.textContent = '';
    }
    if (preview.current) preview.current.hidden = visiblePreviews === 0;
    images?.forEach((image, index) => { if (index >= visiblePreviews) image.hidden = true; });
    const next=new Map<string,number>();
    let n=0;
    for(const s of chosen){
      const target=hot ? .44 : night ? .16 : .135;
      const alpha=THREE.MathUtils.damp(lines.opacity.get(s.key)??0,target,16,Math.min(dt,.05));
      if(Math.abs(alpha-target)>.004)invalidate();
      next.set(s.key,alpha);
      for(const [t,side] of [[0,-1],[0,1],[1,1],[0,-1],[1,1],[1,-1]]){
        const x=s.x+t*s.dx-side*s.dy/s.length,y=s.y+t*s.dy+side*s.dx/s.length;
        positions.setXYZ(n,x*2/size.width,y*2/size.height,0);
        style.setXY(n++,side,alpha);
      }
    }
    lines.opacity=next;
    geometry.setDrawRange(0,n);
    positions.needsUpdate=style.needsUpdate=true;
  },.5);
  return enabled?<mesh renderOrder={-10} geometry={lines.geometry} material={lines.wire} frustumCulled={false} raycast={()=>{}}/>:null;
}
