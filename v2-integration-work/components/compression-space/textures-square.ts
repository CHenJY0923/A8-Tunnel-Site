import * as THREE from 'three';
import {cachedFifthPreview,loadTunnelPreview,loadFifthPreview} from './fifth-preview-cache';
import {homePhoto} from './home-photo-atlas';
import { SPACE, type Case } from './model-square';
export type Pictures = { color: THREE.Texture; label: THREE.Texture;
  stripColor: THREE.Texture; labelFraction: number; aspect:number;
  region?: {uv: THREE.Vector4;width:number;height:number} };
const cache = new Map<string, Promise<Pictures>>();
const waiting: (()=>void)[] = []; let active = 0;
function enqueue(run: ()=>void, entrance:boolean) {
  if(entrance)waiting.unshift(run);
  else waiting.push(run);
  drain();
}
function drain() { while(active<3 && waiting.length) { active++; waiting.shift()!(); } }
function canvasTexture(c:HTMLCanvasElement,anisotropy:number) {
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
  t.minFilter=THREE.LinearMipmapLinearFilter; t.magFilter=THREE.LinearFilter;
  t.anisotropy=Math.min(4,anisotropy);
  return t;
}
// Trim only paired, solid white margins. A white artwork background with
// irregular marks near its edges is left intact; original assets stay untouched.
function whiteFrame(image:HTMLImageElement){
  const w=160,h=Math.max(48,Math.min(200,Math.round(w*image.naturalHeight/image.naturalWidth)));
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  if(!ctx)return {x:0,y:0,width:image.naturalWidth,height:image.naturalHeight};
  let data:Uint8ClampedArray;
  try{ctx.drawImage(image,0,0,w,h);data=ctx.getImageData(0,0,w,h).data;}
  catch{return {x:0,y:0,width:image.naturalWidth,height:image.naturalHeight};}
  const white=(vertical:boolean,n:number)=>{
    const count=vertical?h:w;let hits=0;
    for(let i=0;i<count;i++){
      const p=4*(vertical?i*w+n:n*w+i);
      if(data[p]>245&&data[p+1]>245&&data[p+2]>245)hits++;
    }
    return hits/count;
  };
  const bounds=(vertical:boolean)=>{
    const size=vertical?w:h;let a=0,b=0;
    while(a<size*.3&&white(vertical,a)>.985)a++;
    while(b<size*.3&&white(vertical,size-1-b)>.985)b++;
    // Require meaningful margins on both sides and a definite content edge.
    return a>=size*.025&&b>=size*.025&&white(vertical,a)<.80&&white(vertical,size-1-b)<.80?[a,b]:[0,0];
  };
  const [left,right]=bounds(true),[top,bottom]=bounds(false);
  const sx=image.naturalWidth/w,sy=image.naturalHeight/h;
  return {x:left*sx,y:top*sy,width:(w-left-right)*sx,height:(h-top-bottom)*sy};
}
function caseLabel(id:string,anisotropy:number){
  const label=document.createElement('canvas');
  label.width=256;label.height=40;
  const ctx=label.getContext('2d')!;
  ctx.fillStyle='#fff200';ctx.font='22px Arial';
  ctx.fillText(id,10,27);
  return canvasTexture(label,anisotropy);
}

// Share the small first pass across repeated stations until the wall photo arrives.
const drafts=new Map<string,Promise<Pictures>>();
const atlasTextures=new WeakMap<HTMLImageElement,THREE.Texture>();
function draftTexture(image:HTMLImageElement) {
  const texture=new THREE.Texture(image);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.generateMipmaps=true;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.needsUpdate=true;
  return texture;
}

export function draftPictures(entry:Case){
  const key=entry.id+'|'+entry.image;
  let draft=drafts.get(key);
  if(!draft){
    const label=()=>caseLabel(entry.id,1);
    draft=homePhoto(entry.id).catch(()=>null).then(async photo=>{
      if(!photo){
        const {image,aspect}=cachedFifthPreview(entry)??await loadFifthPreview(entry);
        const color=draftTexture(image);
        return {color,stripColor:color,label:label(),labelFraction:.08,aspect};
      }
      const {image,x,y,width,height}=photo;
      let color=atlasTextures.get(image);
      if(!color){color=draftTexture(image);atlasTextures.set(image,color);}
      const imageWidth=image.naturalWidth,imageHeight=image.naturalHeight;
      const uv=new THREE.Vector4((x+.5)/imageWidth,1-(y+height-.5)/imageHeight,
        (width-1)/imageWidth,(height-1)/imageHeight);
      return {color,stripColor:color,label:label(),labelFraction:.08,aspect:width/height,region:{uv,width,height}};
    }).catch(()=>pictures(entry,false,1,false));
    drafts.set(key,draft);
  }
  return draft;
}

// A station can occur more than once. Keep its sharper map while any nearby
// copy is using it, and retain a small margin for reversing the wheel.
const closeups=new Map<string,{users:number,request:Promise<Pictures>}>();
export function acquireCloseup(entry:Case,anisotropy:number,show:(maps:Pictures)=>void){
  const key=entry.id+':'+entry.image+':natural';
  const slot=closeups.get(key)??{users:0,request:pictures(entry,false,anisotropy,true)};
  slot.users++;
  closeups.delete(key);
  closeups.set(key,slot);
  let live=true;
  slot.request.then(maps=>{if(live)show(maps);});
  return ()=>{
    live=false;
    slot.users--;
    for(const [id,old] of closeups){
      if(closeups.size<=24)break;
      if(old.users)continue;
      closeups.delete(id);
      cache.delete(id);
      old.request.then(maps=>{
        maps.color.dispose();maps.label.dispose();
      });
    }
  };
}

export function pictures(entry: Case, _horizontal=false,anisotropy=1,natural=false): Promise<Pictures> {
  const key=entry.id+':'+entry.image+(natural?':natural':':square'); const found=cache.get(key); if(found) return found;
  const pending=new Promise<Pictures>(resolve=>enqueue(()=>{
    let image:HTMLImageElement;
    let completed=false;
    const timeout=setTimeout(()=>finish(false),20000);
    const finish=(loaded:boolean)=>{
      if(completed)return;completed=true;clearTimeout(timeout);
      // A square cover crop for wall panels; compressed strips still use the ENTIRE source.
      const crop=loaded?whiteFrame(image):{x:0,y:0,width:1,height:1};
      const sourceAspect=loaded?crop.width/crop.height:1;
      const aspect=natural?1/sourceAspect:1;
      const tile=(strip:boolean)=>{
        const c=document.createElement('canvas');
        const sourceLimit=loaded?Math.max(1,Math.floor(Math.min(crop.width,crop.height/aspect))):SPACE.textureWidth;
        c.width=strip?8:Math.max(1,Math.floor(Math.min(SPACE.textureWidth,SPACE.textureMaxEdge/aspect,sourceLimit)));
        c.height=strip?512:Math.max(1,Math.round(c.width*aspect));
        const ctx=c.getContext('2d')!; ctx.fillStyle='#fafafa';ctx.fillRect(0,0,c.width,c.height);
        if(loaded) {
          ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
          if(strip) ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,c.width,c.height);
          else {
            // Match V1's edge-to-edge object-fit: cover. Preserve the source
            // aspect ratio; never introduce a letterbox frame around a photo.
            const scale=Math.max(c.width/crop.width,c.height/crop.height);
            const w=crop.width*scale,h=crop.height*scale;
            ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,(c.width-w)/2,(c.height-h)/2,w,h);
          }
        }
        return canvasTexture(c,anisotropy);
      };
      // Keep a single high-resolution colour texture. Grayscale is done on
      // the GPU, avoiding a second full-size allocation for every archive.
      const color=tile(false);
      resolve({color,stripColor:natural?color:tile(true),label:caseLabel(entry.id,anisotropy),labelFraction:natural?.08:40/(256*aspect),aspect:sourceAspect});
      active--;drain();
    };
    // Yield between image decodes/texture allocations so input and paint can run.
    loadTunnelPreview(entry).then(preview=>{
      image=preview.image;
      setTimeout(()=>finish(true),0);
    },()=>finish(false));
  },entry.category==='E1'));
  cache.set(key,pending); return pending;
}
