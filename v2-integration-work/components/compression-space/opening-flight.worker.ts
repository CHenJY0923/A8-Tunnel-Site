import {fly,type Flight} from './opening-gradient';

self.onmessage=({data}:{data:Flight & {canvas:OffscreenCanvas}})=>{
  const ctx=data.canvas.getContext('2d')!;
  ctx.scale(data.canvas.width/data.width,data.canvas.height/data.height);
  fly(ctx as unknown as CanvasRenderingContext2D,data,()=>self.postMessage('done'));
};
