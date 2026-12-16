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
const haloFragment = `uniform float uTime,uHover;
varying vec2 vUv;
void main(){
  vec2 p = (vUv - .5) * 2.;
  float radius = length(p);
  float phase = fract(log(1. + radius * 4.) * 1.65 - uTime * .105);
  vec3 gold = vec3(1., .68, .14), green = vec3(.04, .68, .42);
  vec3 pink = vec3(1., .035, .55), violet = vec3(.44, .12, .64);
  vec3 colour = mix(gold, green, smoothstep(.02, .22, phase));
  colour = mix(colour, violet, smoothstep(.23, .44, phase));
  colour = mix(colour, pink, smoothstep(.44, .66, phase));
  colour = mix(colour, vec3(1., .8, .73), smoothstep(.66, .88, phase));
  colour = mix(colour, gold, smoothstep(.88, 1., phase));
  float core = smoothstep(.08, .29, radius);
  float grain = fract(sin(dot(floor(vUv * 470.), vec2(12.9898,78.233))) * 43758.5453);
  colour = mix(vec3(.034,.014,.055), colour, core) + (grain-.5)*.045;
  float alpha = 1. - smoothstep(.46 + .045 * uHover, .94, radius);
  gl_FragColor = vec4(colour, alpha);
}`;

type Props={motion:MutableRefObject<Motion>;l:Layout;modeMix:MutableRefObject<number>;views:Views;
 origin:number|null;rightProgress:MutableRefObject<number>;site:AnomalySite;onEnter:(id:string)=>void};

export default function WallAnomaly({motion,l,modeMix,views,origin,site,onEnter}:Props){
 const root=useRef<THREE.Group>(null),hitMesh=useRef<THREE.Mesh>(null),hover=useRef(false),amount=useRef(0),elapsed=useRef(0);
 const {gl}=useThree();
 const materials=useMemo(()=>{
  const uniforms={uTime:{value:0},uHover:{value:0}};
  const halo=new THREE.ShaderMaterial({vertexShader:flatVertex,fragmentShader:haloFragment,uniforms,
   transparent:true,side:THREE.DoubleSide,depthTest:true,depthWrite:false,toneMapped:false});
  const hit=new THREE.MeshBasicMaterial({transparent:true,opacity:0,colorWrite:false,depthWrite:false,side:THREE.DoubleSide});
  return {halo,hit,uniforms};
 },[]);
 useEffect(()=>()=>{materials.halo.dispose();materials.hit.dispose();gl.domElement.style.cursor='';},[materials,gl]);
 useFrame((_,dt)=>{
  if(!root.current)return;
  const mix=modeMix.current,pose=anomalyWorldPose(site,l,motion.current.progress,origin,mix);
  if(!motion.current.paused)elapsed.current+=Math.min(dt,.05);
  root.current.position.set(pose.x,pose.y,pose.z);
  root.current.quaternion.copy(views.left.quaternion);
  root.current.visible=mix>.96&&-pose.z>.4&&-pose.z<l.farDepth;
  amount.current=THREE.MathUtils.damp(amount.current,hover.current&&!motion.current.dragging?1:0,9,dt);
  root.current.scale.setScalar(1+amount.current*.1);
  materials.uniforms.uTime.value=elapsed.current;materials.uniforms.uHover.value=amount.current;
  root.current.userData.anomalyState={kind:'volumetric-black-hole',id:site.id,absoluteDepth:site.absolute,renderDepth:-pose.z,
   facing:'viewer',anchored:true,hover:amount.current,scale:root.current.scale.x,
   worldAnchor:[pose.x,pose.y,site.absolute],position:root.current.position.toArray()};
 },.5);
 const layer=(object:THREE.Object3D)=>object.layers.set(2),ignore=()=>{};
 return <group ref={root} onUpdate={layer}>
  <mesh material={materials.halo} position-z={-.04} onUpdate={layer} raycast={ignore}>
   <planeGeometry args={[1.12,1.12]}/>
  </mesh>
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
