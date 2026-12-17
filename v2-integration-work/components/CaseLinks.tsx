import {useEffect,useMemo,type MutableRefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';

type Case={id:string;title:string;tags:string[];tunnelTypes?:string[]};

type Card={x:number;y:number;w:number;h:number;z:number;entry:Case;hot:boolean};
type Segment={a:Card;b:Card;x:number;y:number;dx:number;dy:number;length:number;label:string;key:string};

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
const MAX_IDLE_CONNECTIONS = 6;
export type CaseRelations = Map<string, RelatedCase[]>;

// Build the same undirected connections for every viewport. Visibility
// determines which edges are drawn, never which cases are related.
export function buildRelations(entries: Case[]): CaseRelations {
  const frequency = new Map<string, number>();
  const relations = new Map<string, RelatedCase[]>();
  for (const entry of entries) {
    relations.set(entry.id, []);
    for (const tag of entry.tags) frequency.set(tag, (frequency.get(tag) ?? 0) + 1);
  }
  const ranked: {a: Case; b: Case; clues: string[]; score: number}[] = [];
  const ordered = [...entries].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    for (let j = i + 1; j < ordered.length; j++) {
      const b = ordered[j];
      const tags = a.tags.filter(tag => b.tags.includes(tag));
      if (!tags.length) continue;
      const sharedType = a.tunnelTypes?.find(type => b.tunnelTypes?.includes(type));
      const clues = sharedType ? [...tags, sharedType] : tags;
      const rarity = tags.reduce((sum, tag) => sum + 1 / (frequency.get(tag) ?? 1), 0);
      ranked.push({ a, b, clues, score: tags.length * 2 + Number(!!sharedType) + rarity });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  const best = new Map<string, number>();
  for (const { a, b, score } of ranked) {
    if (!best.has(a.id)) best.set(a.id, score);
    if (!best.has(b.id)) best.set(b.id, score);
  }
  for (const { a, b, clues, score } of ranked) {
    const left = relations.get(a.id)!;
    const right = relations.get(b.id)!;
    if (left.length >= MAX_RELATED_CASES || right.length >= MAX_RELATED_CASES) continue;
    // Additional links should be comparable to the cases' strongest matches.
    // Keep a weaker shared-tag link available for an otherwise isolated case.
    const strong = clues.length > 1 && score >= .85 * Math.max(best.get(a.id)!, best.get(b.id)!);
    if (!strong && left.length && right.length) continue;
    left.push({ entry: b, clues });
    right.push({ entry: a, clues });
  }
  return relations;
}

function makeSegment(a: Card, b: Card, clues: string[]): Segment | undefined {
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
    a, b, x, y, dx, dy, length: Math.hypot(dx, dy),
    label: clues.join(' · '),
    key: [a.entry.id, b.entry.id].sort().join('|'),
  };
}

function idleSegments(cards: Card[], relations: CaseRelations, size: { width: number; height: number }) {
  const byId = new Map(cards.map(card => [card.entry.id, card]));
  const candidates: Segment[] = [];
  const limit = size.width < 650 ? 4 : MAX_IDLE_CONNECTIONS;
  const maxLength = Math.min(320, size.width * .53, size.height * .43);
  for (const a of cards) {
    for (const match of relations.get(a.entry.id) ?? []) {
      const b = byId.get(match.entry.id);
      if (!b || a.entry.id >= b.entry.id || Math.abs(a.z - b.z) > 17) continue;
      const segment = makeSegment(a, b, match.clues);
      if (!segment || segment.length < 22 || segment.length > maxLength) continue;
      if (!cards.some(card => card !== a && card !== b && intersects(segment, card))) {
        candidates.push(segment);
      }
    }
  }
  candidates.sort((a, b) => a.length - b.length);
  const chosen: Segment[] = [];
  const degree = new Map<Card, number>();
  // Distribute the first pass around the viewport, then allow a second edge
  // where neighbouring matches are visible without crossing a line.
  for (const allowance of [1, 2]) {
    for (const segment of candidates) {
      if ((degree.get(segment.a) ?? 0) >= allowance || (degree.get(segment.b) ?? 0) >= allowance) continue;
      if (chosen.includes(segment) || chosen.some(other => crosses(segment, other))) continue;
      chosen.push(segment);
      degree.set(segment.a, (degree.get(segment.a) ?? 0) + 1);
      degree.set(segment.b, (degree.get(segment.b) ?? 0) + 1);
      if (chosen.length === limit) return chosen;
    }
  }
  return chosen;
}

// A single draw call for all hairlines. Coverage at both edges is smoothed
// in CSS pixels, including displays where native WebGL lines round up to 1px.
const vertex=`attribute vec2 style;
varying vec2 vStyle;
void main(){vStyle=style;gl_Position=vec4(position.xy,0.,1.);}`;
const fragment=`uniform float night;
uniform float lineHalfWidth;
varying vec2 vStyle;
void main(){
  float aa=max(.38,.5*fwidth(vStyle.x));
  float a=1.-smoothstep(lineHalfWidth-aa,lineHalfWidth+aa,abs(vStyle.x));
  gl_FragColor=vec4(mix(vec3(.18,.23,.28),vec3(.93,.95,1.),night),a*vStyle.y);
}`;

export function CaseLinks({entries,relations,group,night,enabled,note}:{entries:Case[];relations:CaseRelations;group:MutableRefObject<THREE.Group|null>;night:boolean;enabled:boolean;note:MutableRefObject<HTMLSpanElement|null>}){
  const invalidate=useThree(s=>s.invalidate);
  const lines=useMemo(()=>{
    const geometry=new THREE.BufferGeometry();
    const positions=new THREE.BufferAttribute(new Float32Array(MAX_IDLE_CONNECTIONS*6*3),3);
    const style=new THREE.BufferAttribute(new Float32Array(MAX_IDLE_CONNECTIONS*6*2),2);
    geometry.setAttribute('position',positions);geometry.setAttribute('style',style);
    const uniforms={night:{value:0},lineHalfWidth:{value:.46}};
    const wire=new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,
      transparent:true,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false});
    wire.forceSinglePass=true;
    const byId=new Map(entries.map(entry=>[entry.id,entry]));
    return {geometry,positions,style,uniforms,wire,byId,opacity:new Map<string,number>()};
  },[entries]);
  useEffect(()=>()=>{lines.geometry.dispose();lines.wire.dispose();},[lines]);
  useEffect(()=>{
    invalidate();
    if (!enabled) {
      if (note.current) note.current.textContent = '';
      for (const child of group.current?.children ?? []) child.userData.linked = false;
    }
  },[night,enabled,invalidate,note,group]);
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
      if (mesh.userData.fade < .12 && !hot) continue;
      if (Math.abs(x) - w >= size.width / 2 || Math.abs(y) - h >= size.height / 2) continue;
      cards.push({x,y,w,h,z,entry,hot});
    }
    const hot = cards.find(card => card.hot);
    const chosen: Segment[] = [];
    if (hot) {
      const onScreen = new Map(cards.map(card => [card.entry.id, card]));
      for (const match of relations.get(hot.entry.id) ?? []) {
        const target = onScreen.get(match.entry.id);
        if (!target) continue;
        const direct = makeSegment(hot, target, match.clues);
        if (!direct || direct.length < 8) continue;
        // Both endpoints must actually be in view, including when a photo is
        // partly cropped by the viewport.
        const halfWidth = size.width / 2;
        const halfHeight = size.height / 2;
        if (Math.max(Math.abs(direct.x), Math.abs(direct.x + direct.dx)) >= halfWidth
          || Math.max(Math.abs(direct.y), Math.abs(direct.y + direct.dy)) >= halfHeight) continue;
        if (cards.some(card => card !== hot && card !== target && intersects(direct, card))) continue;
        chosen.push(direct);
      }
      const label = chosen.map(link => {
        const target = link.a === hot ? link.b : link.a;
        return target.entry.title + '（' + link.label + '）';
      }).join(' / ');
      if (note.current && note.current.textContent !== label) note.current.textContent = label;
    } else {
      chosen.push(...idleSegments(cards, relations, size));
      if (note.current?.textContent) note.current.textContent = '';
    }
    const linkedIds = hot && !night ? new Set(chosen.map(edge => edge.a === hot ? edge.b.entry.id : edge.a.entry.id)) : null;
    for (const child of group.current.children) {
      const linked = linkedIds?.has(child.userData.entryId) ?? false;
      if (child.userData.linked !== linked) {
        child.userData.linked = linked;
        invalidate();
      }
    }
    const next=new Map<string,number>();
    let n=0;
    const aaExtent = 1.5;
    uniforms.lineHalfWidth.value = hot ? .33 : .46;
    for(const s of chosen){
      const target=hot ? .44 : night ? .19 : .16;
      const alpha=THREE.MathUtils.damp(lines.opacity.get(s.key)??0,target,16,Math.min(dt,.05));
      if(Math.abs(alpha-target)>.004)invalidate();
      next.set(s.key,alpha);
      for(const [t,side] of [[0,-1],[0,1],[1,1],[0,-1],[1,1],[1,-1]]){
        const x=s.x+t*s.dx-side*aaExtent*s.dy/s.length,y=s.y+t*s.dy+side*aaExtent*s.dx/s.length;
        positions.setXYZ(n,x*2/size.width,y*2/size.height,0);
        style.setXY(n++,side*aaExtent,alpha);
      }
    }
    lines.opacity=next;
    geometry.setDrawRange(0,n);
    positions.needsUpdate=style.needsUpdate=true;
  },.5);
  return enabled?<mesh renderOrder={-10} geometry={lines.geometry} material={lines.wire} frustumCulled={false} raycast={()=>{}}/>:null;
}
