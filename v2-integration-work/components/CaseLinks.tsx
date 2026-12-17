import {useEffect,useMemo,type MutableRefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';

type Case={id:string;tags:string[];tunnelTypes?:string[]};
type Item={entry:Case;position:[number,number,number]};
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

function pairs(cards:Card[],size:{width:number;height:number},previous:Map<string,number>){
  const candidates:Segment[]=[];
  const max=Math.min(250,size.width*.42,size.height*.34);
  for(let i=0;i<cards.length;i++){
    const a=cards[i];
    for(let j=i+1;j<cards.length;j++){
      const b=cards[j];
      if(Math.abs(a.z-b.z)>13)continue;
      const vx=b.x-a.x,vy=b.y-a.y;
      const gapX=Math.abs(vx)-a.w-b.w,gapY=Math.abs(vy)-a.h-b.h;
      if(Math.max(gapX,gapY)<24)continue;
      const clues=commonClues(a.entry,b.entry);
      if(!clues.length)continue;
      // Trace a centre-to-centre ray, ending just clear of each image edge.
      const edge=(r:Card)=>Math.min((r.w+3)/Math.abs(vx),(r.h+3)/Math.abs(vy));
      const from=edge(a),to=1-edge(b);
      const x=a.x+vx*from,y=a.y+vy*from,dx=vx*(to-from),dy=vy*(to-from);
      const length=Math.hypot(dx,dy);
      if(length<22||length>max)continue;
      const key=a.entry.id+'|'+b.entry.id;
      const strength=b.entry.tags.includes(clues[1])?1.4:1;
      const score=(length+Math.abs(a.z-b.z)*3)/strength*(previous.has(key) ? .78 : 1);
      const s={a,b,x,y,dx,dy,length,key,label:clues.join(' · '),score};
      if(!cards.some(c=>c!==a&&c!==b&&intersects(s,c)))candidates.push(s);
    }
  }
  candidates.sort((a,b)=>Number(b.a.hot||b.b.hot)-Number(a.a.hot||a.b.hot)||a.score-b.score);
  const chosen:Segment[]=[],used=new Set<Card>();
  for(const edge of candidates){
    if(used.has(edge.a)||used.has(edge.b)||chosen.some(s=>crosses(edge,s)))continue;
    chosen.push(edge);used.add(edge.a);used.add(edge.b);
    if(chosen.length===(size.width<650?3:6))break;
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

export function CaseLinks({items,group,night,enabled,note}:{items:Item[];group:MutableRefObject<THREE.Group|null>;night:boolean;enabled:boolean;note:MutableRefObject<HTMLSpanElement|null>}){
  const invalidate=useThree(s=>s.invalidate);
  const lines=useMemo(()=>{
    const geometry=new THREE.BufferGeometry();
    const positions=new THREE.BufferAttribute(new Float32Array(6*6*3),3);
    const style=new THREE.BufferAttribute(new Float32Array(6*6*2),2);
    geometry.setAttribute('position',positions);geometry.setAttribute('style',style);
    const uniforms={night:{value:0}};
    const wire=new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,
      transparent:true,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false});
    wire.forceSinglePass=true;
    const entries=new Map(items.map(({entry})=>[entry.id,entry]));
    return {geometry,positions,style,uniforms,wire,entries,opacity:new Map<string,number>()};
  },[items]);
  useEffect(()=>()=>{lines.geometry.dispose();lines.wire.dispose();},[lines]);
  useEffect(()=>{
    invalidate();
    if(!enabled&&note.current)note.current.textContent='';
  },[night,enabled,invalidate,note]);
  useFrame(({camera,size},dt)=>{
    if(!group.current||!enabled)return;
    const {entries,positions,style,geometry,uniforms}=lines;
    uniforms.night.value=night?1:0;
    const cards:Card[]=[];
    for(const mesh of group.current.children){
      const entry=entries.get(mesh.userData.entryId);
      if(!mesh.visible||!entry)continue;
      const p=mesh.userData.view as THREE.Vector3;
      const z=-p.z;
      if(z<3.5||z>30)continue;
      const focal=size.height*camera.projectionMatrix.elements[5]*.5/z;
      const x=p.x*focal,y=p.y*focal,w=mesh.scale.x*focal*.5,h=mesh.scale.y*focal*.5;
      if(Math.abs(x)+w>size.width*.5-5||Math.abs(y)+h>size.height*.5-6)continue;
      cards.push({x,y,w,h,z,entry,hot:mesh.userData.hovered});
    }
    const chosen=pairs(cards,size,lines.opacity);
    const active=chosen.find(s=>s.a.hot||s.b.hot);
    const label=active?'共同线索　'+active.label:'';
    if(note.current&&note.current.textContent!==label)note.current.textContent=label;
    const next=new Map<string,number>();
    let n=0;
    for(const s of chosen){
      const target=active===s ? .48 : active ? .075 : night ? .21 : .17;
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
