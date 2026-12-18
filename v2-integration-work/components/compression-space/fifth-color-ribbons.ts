import * as THREE from 'three';
import {FIFTH_SPACE,type ArchiveFrame} from './fifth-layout';
import {createColorStripTexture} from './fifth-color-palette';
import {FIFTH_COLOR_STYLE} from './fifth-color-optics';
import {clueInkShader,clueColorWords} from './fifth-clue-palette';
import {FIFTH_HOVER} from './fifth-hover-layers';

const vertexShader=`
attribute vec3 lane;
attribute vec2 optics;
varying vec2 vStrip;
varying vec3 vLane;
varying vec2 vOptics;
void main(){
  vStrip=uv;
  vLane=lane;
  vOptics=optics;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}
`;

const fragmentShader=`
uniform sampler2D uStrips;
uniform float uRows,uReveal,uSelectedTunnel,uSelectedLocalDepth,uFrontBlend,uClueSurface;
varying vec2 vStrip;
varying vec3 vLane;
varying vec2 vOptics;

${clueInkShader}
void main(){
  // Convert the perspective-interpolated position back to the original
  // projected depth interval, including while the camera moves.
  float depth=clamp(vStrip.y/mix(vOptics.x,1.0,vStrip.y),0.0,1.0);
  if(uClueSurface>.5){
    vec4 shade=clueInk(vec3(0.0),vStrip,depth,vLane.z);
    float light=mix(.74,1.04,clamp(vStrip.x,0.0,1.0));
    float sameLane=1.0-step(.1,abs(vLane.z-uSelectedTunnel));
    float forward=1.0-step(uSelectedLocalDepth,depth*(vLane.y-1.0)+.5);
    float fade=mix(1.0,${FIFTH_HOVER.frontOpacity.toFixed(3)},sameLane*forward*uFrontBlend);
    gl_FragColor=vec4(shade.rgb*light,fade*uReveal);
    #include <colorspace_fragment>
    return;
  }
  float slot=depth*(vLane.y-1.0);
  float lower=floor(slot);
  float upper=min(lower+1.0,vLane.y-1.0);
  float fraction=slot-lower;
  float offset=(vStrip.x-.5)*.25;
  vec4 a=texture2D(uStrips,vec2(clamp(.50+.47*fraction+offset,0.0,1.0),(vLane.x+lower+.5)/uRows));
  vec4 b=texture2D(uStrips,vec2(clamp(.03+.47*fraction+offset,0.0,1.0),(vLane.x+upper+.5)/uRows));
  // Adjacent image samples meet on one continuous face. The small transition
  // stays across the fibres so the length and silhouettes stay sharp.
  float feather=clamp(.5*fwidth(slot),.17,.49);
  vec4 pigment=mix(a,b,smoothstep(.5-feather,.5+feather,fraction));
  float exposure=1.0-${FIFTH_COLOR_STYLE.depthExposure.toFixed(3)}*smoothstep(.18,.94,depth);
  float sameLane=1.0-step(.1,abs(vLane.z-uSelectedTunnel));
  float forward=1.0-step(uSelectedLocalDepth,slot+.5);
  float fade=mix(1.0,${FIFTH_HOVER.frontOpacity.toFixed(3)},sameLane*forward*uFrontBlend);
  gl_FragColor=vec4(pigment.rgb*exposure,mix(vOptics.y,1.0,pigment.a)*fade*uReveal);
  #include <colorspace_fragment>
}
`;

export function createColorRibbons(frames: ArchiveFrame[], tunnelIds: Map<string,number>,
  selection: Pick<THREE.ShaderMaterial['uniforms'],'uSelectedTunnel'|'uSelectedLocalDepth'|'uFrontBlend'>, clue=false) {
  const lanes=new Map<string,ArchiveFrame[]>();
  for(const frame of frames){
    const lane=lanes.get(frame.channelId);
    if(lane)lane.push(frame);
    else lanes.set(frame.channelId,[frame]);
  }

  const vertices:number[]=[], uv:number[]=[], ids:number[]=[], optics:number[]=[], indices:number[]=[];
  const strips=[];
  for(const [id,lane] of lanes){
    lane.sort((a,b)=>a.depthIndex-b.depthIndex);
    const near=lane[0], far=lane[lane.length-1];
    const firstRow=strips.length;
    for(const frame of lane)strips.push(frame.colorStroke);
    const ratio=(FIFTH_SPACE.cameraZ-near.position.z)/(FIFTH_SPACE.cameraZ-far.position.z);
    const tunnel=tunnelIds.get(id)!;

    // Draw the four projected strips from continuous corner rails. Real case
    // slots and their planes are still used for picking and displaying photos.
    for(let edge=0;edge<4;edge++){
      const next=(edge+1)%4;
      const base=vertices.length/3;
      for(const point of [near.corners[edge],near.corners[next],far.corners[next],far.corners[edge]]){
        vertices.push(point.x,point.y,point.z);
        ids.push(firstRow,lane.length,tunnel);
        optics.push(ratio,near.opacity);
      }
      uv.push(0,0,1,0,1,1,0,1);
      // Outward winding lets the transparent material paint the farther
      // interior first, then the nearer face that passes in front of it.
      indices.push(base,base+2,base+1,base,base+3,base+2);
    }
  }

  const texture=createColorStripTexture(strips);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('lane',new THREE.Float32BufferAttribute(ids,3));
  geometry.setAttribute('optics',new THREE.Float32BufferAttribute(optics,2));
  geometry.setIndex(indices);
  const material=new THREE.ShaderMaterial({vertexShader,fragmentShader,
    uniforms:{...selection,uStrips:{value:texture},uRows:{value:Math.max(1,strips.length)},uReveal:{value:0},uClueSurface:{value:clue?1:0},uClueLaneIds:{value:clueColorWords.map(word=>tunnelIds.get(word)??-100)}},
    transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,forceSinglePass:false,toneMapped:false});
  return {geometry,material,texture};
}
