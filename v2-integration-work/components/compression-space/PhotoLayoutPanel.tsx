'use client';
import { DEFAULT_TUNING, TUNING_LIMITS, type Tuning } from './tuning';

export default function PhotoLayoutPanel({ value, onChange, onClose }: {
  value: Tuning;
  onChange: (key: keyof Tuning, value: number) => void;
  onClose: () => void;
}) {
  const scale = value.photoScale ?? DEFAULT_TUNING.photoScale;
  const rows = value.photoRows ?? DEFAULT_TUNING.photoRows;
  const ringSpacing = value.ringSpacing ?? DEFAULT_TUNING.ringSpacing;
  const setRows = (next: number) => onChange('photoRows',
    Math.max(TUNING_LIMITS.photoRows.min, Math.min(TUNING_LIMITS.photoRows.max, Math.round(next))));
  return <aside className="compression-tuning-panel photo-layout-panel" aria-label="图片布局控制面板"
    onPointerDown={event => event.stopPropagation()}
    onWheel={event => event.stopPropagation()}>
    <header>
      <span>图片控制面板</span>
      <div className="photo-layout-header-actions">
        <kbd>Alt+4</kbd>
        <button type="button" onClick={onClose} aria-label="关闭图片控制面板">×</button>
      </div>
    </header>
    <label htmlFor="photo-size">
      <span>整体图片大小</span><output>{Math.round(scale * 100)}%</output>
    </label>
    <input id="photo-size" type="range"
      min={TUNING_LIMITS.photoScale.min} max={TUNING_LIMITS.photoScale.max}
      step={TUNING_LIMITS.photoScale.step} value={scale}
      onChange={event => onChange('photoScale', event.currentTarget.valueAsNumber)}/>
    <label htmlFor="photo-rows">
      <span>每面墙图片行数</span>
      <span className="photo-row-stepper">
        <button type="button" onClick={() => setRows(rows - 1)} disabled={rows <= TUNING_LIMITS.photoRows.min} aria-label="减少行数">−</button>
        <output>{rows} 行</output>
        <button type="button" onClick={() => setRows(rows + 1)} disabled={rows >= TUNING_LIMITS.photoRows.max} aria-label="增加行数">+</button>
      </span>
    </label>
    <input id="photo-rows" type="range"
      min={TUNING_LIMITS.photoRows.min} max={TUNING_LIMITS.photoRows.max}
      step={TUNING_LIMITS.photoRows.step} value={rows}
      onChange={event => setRows(event.currentTarget.valueAsNumber)}/>
    <label htmlFor="photo-ring-spacing">
      <span>相邻两圈的纵深间距</span><output>{ringSpacing.toFixed(2)} ×</output>
    </label>
    <input id="photo-ring-spacing" type="range"
      min={TUNING_LIMITS.ringSpacing.min} max={TUNING_LIMITS.ringSpacing.max}
      step={TUNING_LIMITS.ringSpacing.step} value={ringSpacing}
      onChange={event => onChange('ringSpacing', event.currentTarget.valueAsNumber)}/>
    <button type="button" className="photo-layout-reset"
      onClick={() => {
        onChange('photoScale', DEFAULT_TUNING.photoScale);
        onChange('photoRows', DEFAULT_TUNING.photoRows);
        onChange('ringSpacing', DEFAULT_TUNING.ringSpacing);
      }}>
      恢复默认
    </button>
  </aside>;
}
