import type {Case as ArchiveCase} from './model-tuned';
type Case=Pick<ArchiveCase,'id'|'image'>;
import packUrl from './color-previews.bin?url';
import entrancePackUrl from './entrance-previews.bin?url';

export type FifthPreview={src:string;image:HTMLImageElement;aspect:number};
const key=(entry:Case)=>entry.id+'|'+entry.image;
const tunnelImages=new Map<string,Promise<FifthPreview>>();
const tunnelReady=new Map<string,FifthPreview>();
export const cachedTunnelPreview=(entry:Case)=>tunnelReady.get(key(entry));
const ready=new Map<string,FifthPreview>();
const pending=new Map<string,Promise<FifthPreview>>();
export const cachedFifthPreview=(entry:Case)=>ready.get(key(entry));

function decode(src:string):Promise<FifthPreview>{
  const image=new Image();
  image.decoding='async';
  image.src=src;
  return image.decode().then(()=>({src,image,aspect:image.naturalWidth/image.naturalHeight}));
}

export function tunnelPreviewUrl(entry:Case){
  return entry.image.includes('/images/catalogue/')
    ?entry.image.replace('/images/catalogue/','/images/tunnel-preview/').replace(/\.[^/.]+$/,'.webp')
    :entry.image;
}

export function loadTunnelPreview(entry:Case){
  const id=key(entry);
  const found=tunnelImages.get(id);
  if(found){tunnelImages.delete(id);tunnelImages.set(id,found);return found;}
  const preview=tunnelPreviewUrl(entry);
  const request=decode(preview).catch(()=>preview===entry.image ? Promise.reject(new Error('Image unavailable')) : decode(entry.image))
    .then(resource=>{if(tunnelImages.get(id)===request)tunnelReady.set(id,resource);return resource;});
  tunnelImages.set(id,request);
  if(tunnelImages.size>32){
    const oldest=tunnelImages.keys().next().value!;
    tunnelImages.delete(oldest);tunnelReady.delete(oldest);
  }
  request.catch(()=>{if(tunnelImages.get(id)===request)tunnelImages.delete(id);});
  return request;
}

// One UTF-8 JSON line indexes the concatenated WebP images by case ID.
// Byte ranges are relative to the first byte following the newline.
async function readPack(url:string){
  const response=await fetch(url);
  if(!response.ok)throw new Error('Preview pack unavailable');
  const bytes=new Uint8Array(await response.arrayBuffer());
  const end=bytes.indexOf(10);
  const ranges:Record<string,[number,number]>=JSON.parse(new TextDecoder().decode(bytes.subarray(0,end)));
  const data=new Blob([bytes.subarray(end+1)]);
  const urls=new Map<string,string>();
  for(const [id,[start,stop]] of Object.entries(ranges)){
    urls.set(id,URL.createObjectURL(data.slice(start,stop,'image/webp')));
  }
  return urls;
}
let pack:Promise<Map<string,string>>|undefined;
export function preloadColorPack(){
  return pack??=readPack(packUrl).catch(()=>new Map<string,string>());
}

let entrancePack:Promise<Map<string,string>>|undefined;
function previewUrl(entry:Case){
  if(!entry.id.startsWith('E1-'))return preloadColorPack().then(urls=>urls.get(entry.id));
  return (entrancePack??=readPack(entrancePackUrl).catch(()=>new Map<string,string>()))
    .then(urls=>urls.get(entry.id));
}

export function loadFifthPreview(entry:Case):Promise<FifthPreview>{
  const id=key(entry),cached=ready.get(id);
  if(cached)return Promise.resolve(cached);
  const found=pending.get(id);
  if(found)return found;
  const request=previewUrl(entry).then(url=>{
    return url?decode(url).catch(()=>loadTunnelPreview(entry)):loadTunnelPreview(entry);
  }).then(value=>{
    ready.set(id,value);
    return value;
  }).finally(()=>pending.delete(id));
  pending.set(id,request);
  return request;
}

export async function warmFifthPreviews(entries:Case[],concurrency=12){
  const queue=[...new Map(entries.filter(e=>e.image&&!cachedFifthPreview(e)).map(e=>[key(e),e])).values()];
  await Promise.all(Array.from({length:Math.min(concurrency,queue.length)},async()=>{
    while(queue.length){
      const entry=queue.shift()!;
      try{await loadFifthPreview(entry);}catch{/* Allow retries when hovered. */}
    }
  }));
}
