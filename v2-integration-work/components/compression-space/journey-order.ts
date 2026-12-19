import type {Case,Layout,Track} from './model-tuned';
import {denseSection,type DenseTrack} from './single-density';
import {finiteRowDepth,type FiniteTrack} from './finite-single';
import catalogue from './journey-catalogue.json';

export type JourneyTrack=Track|DenseTrack|FiniteTrack;
export const JOURNEY_SCALES=['MM','M','KM','LY'] as const;
export const JOURNEY_FRACTIONS=catalogue.fractions;
const visitSeed=Math.floor(Math.random()*0x7fffffff);

function shuffledPool(pool:Case[],band:string){
  let seed=visitSeed+[...band].reduce((n,c)=>n*31+c.charCodeAt(0),17);
  const next=()=>{seed=Math.imul(seed^seed>>>15,2246822519);return (seed>>>0)/4294967296;};
  const out=[...pool];
  for(let i=out.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
  return out;
}

export function journeyBand(depth:number,origin:number,l:Layout):string {
  const section=denseSection(origin,l);
  if(depth<section.denseStart-1e-7)return 'E1';
  if(depth>section.denseEnd+1e-7)return 'E2';
  const fraction=(depth-section.denseStart)/(section.denseEnd-section.denseStart);
  let band=0;
  for(let i=1;i<JOURNEY_FRACTIONS.length;i++)if(fraction>=JOURNEY_FRACTIONS[i]-1e-9)band=i;
  return JOURNEY_SCALES[band];
}

function trackDepth(track:JourneyTrack,origin:number,l:Layout){
  return 'normalDepth' in track?track.normalDepth:
    'finiteDepth' in track?track.finiteDepth:finiteRowDepth(track.index,origin,l);
}

function trackWall(track:Track):0|1|2|3{
  if(track.slot<2)return track.side<0?0:1;
  return track.slot<6?2:3;
}

function trackRow(track:Track){
  return (track.photoRow??-1)>=0?track.photoRow!:track.slot%2;
}

function slotCrossXY(wall:0|1|2|3,row:number,rowsPerWall:number):[number,number]{
  const t=rowsPerWall<=1?0:(row/(rowsPerWall-1))*1.4-0.7;
  if(wall===0)return [-1,t];
  if(wall===1)return [1,t];
  if(wall===2)return [t,1];
  return [t,-1];
}

type BandScheduler={
  pool:Case[];
  useCount:Int32Array;
  lastGlobal:Int32Array;
  lastRing:Int32Array;
  lastX:Float32Array;
  lastY:Float32Array;
  lastWallRing:Int32Array[];
  ringIndex:number;
  lastDepth:number;
  globalSlot:number;
  ringUsed:Set<number>;
  wallUsed:Set<number>[];
};

// Assign visible single-tunnel panels ring-by-ring with multi-ring global
// cooldown, per-wall cooldown, and cross-sectional diagonal separation so
// nearby rings and same-wall neighbours never repeat the same case.
export function assignJourneyPanels<T extends JourneyTrack>(panels:T[],entries:Case[],origin:number,l:Layout):T[]{
  const groups=new Map<string,Case[]>();
  for(const entry of entries){
    const scale=String(entry.scale??entry.category);
    const list=groups.get(scale);if(list)list.push(entry);else groups.set(scale,[entry]);
  }
  const rowsPerWall=Math.max(1,l.photoRows??2);
  const slotsPerRing=4*rowsPerWall;
  const schedulers=new Map<string,BandScheduler>();
  const getScheduler=(band:string):BandScheduler|null=>{
    let s=schedulers.get(band);
    if(s)return s;
    const raw=groups.get(band);
    if(!raw?.length)return null;
    const pool=band==='E1'||band==='E2'?shuffledPool(raw,band):raw;
    const P=pool.length;
    s={
      pool,
      useCount:new Int32Array(P),
      lastGlobal:new Int32Array(P).fill(-100000),
      lastRing:new Int32Array(P).fill(-100000),
      lastX:new Float32Array(P),
      lastY:new Float32Array(P),
      lastWallRing:[0,1,2,3].map(()=>new Int32Array(P).fill(-100000)),
      ringIndex:-1,
      lastDepth:-Infinity,
      globalSlot:0,
      ringUsed:new Set<number>(),
      wallUsed:[new Set(),new Set(),new Set(),new Set()],
    };
    schedulers.set(band,s);
    return s;
  };

  const assignments=new Map<T,Case>();
  const visible=panels
    .filter(track=>!track.transfer&&(track.side===-1||track.slot<2)&&!(rowsPerWall===1&&track.slot%2===1))
    .map(track=>({track,depth:trackDepth(track,origin,l),wall:trackWall(track),row:trackRow(track)}))
    .sort((a,b)=>(Math.abs(a.depth-b.depth)>1e-4?a.depth-b.depth:0)||a.wall-b.wall||a.row-b.row);

  for(const item of visible){
    const band=journeyBand(item.depth,origin,l);
    const s=getScheduler(band);
    if(!s)continue;
    if(item.depth-s.lastDepth>1e-4){
      s.ringIndex++;
      s.lastDepth=item.depth;
      s.ringUsed.clear();
      for(const w of s.wallUsed)w.clear();
    }
    const P=s.pool.length;
    const r=s.ringIndex;
    const wall=item.wall;
    const [sx,sy]=slotCrossXY(wall,item.row,rowsPerWall);
    const targetRingGap=Math.max(1,Math.floor(P/slotsPerRing));
    const targetWallGap=Math.max(1,Math.floor(P/rowsPerWall));
    let minUse=Infinity;
    for(let i=0;i<P;i++)if(s.useCount[i]<minUse)minUse=s.useCount[i];

    let best=0,bestScore=-Infinity;
    for(let i=0;i<P;i++){
      const ringDist=r-s.lastRing[i];
      const wallDist=r-s.lastWallRing[wall][i];
      const slotDist=s.globalSlot-s.lastGlobal[i];
      let score=0;
      if(s.wallUsed[wall].has(i))score-=1e12;
      if(s.ringUsed.has(i))score-=1e10;
      if(s.lastRing[i]>=0&&ringDist<targetRingGap)score-=(targetRingGap-ringDist)*1e8;
      if(s.lastWallRing[wall][i]>=0&&wallDist<targetWallGap)score-=(targetWallGap-wallDist)*1e6;
      score-=(s.useCount[i]-minUse)*8000;
      if(s.lastRing[i]<0){
        score+=(P-i)*10;
      }else{
        const dx=sx-s.lastX[i],dy=sy-s.lastY[i];
        const crossDist2=dx*dx+dy*dy;
        score+=Math.min(ringDist,24)*400+Math.min(wallDist,32)*250+Math.min(slotDist,250)*4+crossDist2*900;
      }
      if(score>bestScore){bestScore=score;best=i;}
    }

    s.useCount[best]++;
    s.lastGlobal[best]=s.globalSlot++;
    s.lastRing[best]=r;
    s.lastX[best]=sx;
    s.lastY[best]=sy;
    s.lastWallRing[wall][best]=r;
    s.ringUsed.add(best);
    s.wallUsed[wall].add(best);
    assignments.set(item.track,s.pool[best]);
  }

  return panels.map(track=>{
    const assigned=assignments.get(track);
    return assigned?{...track,entry:assigned}:track;
  });
}

// Assign the actual visible stations together, so hidden dual-tunnel lanes
// cannot consume cases or mix the entrance, four scales and exit pools.
export function orderJourney(normal:Track[],dense:DenseTrack[],tail:FiniteTrack[],entries:Case[],origin:number,l:Layout){
  const combined:JourneyTrack[]=[...normal,...dense,...tail];
  const assigned=assignJourneyPanels(combined,entries,origin,{...l,photoRows:Math.min(2,l.photoRows??2)});
  const nLen=normal.length,dLen=dense.length;
  return {
    normal:assigned.slice(0,nLen) as Track[],
    dense:assigned.slice(nLen,nLen+dLen) as DenseTrack[],
    tail:assigned.slice(nLen+dLen) as FiniteTrack[],
  };
}
