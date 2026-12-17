import {useEffect,useMemo,useRef,type MutableRefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';
import type {Layout} from './model-tuned';
import type {Motion} from './WorldTuned';
import type {AnomalySite} from './anomaly-sites';
import type {Views} from './views-tuned';
import {anomalyWorldPose} from './world-anchors';

export const WALL_ANOMALY={height:.95,wallRecess:0,planeSize:1.4,wallTilt:0};
const flatVertex=`varying vec2 vUv;varying vec3 vLocal;
void main(){vUv=uv;vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const haloFragment=`uniform float uTime,uHover,uDay,uSeed;
uniform vec3 uInner,uEdge,uBand;
varying vec2 vUv;
void main(){
  vec2 p=(vUv-.5)*2.;
  float r=length(p), a=atan(p.y,p.x);
  float breath=.5+.5*sin(uTime*1.65+uSeed);
  float d=max(0.,r-.318);
  float glow=exp(-d*(7.8-1.6*breath));
  float arc=exp(-abs(r-.326)*55.);
  float alpha=(.66*glow+.36*arc)*(.95+.15*sin(a*3.+uTime))*(1.+.28*uHover);
  vec3 tint=mix(uInner,uEdge,.5+.5*cos(a*2.-uTime*.65));
  tint=mix(tint,uBand,glow*.48);
  tint=mix(tint,tint*.73,uDay);
  gl_FragColor=vec4(tint,clamp(alpha*(1.-smoothstep(.7,1.,r)),0.,1.));
}`;
const diskFragment=`uniform float uTime,uHover,uDay;uniform vec3 uInner,uBand,uEdge;varying vec3 vLocal;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
void main(){
 float radius=length(vLocal.xy),r=clamp((radius-.225)/.475,0.,1.);
 float angle=atan(vLocal.y,vLocal.x),turn=angle-uTime*.16;
 vec2 swirl=vec2(cos(turn),sin(turn));
 float turbulence=noise(swirl*9.+r*35.)*.6+noise(swirl*29.-r*81.)*.4;
 float bands=.58+.21*sin(r*365.+turbulence*7.-uTime*.25)+.13*sin(r*719.+turbulence*11.);
 float hot=pow(1.-r,.8),doppler=.72+.38*(.5+.5*sin(angle+.7));
 float fade=smoothstep(.225,.242,radius)*(1.-smoothstep(.56,.7,radius));
 float ribbon=.5+.5*cos(r*36.+turbulence*2.-uTime*.5);
 vec3 fire=mix(uInner,uBand,.44+.45*ribbon);
 vec3 night=mix(fire,vec3(1.,.98,.9),hot*.8+.17*ribbon);
 vec3 day=mix(vec3(.17,.065,.32),mix(uInner,uEdge,ribbon)*.78,ribbon*.83);
 vec3 colour=mix(night,day,uDay)*(.82+.33*bands+.1*uHover);
 gl_FragColor=vec4(colour,clamp(fade*(.58+.28*turbulence+.24*ribbon)*doppler,0.,1.));
}`;
const sphereVertex=`varying vec3 vNormal;
void main(){vNormal=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
// Each portal has a stable palette and silhouette along the journey.
const planets = [
  [1.10, '#68073c', '#ff50a3', '#fff2ad', '#06b484'],
  [.92, '#1e2088', '#098a93', '#ffcef2', '#ff8450'],
  [1.19, '#76f5c8', '#532b9b', '#ebff67', '#ff59c6'],
  [1.00, '#3c125b', '#ef55be', '#ffe8c4', '#ff7535'],
  [1.14, '#124c46', '#ff9456', '#ffd6ff', '#5df2dd'],
] as const;
const sphereFragment = `uniform float uTime,uSeed;
uniform vec3 uCore,uInner,uBand,uEdge;
varying vec3 vNormal;
void main(){
  vec3 n=normalize(vNormal);
  float t=uTime*.42+uSeed;
  vec2 drift=.065*vec2(cos(t),sin(t*.85));
  float r=length(n.xy-drift*n.z);
  float phase=r+.055*sin(t*1.5-4.*r);
  // Repeating bands move from the opening to the outer rim without hover.
  float flow=18.5*r-2.55*uTime+uSeed;
  float wave=.5+.5*cos(flow);
  float ripple=.5+.5*cos(flow-1.3);
  vec3 c=mix(uCore,uInner,smoothstep(.19,.53,phase));
  c=mix(c,uBand,smoothstep(.48,.67,phase));
  c=mix(c,uEdge,smoothstep(.75,.94,phase));
  float silk=exp(-pow(abs(phase-.615)*22.,2.));
  c=mix(c,vec3(1.,.95,.83),silk*.52);
  c=mix(c,uInner,.43*smoothstep(.45,.86,wave)*smoothstep(.13,.43,r));
  c=mix(c,uBand,.52*smoothstep(.50,.96,ripple)*smoothstep(.16,.55,r));
  float rim=pow(1.-abs(n.z),1.7);
  float pulse=.5+.5*sin(2.5*t-6.*r);
  c+=uInner*(.14+.10*pulse)+uBand*(.22*silk);
  c=mix(c,vec3(1.,.995,.92),.86*rim+.16*pulse*smoothstep(.56,.95,r));
  gl_FragColor=vec4(c,1.);
}`;

type Props={motion:MutableRefObject<Motion>;l:Layout;modeMix:MutableRefObject<number>;views:Views;
 origin:number|null;rightProgress:MutableRefObject<number>;site:AnomalySite;onEnter:(id:string)=>void};

export default function WallAnomaly({motion,l,modeMix,views,origin,site,onEnter}:Props){
 const root=useRef<THREE.Group>(null),hitMesh=useRef<THREE.Mesh>(null),hover=useRef(false),amount=useRef(0),elapsed=useRef(0);
 const {gl}=useThree();
 const index=Number(site.id.split('-')[1])-1;
 const [scale,core,inner,band,edge]=planets[index%planets.length];
 const materials=useMemo(()=>{
  const tint=(hex:string)=>({value:new THREE.Color(hex).convertLinearToSRGB()});
  const uniforms={uDay:{value:motion.current.dark?0:1},uTime:{value:0},uHover:{value:0},uSeed:{value:index*1.7},
    uCore:tint(core),uInner:tint(inner),uBand:tint(band),uEdge:tint(edge)};
  const halo=new THREE.ShaderMaterial({vertexShader:flatVertex,fragmentShader:haloFragment,uniforms,
   transparent:true,side:THREE.DoubleSide,depthTest:true,depthWrite:false,toneMapped:false,blending:THREE.NormalBlending});
  const disk=new THREE.ShaderMaterial({vertexShader:flatVertex,fragmentShader:diskFragment,uniforms,
   transparent:true,side:THREE.DoubleSide,depthTest:true,depthWrite:false,toneMapped:false,blending:THREE.NormalBlending});
  const sphere=new THREE.ShaderMaterial({vertexShader:sphereVertex,fragmentShader:sphereFragment,uniforms,depthWrite:true,toneMapped:false});
  const hit=new THREE.MeshBasicMaterial({transparent:true,opacity:0,colorWrite:false,depthWrite:false,side:THREE.DoubleSide});
  return {halo,disk,sphere,hit,uniforms};
 },[index,core,inner,band,edge]);
 useEffect(()=>()=>{materials.halo.dispose();materials.disk.dispose();materials.sphere.dispose();materials.hit.dispose();gl.domElement.style.cursor='';},[materials,gl]);
 useFrame((_,dt)=>{
  if(!root.current)return;
  const mix=modeMix.current,pose=anomalyWorldPose(site,l,motion.current.progress,origin,mix);
  if(!motion.current.paused)elapsed.current+=Math.min(dt,.05);
  root.current.position.set(pose.x,pose.y,pose.z);
  root.current.quaternion.copy(views.left.quaternion);
  root.current.visible=mix>.96&&-pose.z>.4&&-pose.z<l.farDepth;
  amount.current=THREE.MathUtils.damp(amount.current,hover.current&&!motion.current.dragging?1:0,9,dt);
  root.current.scale.setScalar(scale*(1+amount.current*.1));
  materials.uniforms.uDay.value=THREE.MathUtils.damp(materials.uniforms.uDay.value,motion.current.dark?0:1,12,dt);
  materials.uniforms.uTime.value=elapsed.current;materials.uniforms.uHover.value=amount.current;
  root.current.userData.anomalyState={kind:'volumetric-black-hole',id:site.id,absoluteDepth:site.absolute,renderDepth:-pose.z,
   facing:'viewer',anchored:true,hover:amount.current,scale:root.current.scale.x,
   worldAnchor:[pose.x,pose.y,site.absolute],position:root.current.position.toArray()};
 },.5);
 const layer=(object:THREE.Object3D)=>object.layers.set(2),ignore=()=>{};
 return <group ref={root} onUpdate={layer}>
  <mesh material={materials.halo} position-z={-.04} onUpdate={layer} raycast={ignore}>
   <planeGeometry args={[1.4,1.4]}/>
  </mesh>
  <mesh material={materials.sphere} onUpdate={layer} raycast={ignore}>
   <sphereGeometry args={[.225,48,32]}/>
  </mesh>
  <group rotation-z={.42} onUpdate={layer}>
   <mesh material={materials.disk} rotation-x={1.19} onUpdate={layer} raycast={ignore}>
    <ringGeometry args={[.225,.7,160,4]}/>
   </mesh>
  </group>
  <mesh ref={hitMesh} material={materials.hit} position-z={.01} onUpdate={layer}
   userData={{anomaly:true,anomalyId:site.id,viewSide:site.side,portalWidth:1.4,portalHeight:.95}}
   raycast={(ray,hits)=>{if(root.current?.visible&&hitMesh.current)THREE.Mesh.prototype.raycast.call(hitMesh.current,ray,hits);}}
   onPointerOver={event=>{event.stopPropagation();hover.current=true;gl.domElement.style.cursor='pointer';}}
   onPointerOut={()=>{hover.current=false;gl.domElement.style.cursor='';}}
   onClick={event=>{event.stopPropagation();if(event.delta>6||motion.current.dragging||motion.current.spaceOpen)return;hover.current=false;gl.domElement.style.cursor='';onEnter(site.id);}}>
   <planeGeometry args={[1.4,.95]}/>
  </mesh>
 </group>;
}
