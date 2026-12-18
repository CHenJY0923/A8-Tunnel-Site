import type {Tuning} from './tuning';

export default function PhotoLayoutPanel({value,onChange,onClose}:{value:Tuning;onChange:(key:keyof Tuning,value:number)=>void;onClose:()=>void}) {
  return <aside className="compression-tuning-panel photo-layout-panel" aria-label="图片布局面板" onPointerDown={event=>event.stopPropagation()} onWheel={event=>event.stopPropagation()}>
    <header><span>图片布局</span><button type="button" onClick={onClose} aria-label="关闭图片布局面板">×</button><kbd>Alt+4</kbd></header>
    <label htmlFor="photo-size"><span>图片大小</span><output>{Math.round(value.photoScale*100)}%</output></label>
    <input id="photo-size" type="range" min=".45" max="1.6" step=".05" value={value.photoScale} onChange={event=>onChange('photoScale',event.currentTarget.valueAsNumber)}/>
    <label htmlFor="photo-rows"><span>每面墙的行数</span><output>{value.photoRows} 行</output></label>
    <input id="photo-rows" type="range" min="1" max="5" step="1" value={value.photoRows} onChange={event=>onChange('photoRows',event.currentTarget.valueAsNumber)}/>
    <label htmlFor="photo-ring-spacing"><span>相邻两圈的纵深间距</span><output>{value.ringSpacing.toFixed(2)} ×</output></label>
    <input id="photo-ring-spacing" type="range" min=".15" max=".5" step=".01" value={value.ringSpacing} onChange={event=>onChange('ringSpacing',event.currentTarget.valueAsNumber)}/>
    <button type="button" onClick={()=>{onChange('photoScale',1);onChange('photoRows',2);onChange('ringSpacing',0.5)}}>恢复默认</button>
  </aside>;
}
