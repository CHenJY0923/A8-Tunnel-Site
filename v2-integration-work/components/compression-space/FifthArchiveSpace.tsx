'use client';
import {memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type MutableRefObject,type CSSProperties} from 'react';
import {Canvas,useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';
import type {ArchiveDestination} from './archive-destinations';
import type {Case} from './model-tuned';
import {cachedFifthPreview,loadFifthPreview,warmFifthPreviews,type FifthPreview} from './fifth-preview-cache';
import {cachedHomePhoto} from './home-photo-atlas';
import {archiveFrames,FIFTH_SPACE,segmentDistance,type ArchiveFrame} from './fifth-layout';
import {FIFTH_COLOR_STYLE,frameVertex,frameFragment} from './fifth-color-optics';
import {createColorStripTexture} from './fifth-color-palette';
import {clueTints,clueColorWords} from './fifth-clue-palette';
import {createColorRibbons} from './fifth-color-ribbons';
import type {Motion} from './WorldTuned';
import TimeTunnelTransit from './TimeTunnelTransit';
import FifthTopNavigation from './FifthTopNavigation';
import ClueScaleController from './ClueScaleController';
import {initialPortalClip,TRAVEL_DISTANCE,type PortalAnchor,type TransitState} from './time-tunnel';
import './fifth-space.css';
import {FIFTH_HOVER,coverUV} from './fifth-hover-layers';
import {createFramePicker} from './fifth-picking';
import {createColorFramePicker} from './fifth-color-picking';
import {clueLayout,clueFrameCapacity,CLUE_DENSITY,CLUE_SECONDS,type ClueScale} from './fifth-clue';
import ClueRelations from './ClueRelations';
import ClueExplorer from './ClueExplorer';
import {ArchiveDetailCard} from './ArchiveChrome';
export {FIFTH_HOVER} from './fifth-hover-layers';
const FRAME_STROKE_PIXELS=1;

type DraftPreview={src:string;image:HTMLCanvasElement;aspect:number};
type FramePreview=FifthPreview|DraftPreview;
const draftPreviews=new Map<string,DraftPreview>();
function draftPreview(entry:Case) {
  const key=entry.id+'|'+entry.image;
  const cached=draftPreviews.get(key);
  if(cached)return cached;
  const photo=cachedHomePhoto(entry.id);
  if(!photo)return null;
  const image=document.createElement('canvas');
  image.width=photo.width;image.height=photo.height;
  const ctx=image.getContext('2d');
  if(!ctx)return null;
  ctx.drawImage(photo.image,photo.x,photo.y,photo.width,photo.height,0,0,image.width,image.height);
  const preview={image,aspect:image.width/image.height,src:image.toDataURL('image/webp',.82)};
  draftPreviews.set(key,preview);
  if(draftPreviews.size>40)draftPreviews.delete(draftPreviews.keys().next().value!);
  return preview;
}

type Input={x:number;y:number;inside:boolean;revision:number;manual:number|null;click:boolean;keyboard:boolean;zoom:number};
const filledImageFragment=`
uniform sampler2D uImage;uniform vec2 uCover;varying vec2 vUv;
void main(){
 vec2 uv=(vUv-0.5)*uCover+0.5;
 gl_FragColor=vec4(texture2D(uImage,uv).rgb,1.0);
 #include <colorspace_fragment>
}`;
const imageVertex='varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';

const Frames=memo(function Frames({items,input,root,transit,onActive,onInspect,detailOpen,mode,focus,onLayout,onSettled,onFramesReady,clueScale,clueNight}:{items:ArchiveDestination[];input:MutableRefObject<Input>;
  onInspect:(item:ArchiveDestination)=>void;detailOpen:boolean;
  clueNight:boolean;
  clueScale:ClueScale;mode:'color'|'clue';focus:string|null;onLayout:(value:ReturnType<typeof clueLayout>)=>void;onSettled:()=>void;onFramesReady:()=>void;
  transit:MutableRefObject<TransitState>;
  root:MutableRefObject<HTMLDivElement|null>;onActive:(frame:ArchiveFrame|null)=>void}){
  const {camera,size,gl,scene,invalidate}=useThree();
  const colorFrames=useMemo(()=>archiveFrames(items,size.width/size.height),[items,size.width,size.height]);
  const baseFrames=useMemo(()=>clueFrameCapacity(colorFrames),[colorFrames]);
  const clue=useMemo(()=>clueLayout(baseFrames,size.width/size.height,clueScale,size.height,items),[baseFrames,size.width,size.height,clueScale,items]);
  useEffect(()=>onLayout(clue),[clue,onLayout]);
  const frames=useMemo(()=>baseFrames.map(f=>({...f,position:f.position.clone(),quaternion:f.quaternion.clone(),corners:f.corners.map(c=>c.clone())})),[baseFrames]);
  const layoutMix=useRef(0),wasMoving=useRef(false);
  const layoutDirty=useRef(true);
  const pointerChangedLayout=useRef<typeof clue|null>(null);
  const lastReportedMode=useRef<string|null>(null);
  const lastReportedFocus=useRef<string|null>(null);
  useEffect(()=>{layoutDirty.current=true;invalidate();},[clue,baseFrames,focus,clueNight,mode,invalidate]);
  const reflow=useRef<{layout:ReturnType<typeof clueLayout>;progress:number;from:ArchiveFrame[];opacities:number[]}>({layout:clue,progress:1,from:[],opacities:[]});
  const transform=useMemo(()=>new THREE.Object3D(),[]);
  const tunnelIds=useMemo(()=>new Map([...new Set([...frames.map(f=>f.channelId),...clue.anchors.map(a=>a.id)])].map((id,i)=>[id,i])),[frames]);
  const picker=useMemo(()=>createFramePicker(frames),[frames]);
  useEffect(()=>()=>picker.dispose(),[picker]);
  const colorPicker=useMemo(()=>createColorFramePicker(colorFrames),[colorFrames]);
  const current=useRef<number|null>(null);
  const inputRevision=useRef(-1),manual=useRef<number|null>(null);
  const lastCameraZ=useRef(FIFTH_SPACE.cameraZ);
  const expanded=useRef<THREE.Mesh>(null);
  const pendingImages=useRef(new Set<string>());
  const unavailableImages=useRef(new Set<string>());
  const sourceCache=useRef(new Map<string,{texture:THREE.Texture;aspect:number;src:string}>());
  const liveSpace=useRef(true);
  const preparedFrames=useRef<typeof colorFrames|null>(null);
  const geometry=useMemo(()=>{
    // Rasterize only four border bands, not hundreds of full transparent
    // interiors. All bands keep real perspective depth.
    const geometry=new THREE.BufferGeometry();
    const positions:number[]=[],insets:number[]=[],triangleIndices:number[]=[];
    const bands=[
      [[-.5,-.5,0,0],[-.5,-.5,1,0],[-.5,.5,1,0],[-.5,.5,0,0]],
      [[.5,-.5,-1,0],[.5,-.5,0,0],[.5,.5,0,0],[.5,.5,-1,0]],
      [[-.5,-.5,0,0],[.5,-.5,0,0],[.5,-.5,0,1],[-.5,-.5,0,1]],
      [[-.5,.5,0,-1],[.5,.5,0,-1],[.5,.5,0,0],[-.5,.5,0,0]],
    ];
    bands.forEach((band,i)=>{band.forEach(([x,y,ix,iy])=>{positions.push(x,y,0);insets.push(ix,iy);});
      const n=i*4;triangleIndices.push(n,n+1,n+2,n,n+2,n+3);});
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('inset',new THREE.Float32BufferAttribute(insets,2));geometry.setIndex(triangleIndices);
    const colors=new Float32Array(frames.length*3);
    // Pack identity into one attribute to stay within WebGL vertex-attribute
    // limits alongside the four locations consumed by instanceMatrix.
    const identities=new Float32Array(frames.length*3),depths=new Float32Array(frames.length),styles=new Float32Array(frames.length*2),strokes=new Float32Array(frames.length*2);
    frames.forEach((frame,i)=>{
      frame.colorStroke.tint.toArray(colors,i*3);styles.set([frame.colorStroke.width,frame.opacity],i*2);
      const distance=FIFTH_SPACE.cameraZ-frame.position.z;
      const pixelScale=size.height/(2*Math.tan(FIFTH_SPACE.fov*Math.PI/360)*distance);
      const stroke=FRAME_STROKE_PIXELS*(frame.channelId==='hue-light'?1:1.25);
      strokes.set([Math.min(.49,stroke/(frame.width*pixelScale)),
        Math.min(.49,stroke/(frame.height*pixelScale))],i*2);
      identities.set([i,tunnelIds.get(frame.channelId)!,frame.depthIndex],i*3);depths[i]=frame.depthFraction;
    });
    geometry.setAttribute('archiveTint',new THREE.InstancedBufferAttribute(colors,3));
    geometry.setAttribute('archiveIdentity',new THREE.InstancedBufferAttribute(identities,3));
    geometry.setAttribute('archiveDepth',new THREE.InstancedBufferAttribute(depths,1));
    geometry.setAttribute('archiveStyle',new THREE.InstancedBufferAttribute(styles,2));
    geometry.setAttribute('archiveStroke',new THREE.InstancedBufferAttribute(strokes,2));
    return geometry;
  },[frames,size.height,tunnelIds]);
  const stripTexture=useMemo(()=>createColorStripTexture(colorFrames.map(frame=>frame.colorStroke)),[colorFrames]);
  useEffect(()=>()=>stripTexture.dispose(),[stripTexture]);
  const material=useMemo(()=>new THREE.ShaderMaterial({vertexShader:frameVertex,fragmentShader:frameFragment,
    uniforms:{uActive:{value:-1},uSelectedTunnel:{value:-1},uSelectedLocalDepth:{value:-1},uFrontBlend:{value:0},uClueNight:{value:0},
      uColorOptics:{value:1},uViewportHeight:{value:1},uPixelRatio:{value:1},
      uClueLaneIds:{value:clueColorWords.map(word=>tunnelIds.get(word)??-100)},uColorStrips:{value:null},uStripCount:{value:1},uOutlineOpacity:{value:1}},transparent:true,
    blending:THREE.NormalBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}),[]);
  const ribbons=useMemo(()=>createColorRibbons(colorFrames,tunnelIds,{
    uSelectedTunnel:material.uniforms.uSelectedTunnel,
    uSelectedLocalDepth:material.uniforms.uSelectedLocalDepth,
    uFrontBlend:material.uniforms.uFrontBlend,
  }),[colorFrames,tunnelIds,material]);
  useEffect(()=>()=>{ribbons.geometry.dispose();ribbons.material.dispose();ribbons.texture.dispose();},[ribbons]);
  const clueSurfaces=useMemo(()=>createColorRibbons([...clue.frames.values()],tunnelIds,{
    uSelectedTunnel:material.uniforms.uSelectedTunnel,
    uSelectedLocalDepth:material.uniforms.uSelectedLocalDepth,
    uFrontBlend:material.uniforms.uFrontBlend,
  },true),[clue,tunnelIds,material]);
  useEffect(()=>()=>{clueSurfaces.geometry.dispose();clueSurfaces.material.dispose();clueSurfaces.texture.dispose();},[clueSurfaces]);
  const clueSurfaceMesh=useRef<THREE.Mesh>(null);
  const ribbonMesh=useRef<THREE.Mesh>(null);
  // Transparent queue + last renderOrder guarantees this pass runs after ALL
  // frame instances. NoBlending writes opaque RGB over every foreground stroke
  // in the photo's projected rectangle, without changing its real coordinates.
  const imageMaterial=useMemo(()=>new THREE.ShaderMaterial({vertexShader:imageVertex,fragmentShader:filledImageFragment,
    uniforms:{uImage:{value:null},uCover:{value:new THREE.Vector2(1,1)}},transparent:true,
    blending:THREE.NoBlending,depthTest:false,depthWrite:false,
    side:THREE.DoubleSide,toneMapped:false}),[]);
  const instanced=useRef<THREE.InstancedMesh>(null);
  useEffect(()=>{
    if(!instanced.current)return;
    const dummy=new THREE.Object3D();
    frames.forEach(frame=>{dummy.position.copy(frame.position);dummy.quaternion.copy(frame.quaternion);
      dummy.scale.set(frame.width,frame.height,1);dummy.updateMatrix();instanced.current!.setMatrixAt(frame.index,dummy.matrix);});
    instanced.current.instanceMatrix.needsUpdate=true;
    current.current=null;manual.current=null;inputRevision.current=-1;onActive(null);
  },[frames,geometry]);
  const prepareImage=useCallback((key:string,preview:FramePreview)=>{
    const cached=sourceCache.current.get(key);
    if(cached?.src===preview.src)return cached;
    const texture=cached?.texture??new THREE.Texture();
    texture.image=preview.image;
    texture.needsUpdate=true;
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.minFilter=THREE.LinearFilter;
    texture.generateMipmaps=false;
    gl.initTexture(texture);
    const value={texture,aspect:preview.aspect,src:preview.src};
    sourceCache.current.set(key,value);
    return value;
  },[gl]);
  useEffect(()=>{
    const entries=[...new Map(colorFrames.filter(f=>f.destination).sort((a,b)=>a.depthIndex-b.depthIndex)
      .map(f=>[f.destination!.entry.id,f.destination!.entry])).values()];
    // Layout and strip texture are already available. Image decoding can
    // continue behind the interactive outlines and on-demand hover previews.
    preparedFrames.current=colorFrames;
    onFramesReady();
    invalidate();
    void warmFifthPreviews(entries,8);
  },[colorFrames,invalidate,onFramesReady]);
  const getImage=(entry:Case)=>{
    const key=entry.image;
    const prepared=sourceCache.current.get(key);
    const cached=cachedFifthPreview(entry);
    if(cached)return prepareImage(key,cached);
    if(!pendingImages.current.has(key)&&!unavailableImages.current.has(key)){
      pendingImages.current.add(key);
      loadFifthPreview(entry).then(resource=>{
        if(!liveSpace.current)return;
        prepareImage(key,resource);
      }).catch(()=>{
        unavailableImages.current.add(key);
      }).finally(()=>{
        pendingImages.current.delete(key);
        if(liveSpace.current)invalidate();
      });
    }
    if(prepared)return prepared;
    const draft=draftPreview(entry);
    return draft?prepareImage(key,draft):null;
  };
  useEffect(()=>{
    if(root.current)root.current.dataset.colorAssignment=JSON.stringify({
      assigned:colorFrames.filter(f=>f.destination).length,empty:colorFrames.filter(f=>!f.destination).length,
      slots:colorFrames.filter(f=>f.destination).map(f=>({index:f.index,channel:f.channelId,depth:f.depthIndex,
        archiveId:f.destination!.entry.id,image:f.destination!.entry.image,progress:f.destination!.progress,
        instanceId:f.destination!.instanceId,color:'#'+f.colorStroke.tint.getHexString()}))});
  },[frames,root]);
  useEffect(()=>()=>{geometry.dispose();},[geometry]);
  useEffect(()=>{liveSpace.current=true;return()=>{liveSpace.current=false;material.dispose();imageMaterial.dispose();sourceCache.current.forEach(value=>value.texture.dispose());sourceCache.current.clear();};},[material,imageMaterial]);
  const work=useMemo(()=>({ray:new THREE.Raycaster(),ndc:new THREE.Vector2(),v:new THREE.Vector3(),target:new THREE.Vector3(),
    rotation:new THREE.Quaternion(),points:Array.from({length:4},()=>new THREE.Vector2())}),[]);
  const activate=(index:number|null)=>{
    if(index===current.current)return;
    current.current=index;
    onActive(index===null?null:frames[index]);
  };
  useEffect(()=>{invalidate();},[detailOpen,invalidate]);
  useFrame((_,delta)=>{
    const dt=Math.min(.05,delta);
    const state=input.current;
    material.uniforms.uColorStrips.value=stripTexture;
    material.uniforms.uStripCount.value=stripTexture.image.height;
    material.uniforms.uViewportHeight.value=size.height;
    material.uniforms.uPixelRatio.value=gl.getPixelRatio();
    if(transit.current.active||preparedFrames.current!==colorFrames){
      if(ribbonMesh.current)ribbonMesh.current.visible=false;
      if(transit.current.active)invalidate();
      if(root.current)root.current.dataset.fifthState=JSON.stringify({count:frames.length,branches:8,active:null,
        archiveId:null,unfold:0,destination:null,interactive:false});
      return;
    }
    const target=mode==='clue'?1:0;
    const before=layoutMix.current;
    const layoutStep=Math.min(dt,.05)/CLUE_SECONDS;
    layoutMix.current=target>before?Math.min(target,before+layoutStep):Math.max(target,before-layoutStep);
    if(Math.abs(layoutMix.current-target)<.00001)layoutMix.current=target;
    const regroup=reflow.current;
    if(regroup.layout!==clue){
      regroup.layout=clue;regroup.progress=mode==='clue'&&before===1?0:1;
      regroup.from=frames.map(f=>({...f,position:f.position.clone(),quaternion:f.quaternion.clone()}));
      regroup.opacities=frames.map((_,i)=>geometry.getAttribute('archiveStyle').getY(i));
    }
    regroup.progress=Math.min(1,regroup.progress+Math.min(dt,.05)/CLUE_SECONDS);

    const moving=layoutMix.current!==target||regroup.progress<1;
    if(moving&&!wasMoving.current){
      activate(null);state.manual=null;state.click=false;manual.current=null;
      material.uniforms.uActive.value=-1;
      material.uniforms.uSelectedTunnel.value=-1;
      material.uniforms.uSelectedLocalDepth.value=-1;
      material.uniforms.uFrontBlend.value=0;
      if(expanded.current)expanded.current.visible=false;
    }
    const mix=THREE.MathUtils.smoothstep(layoutMix.current,0,1);
    if(scene.background instanceof THREE.Color)scene.background.setScalar(mix*(clueNight?0:1));
    material.uniforms.uClueNight.value=clueNight?mix:0;
    material.uniforms.uColorOptics.value=1-mix;
    const surfaceMix=1-THREE.MathUtils.smoothstep(layoutMix.current,0,.23);
    ribbons.material.uniforms.uReveal.value=surfaceMix;
    ribbons.material.depthWrite=surfaceMix>.999;
    const clueSurfaceMix=THREE.MathUtils.smoothstep(layoutMix.current,.77,1)*(regroup.progress<1?0:1);
    clueSurfaces.material.uniforms.uReveal.value=clueSurfaceMix;
    clueSurfaces.material.depthWrite=clueSurfaceMix>.999;
    if(clueSurfaceMesh.current)clueSurfaceMesh.current.visible=clueSurfaceMix>.001;
    material.uniforms.uOutlineOpacity.value=(1-surfaceMix)*(1-clueSurfaceMix);
    if(ribbonMesh.current)ribbonMesh.current.visible=surfaceMix>.001;
    if(instanced.current)instanced.current.visible=surfaceMix<.999&&clueSurfaceMix<.999;
    const depths=geometry.getAttribute('archiveDepth'),colors=geometry.getAttribute('archiveTint'),styles=geometry.getAttribute('archiveStyle'),identities=geometry.getAttribute('archiveIdentity'),strokes=geometry.getAttribute('archiveStroke');
    // Static slots need no matrix/attribute upload or picking-plane rebuild.
    // Only mode/scale/focus changes and their interpolation change the layout.
    if(moving||wasMoving.current||layoutDirty.current){
    frames.forEach((f,i)=>{
      const base=baseFrames[i],end=clue.frames.get(i)??base;
      const t=mix;
      f.position.lerpVectors(base.position,end.position,t);f.quaternion.slerpQuaternions(base.quaternion,end.quaternion,t);
      f.width=THREE.MathUtils.lerp(base.width,end.width,t);f.height=THREE.MathUtils.lerp(base.height,end.height,t);
      if(regroup.progress<1||mode==='clue'&&layoutMix.current<1){
        const progress=regroup.progress<1?regroup.progress:layoutMix.current;
        const collapsing=progress<.38;
        const source=collapsing?(regroup.progress<1?regroup.from[i]:base):end;
        const amount=collapsing?1-THREE.MathUtils.smoothstep(progress,0,.38):THREE.MathUtils.smoothstep(progress,.46,1);
        if(source){
          f.position.set(source.position.x*amount,source.position.y*amount,THREE.MathUtils.lerp(-1050,source.position.z,amount));
          f.quaternion.copy(source.quaternion);
          f.width=Math.max(.0001,source.width*amount);f.height=Math.max(.0001,source.height*amount);
        }
      }
      const record=end.destination?clue.records.get(end.destination.entry.id):null;
      const awakened=!!focus&&end.channelId===focus;
      const alpha=THREE.MathUtils.lerp(base.opacity,clue.frames.has(i)?end.opacity:0,mix)*(awakened?1+.28*mix:1);
      const animation=regroup.progress<1?regroup.progress:mode==='clue'?layoutMix.current:1;
      styles.setY(i,animation<1?(animation<.38?(regroup.progress<1?regroup.opacities[i]??0:base.opacity)*(1-THREE.MathUtils.smoothstep(animation,0,.38)):alpha*THREE.MathUtils.smoothstep(animation,.46,1)):alpha);
      const px=size.height/(2*Math.tan(FIFTH_SPACE.fov*Math.PI/360)*Math.max(.1,FIFTH_SPACE.cameraZ-f.position.z));
      const stroke=FRAME_STROKE_PIXELS*(base.channelId==='hue-light'?1:1+.25*(1-mix))*(awakened?1.22:1);
      strokes.setXY(i,Math.min(.2,stroke/(f.width*px)),Math.min(.2,stroke/(f.height*px)));
      const clueTint=clueTints.get(end.channelId)??base.colorStroke.tint;
      colors.setXYZ(i,THREE.MathUtils.lerp(base.colorStroke.tint.r,clueTint.r,mix),THREE.MathUtils.lerp(base.colorStroke.tint.g,clueTint.g,mix),THREE.MathUtils.lerp(base.colorStroke.tint.b,clueTint.b,mix));
      depths.setX(i,THREE.MathUtils.lerp(base.depthFraction,end.depthFraction,mix));
      f.channelId=mix===1?end.channelId:base.channelId;f.depthIndex=mix===1?end.depthIndex:base.depthIndex;
      f.destination=mix===1?(clue.frames.get(i)?.destination??null):i<colorFrames.length?base.destination:null;
      identities.setXYZ(i,i,tunnelIds.get(f.channelId)!,f.depthIndex);
      f.corners.forEach((c,k)=>{const u=k===0||k===3?-.5:.5,v=k<2?-.5:.5;c.set(u*f.width,v*f.height,0).applyQuaternion(f.quaternion).add(f.position);});
      transform.position.copy(f.position);transform.quaternion.copy(f.quaternion);transform.scale.set(f.width,f.height,1);transform.updateMatrix();
      instanced.current?.setMatrixAt(i,transform.matrix);
    });
    if(instanced.current){
      instanced.current.count=moving?frames.length:mode==='clue'?clue.visibleCount:colorFrames.length;
      instanced.current.instanceMatrix.needsUpdate=true;
    }
    depths.needsUpdate=true;colors.needsUpdate=true;styles.needsUpdate=true;identities.needsUpdate=true;strokes.needsUpdate=true;
    picker.update(frames);layoutDirty.current=false;
    }
    if(wasMoving.current&&!moving){onSettled();inputRevision.current=-1;}
    const wasRegrouping=wasMoving.current;
    wasMoving.current=moving;
    if(moving){invalidate();state.manual=null;state.click=false;state.keyboard=false;if(root.current)root.current.dataset.clueState=JSON.stringify({mode,transition:layoutMix.current,unique:clue.uniqueCount});return;}
    if(detailOpen){state.click=false;state.keyboard=false;state.manual=null;return;}
    if(root.current&&(pointerChangedLayout.current!==clue||lastReportedMode.current!==mode||lastReportedFocus.current!==focus||wasRegrouping)){
      pointerChangedLayout.current=clue;lastReportedMode.current=mode;lastReportedFocus.current=focus;
      root.current.dataset.clueState=JSON.stringify({mode,transition:layoutMix.current,unique:clue.uniqueCount,groups:clue.anchors.map(a=>({keyword:a.id,count:a.count,active:a.active,frames:a.displayCount})),unresolved:clue.unresolved.length,scale:clueScale,focus});
    }
    const x=0,y=0;
    const z=FIFTH_SPACE.cameraZ+state.zoom;
    camera.position.x=THREE.MathUtils.damp(camera.position.x,x,5,dt);
    camera.position.y=THREE.MathUtils.damp(camera.position.y,y,5,dt);
    camera.position.z=THREE.MathUtils.damp(camera.position.z,z,7,dt);
    if(Math.abs(camera.position.x-x)+Math.abs(camera.position.y-y)+Math.abs(camera.position.z-z)>.0005)invalidate();
    const zoomMoved=Math.abs(camera.position.z-lastCameraZ.current)>.0001;lastCameraZ.current=camera.position.z;
    camera.lookAt(0,0,-85);camera.updateMatrixWorld();
    if(mode==='clue'&&root.current)root.current.dataset.clueProjection=JSON.stringify([...clue.frames.values()].filter(f=>f.depthIndex===0).map(f=>({id:f.channelId,xy:f.position.clone().project(camera).toArray(),size:[f.width,f.height]})));
    const pointerChanged=state.revision!==inputRevision.current;
    if(pointerChanged){manual.current=null;inputRevision.current=state.revision;}
    if(state.manual!==null){
      const base=current.current===null?(frames.find(f=>f.destination&&(!focus||f.channelId===focus))??frames.find(f=>f.destination)):frames[current.current];
      if(!base){state.manual=null;return;}
      const lane=frames.filter(f=>f.destination&&f.channelId===base.channelId).sort((a,b)=>a.depthIndex-b.depthIndex);
      const at=lane.findIndex(f=>f.index===base.index);
      const next=lane[Math.max(0,Math.min(lane.length-1,at+state.manual))];
      manual.current=next.index;activate(next.index);state.manual=null;
    }
    if (manual.current === null) {
      if (!state.inside) {
        activate(null);
      } else if (pointerChanged || state.click || zoomMoved) {
        if (mode === 'color') {
          const focal = size.height / (2 * Math.tan(FIFTH_SPACE.fov * Math.PI / 360));
          activate(colorPicker.pick(state.x - size.width / 2, size.height / 2 - state.y, camera.position.z, focal));
        } else {
          work.ndc.set(state.x / size.width * 2 - 1, 1 - state.y / size.height * 2);
          work.ray.setFromCamera(work.ndc, camera);
          activate(picker.pick(work.ray,current.current,index=>{
            const candidate=frames[index];
            candidate.corners.forEach((corner,i)=>{work.v.copy(corner).project(camera);
              work.points[i].set((work.v.x+1)*size.width/2,(1-work.v.y)*size.height/2);});
            return work.points.some((a,i)=>{const b=work.points[(i+1)%4];return segmentDistance(state.x,state.y,a.x,a.y,b.x,b.y)<=4;});
          }));
        }
      }
    }
    const frame=current.current===null?null:frames[current.current];
    const image=frame?.destination ? getImage(frame.destination.entry) : null;
    // Use the current hit for the outline and photo in the same render.
    // A late texture may fill this slot only while it is still selected.
    material.uniforms.uActive.value=frame?.index??-1;
    material.uniforms.uSelectedTunnel.value=frame?tunnelIds.get(frame.channelId)!:-1;
    material.uniforms.uSelectedLocalDepth.value=frame?.depthIndex??-1;
    material.uniforms.uFrontBlend.value=frame?1:0;
    const photoVisible=!!frame&&!!image&&!!expanded.current;
    if(expanded.current){
      expanded.current.visible=photoVisible;
      if(frame&&image){
        imageMaterial.uniforms.uImage.value=image.texture;
        imageMaterial.uniforms.uCover.value.set(...coverUV(image.aspect,frame.width/frame.height));
        expanded.current.position.copy(frame.position);
        expanded.current.quaternion.copy(frame.quaternion);
        expanded.current.scale.set(frame.width,frame.height,1);
      }
    }
    if(state.click){state.click=false;
      if(frame?.destination&&(state.inside||state.keyboard))onInspect(frame.destination);
      state.keyboard=false;
    }
    if(root.current){root.current.dataset.fifthState=JSON.stringify({count:mode==='clue'?clue.visibleCount:colorFrames.length,branches:mode==='clue'?clue.anchors.filter(a=>a.active).length:8,interactive:true,active:frame?.index??null,
      archiveId:frame?.destination?.entry.id??null,instanceId:frame?.destination?.instanceId??null,
      cameraZ:camera.position.z,cameraFov:(camera as THREE.PerspectiveCamera).fov,zoom:state.zoom,
      imageSource:image?.src??null,
      channel:frame?.channelId??null,depthIndex:frame?.depthIndex??null,
      unfold:photoVisible?1:0,imageAspect:image?.aspect??null,imageScale:expanded.current?.scale.toArray()??null,
      displayedIndex:photoVisible?frame?.index??null:null,returning:false,reveal:photoVisible?1:0,pull:0,
      coverUV:imageMaterial.uniforms.uCover.value.toArray(),foregroundBlend:material.uniforms.uFrontBlend.value,
      selectedTunnel:frame?.channelId??'',selectedLocalDepth:frame?.depthIndex??-1,frontOpacity:FIFTH_HOVER.frontOpacity,
      pickingPlanes:picker.planes.length,pickingArchiveId:frame?.destination?.entry.id??null,
      fadedFrames:frame?.depthIndex??0,
      cardPosition:expanded.current?.position.toArray()??null,slotPosition:frame?.position.toArray()??null,
      slotSize:frame?[frame.width,frame.height]:null,
      destination:frame?.destination?.progress??null});
      root.current.style.cursor='default';}
  });
  return <>
    <color attach="background" args={['#000']}/>
    {mode==='clue'&&!wasMoving.current&&<ClueRelations layout={clue} focus={focus} archiveId={null}/> }
    <mesh ref={ribbonMesh} visible={false} geometry={ribbons.geometry} material={ribbons.material} frustumCulled={false} raycast={()=>{}} renderOrder={-1}/>
    <mesh ref={clueSurfaceMesh} visible={false} geometry={clueSurfaces.geometry} material={clueSurfaces.material} frustumCulled={false} raycast={()=>{}} renderOrder={-1}/>
    <instancedMesh ref={instanced} args={[geometry,material,frames.length]} frustumCulled={false} raycast={()=>{}}/>
    <mesh ref={expanded} visible={false} material={imageMaterial} renderOrder={1000}><planeGeometry args={[1,1]}/></mesh>
  </>;
});

export default function FifthArchiveSpace({items,archiveEntries,anchor,motion,onClose,onCovered}:{items:ArchiveDestination[]|null;archiveEntries:Case[];
  anchor:PortalAnchor|null;motion:MutableRefObject<Motion>;
  onClose:()=>void;onCovered:()=>void;onNavigate:(item:ArchiveDestination)=>void}){
  const wake=useRef<()=>void>(()=>{});
  const root=useRef<HTMLDivElement>(null),input=useRef<Input>({x:0,y:0,inside:false,revision:0,manual:null,click:false,keyboard:false,zoom:0});
  const leaveScene=useCallback(()=>{
    input.current.inside=false;
    input.current.revision++;
    wake.current();
  },[]);
  const [detail,setDetail]=useState<Case|null>(null);
  const [detailPhase,setDetailPhase]=useState<'opening'|'open'|'closing'>('opening');
  const detailRef=useRef(false);detailRef.current=!!detail;
  const inspectEntry=useCallback((entry:Case)=>{
    input.current.inside=false;input.current.click=false;input.current.manual=null;
    setDetail(entry);setDetailPhase('opening');
  },[]);
  const inspect=useCallback((item:ArchiveDestination)=>inspectEntry(item.entry),[inspectEntry]);
  useEffect(()=>{
    if(!detail||detailPhase==='open')return;
    const timer=setTimeout(()=>detailPhase==='closing'?setDetail(null):setDetailPhase('open'),560);
    return()=>clearTimeout(timer);
  },[detail,detailPhase]);
  useEffect(()=>{if(!items)setDetail(null);},[items]);
  const [preview,setPreview]=useState<{destination:ArchiveDestination;resource:FramePreview}|null>(null);
  const requestedPreview=useRef<string|null>(null);
  const showArchivePreview=useCallback((destination:ArchiveDestination|null)=>{
    requestedPreview.current=destination?.entry.id??null;
    if(!destination)return; // Keep the last complete preview on pointer leave.
    const show=(resource:FramePreview)=>{
      if(requestedPreview.current===destination.entry.id)setPreview({destination,resource});
    };
    const cached=cachedFifthPreview(destination.entry);
    if(cached){show(cached);return;}
    const draft=draftPreview(destination.entry);
    if(draft)show(draft);
    loadFifthPreview(destination.entry).then(show).catch(()=>{});
  },[]);
  const showPreview=useCallback((frame:ArchiveFrame|null)=>{
    showArchivePreview(frame?.destination??null);
  },[showArchivePreview]);
  const [mode,setMode]=useState<'color'|'clue'>('color');
  const modeRef=useRef(mode);modeRef.current=mode;
  const explorer=useRef<HTMLDivElement>(null);
  const [explorerKeyword,setExplorerKeyword]=useState('生存');
  const scrollToExplorer=useCallback((keyword?:string)=>{
    if(keyword){setExplorerKeyword(keyword);setPinned(keyword);setKeywordHover(null);}
    input.current.inside=false;input.current.click=false;input.current.manual=null;input.current.revision++;
    explorer.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  },[]);
  const clueNight=true;
  const [reordering,setReordering]=useState(false);
  const [clueScale,setClueScale]=useState<ClueScale>('all');
  const [unresolvedOpen,setUnresolvedOpen]=useState(false);
  const [clueData,setClueData]=useState<ReturnType<typeof clueLayout>|null>(null);
  const [pinned,setPinned]=useState<string|null>(null),[keywordHover,setKeywordHover]=useState<string|null>(null);
  const settled=useCallback(()=>setReordering(false),[]);
  const [arrived,setArrived]=useState(!!anchor?.direct);
  const [framesReady,setFramesReady]=useState(false);
  const markFramesReady=useCallback(()=>setFramesReady(true),[]);
  useLayoutEffect(()=>{root.current?.scrollTo({top:0,behavior:'auto'});},[mode,items]);
  const [previewSettingsOpen,setPreviewSettingsOpen]=useState(false);
  const settingsOpen=useRef(false);settingsOpen.current=previewSettingsOpen;
  const [previewScale,setPreviewScale]=useState(()=>{
    try{const saved=localStorage.getItem('fifth-preview-scale-v1');const n=Number(saved);
      return saved!==null&&Number.isFinite(n)?Math.max(.4,Math.min(2,n)):1;}catch{return 1;}
  });
  useEffect(()=>{try{localStorage.setItem('fifth-preview-scale-v1',String(previewScale));}catch{}},[previewScale]);
  const transit=useRef<TransitState>({active:!anchor?.direct,elapsed:0,stage:'entering',speed:0,distance:0,progress:0,cameraZ:FIFTH_SPACE.cameraZ+TRAVEL_DISTANCE});
  const open=!!items&&!!anchor;
  const previousItems=useRef(items);
  if(previousItems.current!==items){
    previousItems.current=items;
    transit.current={active:!anchor?.direct,elapsed:0,stage:'entering',speed:0,distance:0,progress:0,cameraZ:FIFTH_SPACE.cameraZ+TRAVEL_DISTANCE};
    input.current={x:0,y:0,inside:false,revision:0,manual:null,click:false,keyboard:false,zoom:0};
    setArrived(!!anchor?.direct);setFramesReady(false);
    if(preview)setPreview(null);requestedPreview.current=null;
    if(previewSettingsOpen)setPreviewSettingsOpen(false);
  }
  useLayoutEffect(()=>{
    if(root.current){delete root.current.dataset.transit;delete root.current.dataset.fifthState;}
  },[items]);
  useEffect(()=>()=>{requestedPreview.current=null;},[items]);
  useEffect(()=>{if(open&&anchor?.direct)onCovered();},[open,anchor,onCovered]);
  const finishTransit=useCallback(()=>{
    input.current.inside=false;input.current.manual=null;input.current.click=false;input.current.keyboard=false;
    setArrived(true);
  },[]);
  useEffect(()=>{
    if(!open)return;
    const previous=document.activeElement as HTMLElement|null;root.current?.focus({preventScroll:true});
    const surface=root.current;
    const wheel=(event:WheelEvent)=>{wake.current();if(detailRef.current||(event.target as Element).closest('.fifth-preview-controls,.fifth-top-navigation,.clue-scale-controller,.clue-explorer'))return;
      if(modeRef.current==='clue'&&!transit.current.active&&!event.shiftKey)return;
      event.preventDefault();event.stopPropagation();if(!transit.current.active&&event.deltaY){if(event.shiftKey)input.current.manual=Math.sign(event.deltaY);else input.current.zoom=THREE.MathUtils.clamp(input.current.zoom+event.deltaY*.025,-5,22);}};
    surface?.addEventListener('wheel',wheel,{passive:false});
    const key=(event:KeyboardEvent)=>{
      wake.current();
      if(detailRef.current)return;
      if((event.target as Element)?.closest('.clue-explorer')&&event.key!=='Escape'&&event.key!=='Tab')return;
      if(event.key==='F4'){event.preventDefault();if(!event.repeat&&!transit.current.active)setPreviewSettingsOpen(value=>!value);return;}
      if(event.key==='Escape'){event.preventDefault();if(settingsOpen.current)setPreviewSettingsOpen(false);else onClose();}
      else if((event.target as Element)?.closest('input,.fifth-preview-controls'))return;
      else if(transit.current.active&&['ArrowUp','ArrowDown','Enter'].includes(event.key)){event.preventDefault();}
      else if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();input.current.manual=event.key==='ArrowDown'?1:-1;}
      else if(event.key==='Enter'&&event.target===root.current){event.preventDefault();input.current.keyboard=true;input.current.click=true;}
      else if(event.key==='Tab'){
        const buttons=[...root.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input')].filter(button=>button.getClientRects().length>0);
        const at=buttons.indexOf(document.activeElement as HTMLElement);
        event.preventDefault();buttons[(at+(event.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus();
      }
    };
    window.addEventListener('keydown',key);return()=>{surface?.removeEventListener('wheel',wheel);window.removeEventListener('keydown',key);previous?.focus({preventScroll:true});};
  },[onClose,open]);
  return <section ref={root} className={open?'fifth-archive-space'+(mode==='clue'?' is-clue'+(clueNight?' is-clue-night':''):'')+(detail?' has-detail':'')+(arrived?'':' is-in-transit'):'fifth-archive-prewarm'}
    style={!open?{clipPath:'none'}:arrived?undefined:{clipPath:initialPortalClip(anchor!)}}
    tabIndex={open?-1:undefined} aria-hidden={!open} aria-label="五维档案空间"
    onPointerMoveCapture={event=>{
      if(transit.current.active||detailRef.current)return;
      if(event.currentTarget.scrollTop>10||(event.target as Element).closest('button,input,.fifth-preview-controls,.fifth-space-preview,.fifth-top-navigation,.clue-scale-controller,.clue-explorer')){leaveScene();return;}
      const r=event.currentTarget.getBoundingClientRect();const x=event.clientX-r.left,y=event.clientY-r.top;
      if(x!==input.current.x||y!==input.current.y||!input.current.inside)input.current.revision++;
      input.current.x=x;input.current.y=y;input.current.inside=true;
      wake.current();
    }} onPointerLeave={leaveScene}
    onClick={event=>{wake.current();if(!detailRef.current&&!transit.current.active&&event.currentTarget.scrollTop<10&&!(event.target as Element).closest('button,input,.fifth-preview-controls,.fifth-space-preview,.fifth-top-navigation,.clue-scale-controller,.clue-explorer')){
      const r=event.currentTarget.getBoundingClientRect();input.current.x=event.clientX-r.left;input.current.y=event.clientY-r.top;
      input.current.inside=true;input.current.revision++;input.current.click=true;
    }}}>
    {open&&<Canvas frameloop={arrived?'demand':'always'} onCreated={state=>{wake.current=()=>state.invalidate();}} camera={{position:[0,0,FIFTH_SPACE.cameraZ],fov:FIFTH_SPACE.fov,near:.1,far:FIFTH_SPACE.far}}
      dpr={[1,FIFTH_COLOR_STYLE.maxPixelRatio]} gl={{antialias:true,powerPreference:'high-performance'}}>
      {items&&anchor&&<>
        {!arrived&&<TimeTunnelTransit anchor={anchor} state={transit} motion={motion} root={root} onCovered={onCovered} onArrived={finishTransit}/>}
        <Frames detailOpen={!!detail} onInspect={inspect} clueNight={clueNight} clueScale={clueScale} mode={mode} focus={keywordHover??pinned} onLayout={setClueData} onSettled={settled} onFramesReady={markFramesReady} items={items} input={input} root={root} transit={transit} onActive={showPreview}/>
      </>}
    </Canvas>}
    {open&&<>
    {arrived&&!framesReady&&<div className="fifth-preview-loading" role="status" aria-label="正在准备五维空间图片">
      <div className="page-transition-animation"><img src="/A8-Tunnel-Site/tunnel-loader-sprite.webp" alt=""/></div>
    </div>}
    <FifthTopNavigation
      scaleControls={mode==='clue'&&<ClueScaleController scale={clueScale} disabled={!arrived||reordering}
      onInteract={leaveScene}
      onChange={value=>{if(value!==clueScale){setReordering(true);setPinned(null);setKeywordHover(null);setUnresolvedOpen(false);setClueScale(value);}}}/>}
      mode={mode} busy={reordering} arrived={arrived&&framesReady}
      settingsOpen={previewSettingsOpen} onSettings={()=>setPreviewSettingsOpen(value=>!value)} onBack={onClose}
      onInteract={leaveScene}
      onMode={value=>{if(mode!==value){setReordering(true);setPinned(null);setKeywordHover(null);setMode(value);setPreviewSettingsOpen(false);}}}
    />
    <div className="fifth-secondary-controls">
      {mode==='clue'&&<button type="button" disabled={reordering} aria-pressed={clueScale==='all'}
        onClick={()=>{if(clueScale!=='all'){setReordering(true);setPinned(null);setKeywordHover(null);setUnresolvedOpen(false);setClueScale('all');}}}>全部</button>}
      {mode==='clue'&&clueData&&<button type="button" onClick={()=>setUnresolvedOpen(value=>!value)}>待整理 {clueData.unresolved.length}</button>}
      {mode==='clue'&&pinned&&<button type="button" onClick={()=>setPinned(null)}>取消选择 ×</button>}

    </div>
    {mode==='clue'&&arrived&&<div className="fifth-clue-coordinate" role="img" aria-label="现实、概念、人文、技术坐标轴">
      <svg className="fifth-clue-axes" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        <path d="M 35 500 H 965 M 500 125 V 925"/><circle cx="500" cy="500" r="2"/>
      </svg>
      <span className="fifth-axis-label axis-reality">现实</span>
      <span className="fifth-axis-label axis-concept">概念</span>
      <span className="fifth-axis-label axis-humanities">人文</span>
      <span className="fifth-axis-label axis-technology">技术</span>
      <i className="fifth-axis-arrow axis-arrow-right" aria-hidden="true"/>
      <i className="fifth-axis-arrow axis-arrow-up" aria-hidden="true"/>
    </div>}
    {mode==='clue'&&unresolvedOpen&&clueData&&<aside className="fifth-unresolved fifth-preview-controls" aria-label="待整理档案">
      <button type="button" onClick={()=>setUnresolvedOpen(false)}>关闭 ×</button><p>以下档案保留原始数据，不参与主线索隧道。</p>
      {clueData.unresolved.map(d=><button type="button" key={d.entry.id} onClick={()=>showArchivePreview(d)}>{d.entry.id} · {d.entry.title}</button>)}
      {!clueData.unresolved.length&&<p>当前尺度没有待整理档案。</p>}
    </aside>}
    {mode==='clue'&&arrived&&clueData&&<div className="fifth-clue-anchors">
      {clueData.anchors.map(a=><button type="button" key={a.id} data-keyword-id={a.id} className={(pinned===a.id?' selected':'')+(a.active?' active-tunnel':'')}
        style={{left:(50+a.x*44)+'%',top:(50-a.y*41)+'%'}}
        disabled={!a.active} aria-pressed={pinned===a.id} onPointerEnter={()=>setKeywordHover(a.id)} onPointerLeave={()=>setKeywordHover(null)}
        onFocus={()=>setKeywordHover(a.id)} onBlur={()=>setKeywordHover(null)} onClick={()=>scrollToExplorer(a.id)}>{a.label}<span className="fifth-keyword-en" lang="en">{a.english}</span></button>)}
    </div>}
    {mode==='clue'&&arrived&&<button type="button" className="fifth-clue-explore-link" onClick={()=>scrollToExplorer()}>向下滚动，沿尺子展开线索</button>}
    {mode==='clue'&&arrived&&items&&<div ref={explorer} className="clue-explorer-host">
      <ClueExplorer entries={archiveEntries} keyword={explorerKeyword}
        onKeyword={value=>{setExplorerKeyword(value);setPinned(value);setKeywordHover(null);}}
        onInspect={inspectEntry} onReturn={()=>root.current?.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}/>
    </div>}
    {previewSettingsOpen&&<aside className="fifth-preview-controls" id="fifth-preview-controls" aria-label="预览图片设置">
      <div className="fifth-preview-controls-heading"><span>预览图片设置</span>
        <button type="button" aria-label="关闭预览设置" onClick={()=>setPreviewSettingsOpen(false)}>×</button></div>
      <label htmlFor="fifth-preview-size">图片整体大小 <output>{Math.round(previewScale*100)}%</output></label>
      <input id="fifth-preview-size" aria-label="预览图片整体大小" type="range" min="0.4" max="2" step="0.05"
        value={previewScale} onChange={event=>setPreviewScale(Number(event.target.value))}/>
      <button type="button" className="fifth-preview-reset" onClick={()=>setPreviewScale(1)}>恢复 100%</button>
    </aside>}
    <div role="group" className="fifth-space-preview"
      onClick={()=>{if(preview)inspect(preview.destination);}}
      style={{'--fifth-preview-scale':previewScale} as CSSProperties}
      data-archive-id={preview?.destination.entry.id??''}
      aria-label={preview?'档案预览：'+preview.destination.entry.title:'HOVER TO PREVIEW'}>
      {preview?<>
        <img src={preview.resource.src} alt={preview.destination.entry.title} decoding="async"
          width={preview.resource.image.width} height={preview.resource.image.height}/>
        <span className="fifth-preview-caption"><span>{preview.destination.entry.id}</span>{preview.destination.entry.title}</span>
      </>:<span className="fifth-preview-empty">HOVER TO PREVIEW</span>}
    </div>
    <p className="fifth-space-hint">{mode==='clue'?'悬停预览 · 滚轮下滑探索线索 · Shift+滚轮选择纵深':'悬停预览 · 滚轮推拉 · Shift+滚轮选择纵深'}</p>
    {detail&&<div className="fifth-detail-host" onClick={event=>event.stopPropagation()}>
      <ArchiveDetailCard entry={detail} phase={detailPhase} origin={{x:0,y:0}} theme={clueNight?'night':'day'}
        onClose={()=>setDetailPhase('closing')}
        onAnimationEnd={event=>{if(event.target!==event.currentTarget)return;
          if(detailPhase==='closing')setDetail(null);else setDetailPhase('open');}}/>
    </div>}
    </>}
  </section>;
}
