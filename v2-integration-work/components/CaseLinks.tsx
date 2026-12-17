import {useEffect,useMemo,type MutableRefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';

type Case={id:string;title:string;tags:string[];tunnelTypes?:string[]};

type Card={x:number;y:number;w:number;h:number;z:number;entry:Case;hot:boolean};
type Segment={a:Card;b:Card;x:number;y:number;dx:number;dy:number;length:number;label:string;key:string};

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

// Rank catalogue matches once. Hover selects from that fixed order using only
// photographs currently on screen.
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
    return [source.id, ranked];
  }));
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

function idleSegments(cards: Card[], relations: Map<string, RelatedCase[]>, limit: number, maxLength: number) {
  const byId = new Map(cards.map(card => [card.entry.id, card]));
  const candidates: Segment[] = [];
  for (const a of cards) {
    for (const match of relations.get(a.entry.id)?.slice(0, MAX_RELATED_CASES) ?? []) {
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

export function CaseLinks({entries,group,night,enabled,note}:{entries:Case[];group:MutableRefObject<THREE.Group|null>;night:boolean;enabled:boolean;note:MutableRefObject<HTMLSpanElement|null>}){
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
  },[night,enabled,invalidate,note]);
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
    const idle = idleSegments(cards, relations, size.width < 650 ? 3 : 6, Math.min(230, size.width * .42, size.height * .32));
    const chosen: Segment[] = [];
    if (hot) {
      // Keep an existing visible connection when entering hover. Fill any
      // remaining slots in catalogue order using the actual visible meshes.
      const previous = idle.find(segment => segment.a === hot || segment.b === hot);
      if (previous) chosen.push(previous);
      const onScreen = new Map(cards.map(card => [card.entry.id, card]));
      for (const match of relations.get(hot.entry.id) ?? []) {
        if (chosen.length >= MAX_RELATED_CASES) break;
        const target = onScreen.get(match.entry.id);
        if (!target || chosen.some(link => link.a === target || link.b === target)) continue;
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
      chosen.push(...idle);
      if (note.current?.textContent) note.current.textContent = '';
    }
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
