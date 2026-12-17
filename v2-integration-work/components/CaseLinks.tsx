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

function pairs(cards:Card[],size:{width:number;height:number},previous:Map<string,number>,flat:boolean){
  const candidates:Segment[]=[];
  const max=Math.min(230,size.width*.42,size.height*.32);
  for(let i=0;i<cards.length;i++){
    const a=cards[i];
    for(let j=i+1;j<cards.length;j++){
      const b=cards[j];
      const hot=a.hot||b.hot;
      if(!hot&&(flat||Math.abs(a.z-b.z)>13))continue;
      const vx=b.x-a.x,vy=b.y-a.y;
      const gapX=Math.abs(vx)-a.w-b.w,gapY=Math.abs(vy)-a.h-b.h;
      if(Math.max(gapX,gapY)<(hot?6:24))continue;
      const clues=commonClues(a.entry,b.entry);
      if(hot&&!clues.length){
        const tag=a.entry.tags.find(t=>b.entry.tags.includes(t));
        const type=a.entry.tunnelTypes?.find(t=>b.entry.tunnelTypes?.includes(t));
        if(tag||type)clues.push((tag||type)!);
      }
      if(!clues.length)continue;
      const edge=(r:Card)=>Math.min((r.w+2)/Math.abs(vx),(r.h+2)/Math.abs(vy));
      const from=edge(a),to=1-edge(b);
      const x=a.x+vx*from,y=a.y+vy*from,dx=vx*(to-from),dy=vy*(to-from);
      const length=Math.hypot(dx,dy);
      if(length<(hot?2:22)||length>(hot?Math.max(max,size.width*.53):max))continue;
      const key=a.entry.id+'|'+b.entry.id;
      const score=(length+Math.abs(a.z-b.z)*3+70)/(clues.length===2?2:1)*(previous.has(key) ? .83 : 1);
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

// If the related case is off screen (including a single filtered result),
// show a small, non-interactive preview of a real match beside the source.
function previewLink(a:Card,cards:Card[],entries:Case[],size:{width:number;height:number},preview:HTMLImageElement){
  let partner:Case|undefined,clues:string[]=[];
  for(const entry of entries){
    if(entry.id===a.entry.id)continue;
    const tags=a.entry.tags.filter(t=>entry.tags.includes(t));
    const type=a.entry.tunnelTypes?.find(t=>entry.tunnelTypes?.includes(t));
    const shared=type?[...tags,type]:tags;
    if(shared.length>clues.length){partner=entry;clues=shared;}
  }
  if(!partner){preview.hidden=true;return;}
  const src=cachedFifthPreview(partner)?.src||partner.image;
  const w=size.width<650?24:34,h=w*.76;
  const top=(size.width<=800?116:76)-size.height/2;
  const sides=[1,-1].sort((i,j)=>(i-j)*a.x);
  let best:Segment|undefined;
  for(const horizontal of [true,false]){
    for(const sign of sides){
      const cx=THREE.MathUtils.clamp(a.x+(horizontal?sign*(a.w+w+52):0),w+10-size.width/2,size.width/2-w-10);
      const cy=THREE.MathUtils.clamp(a.y+(horizontal?0:sign*(a.h+h+52)),h+48-size.height/2,-top-h);
      const b={entry:partner,w,h,x:cx,y:cy,z:a.z,hot:false};
      const vx=cx-a.x,vy=cy-a.y;
      const edge=(r:Card)=>Math.min((r.w+2)/Math.abs(vx),(r.h+2)/Math.abs(vy));
      const from=edge(a),to=1-edge(b);
      if(to<=from)continue;
      const x=a.x+vx*from,y=a.y+vy*from,dx=vx*(to-from),dy=vy*(to-from);
      const length=Math.hypot(dx,dy);
      const score=cards.filter(c=>Math.abs(c.x-cx)<c.w+w+3&&Math.abs(c.y-cy)<c.h+h+3).length*100+Math.round(Math.abs(52-length));
      if(!best||score<best.score)best={a,b,x,y,dx,dy,length,key:'preview-'+a.entry.id,label:clues.slice(0,2).join(' · '),score};
    }
  }
  if(!best){preview.hidden=true;return;}
  if(preview.getAttribute('src')!==src)preview.src=src;
  preview.alt=partner.title;
  preview.style.cssText='left:'+(best.b.x+size.width/2-w)+'px;top:'+(size.height/2-best.b.y-h)+'px;width:'+2*w+'px;height:'+2*h+'px';
  preview.hidden=false;
  return best;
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

export function CaseLinks({entries,group,night,enabled,note,preview}:{entries:Case[];preview:MutableRefObject<HTMLImageElement|null>;group:MutableRefObject<THREE.Group|null>;night:boolean;enabled:boolean;note:MutableRefObject<HTMLSpanElement|null>}){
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
    const byId=new Map(entries.map(entry=>[entry.id,entry]));
    return {geometry,positions,style,uniforms,wire,byId,opacity:new Map<string,number>()};
  },[entries]);
  useEffect(()=>()=>{lines.geometry.dispose();lines.wire.dispose();},[lines]);
  useEffect(()=>{
    invalidate();
    if(!enabled&&note.current)note.current.textContent='';
    if(!enabled&&preview.current)preview.current.hidden=true;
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
    const chosen=pairs(cards,size,lines.opacity,!group.current.userData.period);
    const hot=cards.find(c=>c.hot);
    let active=chosen.find(s=>s.a.hot||s.b.hot);
    if(preview.current){
      if(hot&&!active){
        active=previewLink(hot,cards,entries,size,preview.current);
        if(active)chosen.splice(0,chosen.length,active);
      }else preview.current.hidden=true;
    }
    const label=active?'共同线索　'+active.label:'';
    if(note.current&&note.current.textContent!==label)note.current.textContent=label;
    const next=new Map<string,number>();
    let n=0;
    for(const s of chosen){
      const target=active===s ? .47 : active ? .05 : night ? .16 : .135;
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
