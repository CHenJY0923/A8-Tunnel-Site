import * as THREE from 'three';
import type {ArchiveDestination} from './archive-destinations';
import composition from './fifth-composition.json';
import profiles from './fifth-image-colors.json';
import {colorFrameStroke,tunnelBandColorAt,type ColorStroke,type ColorTunnelFamily,type PhotoColorProfile} from './fifth-color-palette';

export const FIFTH_SPACE={branches:8,cameraZ:13,fov:54,far:1200,unfoldSeconds:1.05,hitPixels:8} as const;
export const FIFTH_COMPOSITION=composition;
export type ArchiveFrame={destination:ArchiveDestination|null;strokeEntryId:string;index:number;branch:number;depthIndex:number;
 position:THREE.Vector3;quaternion:THREE.Quaternion;width:number;height:number;corners:THREE.Vector3[];
 colorStroke:ColorStroke;opacity:number;depthFraction:number;channelId:string};
const families=['blue','red','light','cyan','yellow','purple','green','dark'];
const familyByChannel:Record<string,ColorTunnelFamily>={'left-blue':'blue','upper-left-red':'red','top-white':'light',
 'right-teal':'cyan','lower-left-red-orange':'yellow','lower-right-yellow':'purple','bottom-cyan':'green','upper-right-small':'dark'};
const srgb=THREE.SRGBColorSpace;

type SwatchMetrics={r:number;g:number;b:number;h:number;s:number;l:number;area:number};
type CandidateProfile={item:ArchiveDestination;profile:PhotoColorProfile;primary:SwatchMetrics;swatches:SwatchMetrics[]};

const toSwatch=(rgb:readonly number[],area:number,scratch:THREE.Color):SwatchMetrics=>{
 scratch.setRGB(rgb[0],rgb[1],rgb[2],srgb);
 const hsl={h:0,s:0,l:0};
 scratch.getHSL(hsl,srgb);
 return {r:rgb[0],g:rgb[1],b:rgb[2],h:hsl.h,s:hsl.s,l:hsl.l,area};
};

const swatchDistance=(tRgb:{r:number;g:number;b:number},tHsl:{h:number;s:number;l:number},sw:SwatchMetrics)=>{
 const dh=Math.abs(THREE.MathUtils.euclideanModulo(sw.h-tHsl.h+.5,1)-.5);
 const rgbDist=Math.hypot(sw.r-tRgb.r,sw.g-tRgb.g,sw.b-tRgb.b);
 const chroma=Math.max(tHsl.s,sw.s);
 return rgbDist*.72+dh*2.35*(.15+.85*chroma)+Math.abs(sw.l-tHsl.l)*.65+Math.abs(sw.s-tHsl.s)*.42;
};

// Compare the projected distance travelled by each stack's furthest corner.
// Coloured stacks repeat their own cases to approach the white stack's spacing.
const contourRun=(channel:typeof composition.channels[number])=>{
 const [x,y,w,h]=channel.outer,[cx,cy]=channel.innerCenter;
 return Math.max(...[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>
  Math.hypot(cx+u*w*channel.endScale-(x+w/2+u*w),cy+v*h*channel.endScale-(y+h/2+v*h))));
};

export function archiveFrames(items:ArchiveDestination[],aspect:number):ArchiveFrame[]{
 const unique=[...new Map(items.map(item=>[item.entry.id,item])).values()];
 const profileMap=profiles as Record<string,PhotoColorProfile>;
 const scratch=new THREE.Color();
 const candidates:CandidateProfile[]=unique
  .map(item=>{
   const profile=profileMap[item.entry.id];
   if(!profile)return null;
   const primary=toSwatch(profile.primary,1,scratch);
   const swatches=profile.palette.slice(0,5).map(entry=>toSwatch(entry.rgb,entry.area,scratch));
   return {item,profile,primary,swatches};
  })
  .filter((entry):entry is CandidateProfile=>!!entry);
 const white=composition.channels.find(channel=>familyByChannel[channel.id]==='light')!;
 const whiteCount=Math.max(unique.filter(item=>profileMap[item.entry.id]?.family==='light').length,Math.ceil(white.count/2));
 const viewportH=composition.referenceHeight,viewportW=viewportH*aspect;
 const fit=Math.min(viewportW/composition.referenceWidth,1),offsetX=(viewportW-composition.referenceWidth*fit)/2,offsetY=(viewportH-viewportH*fit)/2;
 const tan=Math.tan(FIFTH_SPACE.fov*Math.PI/360),frames:ArchiveFrame[]=[];
 const globalUsage=new Map<string,number>();
 const targetRgb={r:0,g:0,b:0},targetHsl={h:0,s:0,l:0};

 for(const channel of [...composition.channels].sort((a,b)=>a.layer-b.layer)){
  const family=familyByChannel[channel.id];
  const familyCount=unique.filter(item=>profileMap[item.entry.id]?.family===family).length;
  if(!candidates.length)continue;
  const [x,y,w,h]=channel.outer,outerCenter=[x+w/2,y+h/2];
  const width=w*fit/viewportH*2*tan*channel.nearDistance,height=h*fit/viewportH*2*tan*channel.nearDistance;
  const extraCount=family==='light'||family==='dark'?0:Math.ceil(whiteCount*Math.max(.94,contourRun(channel)/contourRun(white)));
  const count=Math.max(familyCount,Math.ceil(channel.count/2),extraCount);
  const channelCooldown=Math.min(16,Math.max(4,Math.floor(candidates.length/4)));
  const lastInChannel=new Map<string,number>();
  let previousId='';

  for(let depthIndex=0;depthIndex<count;depthIndex++){
   const t=depthIndex/Math.max(1,count-1),scale=1-t*(1-channel.endScale),distance=channel.nearDistance/scale;
   const target=tunnelBandColorAt(family,t);
   target.getRGB(targetRgb,srgb);
   target.getHSL(targetHsl,srgb);

   let best=candidates[0],bestScore=Infinity;
   for(let i=0;i<candidates.length;i++){
    const cand=candidates[i];
    const id=cand.item.entry.id;
    if(id===previousId)continue;
    const last=lastInChannel.get(id);
    if(last!==undefined&&depthIndex-last<channelCooldown)continue;
    const primaryDist=swatchDistance(targetRgb,targetHsl,cand.primary);
    let bestSwatch=primaryDist;
    for(let s=0;s<cand.swatches.length;s++){
     const sw=cand.swatches[s];
     if(sw.area<.06)continue;
     const d=swatchDistance(targetRgb,targetHsl,sw)+(1-Math.min(1,sw.area*3))*.24;
     if(d<bestSwatch)bestSwatch=d;
    }
    const colorDist=Math.min(primaryDist,primaryDist*.45+bestSwatch*.55);
    const usagePenalty=(globalUsage.get(id)??0)*.14;
    const score=colorDist+usagePenalty;
    if(score<bestScore){bestScore=score;best=cand;}
   }

   const item=best.item,profile=best.profile;
   previousId=item.entry.id;
   lastInChannel.set(item.entry.id,depthIndex);
   globalUsage.set(item.entry.id,(globalUsage.get(item.entry.id)??0)+1);

   const cx=(outerCenter[0]*(1-t)+channel.innerCenter[0]*t)*fit+offsetX;
   const cy=(outerCenter[1]*(1-t)+channel.innerCenter[1]*t)*fit+offsetY;
   const position=new THREE.Vector3((cx/viewportW*2-1)*tan*distance*aspect,(1-cy/viewportH*2)*tan*distance,FIFTH_SPACE.cameraZ-distance);
   const quaternion=new THREE.Quaternion(),corners=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>new THREE.Vector3(u*width,v*height,0).add(position));
   const colorStroke=colorFrameStroke(family,t,depthIndex,item.entry.id,profile);
   frames.push({destination:item,strokeEntryId:item.entry.id,index:frames.length,branch:families.indexOf(family),depthIndex,
    position,quaternion,width,height,corners,colorStroke,opacity:channel.opacity,depthFraction:t,channelId:'hue-'+family});
  }
 }
 frames.sort((a,b)=>a.position.z-b.position.z);frames.forEach((frame,index)=>{frame.index=index;});
 return frames;
}
export function segmentDistance(x:number,y:number,ax:number,ay:number,bx:number,by:number){
 const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;
 const t=den?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/den)):0;
 return Math.hypot(x-ax-t*dx,y-ay-t*dy);
}
