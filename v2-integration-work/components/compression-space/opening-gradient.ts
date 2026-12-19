const BAND_RATIO = 1.56;
const CREAM = [20, 100, 96] as const;
export const BAND_COLORS = [
  [0, ...CREAM],
  [.12, 350, 100, 83],
  [.32, 351, 100, 55],
  [.50, 305, 100, 50],
  [.58, 281, 60, 43],
  [.73, 149, 94, 28],
  [.81, 125, 70, 32],
  [.96, 36, 100, 52],
] as const;

type ColorStop = [offset: number, color: string];
export type RippleNode = { x: number; y: number; radius: number; strength: number; weight?: number };
type RippleInput = RippleNode | readonly RippleNode[];

function createOpeningGrain(ctx: CanvasRenderingContext2D) {
  const tile = typeof document === 'undefined' ? new OffscreenCanvas(192,192) : document.createElement('canvas');
  tile.width = tile.height = 192;
  const grain = tile.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!grain) return null;

  const pixels = grain.createImageData(tile.width, tile.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shade = Math.random() < .5 ? 0 : 255;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
    pixels.data[i + 3] = Math.random() * 54;
  }
  grain.putImageData(pixels, 0, 0);
  return ctx.createPattern(tile, 'repeat');
}

function createDistortionPainter() {
  const ramp = document.createElement('canvas');
  ramp.width = 512;
  ramp.height = 1;
  const rampCtx = ramp.getContext('2d', { willReadFrequently: true });
  const patch = document.createElement('canvas');
  const patchCtx = patch.getContext('2d');
  if (!rampCtx || !patchCtx) return;

  let pixels: ImageData | undefined;
  let lastStops: ColorStop[] = [];
  let colors: Uint8ClampedArray | undefined;

  return (
    ctx: CanvasRenderingContext2D, width: number, height: number, centerX: number, centerY: number,
    outerRadius: number, stops: ColorStop[], ripple: RippleInput,
  ) => {
    const rawNodes = Array.isArray(ripple) ? ripple : [ripple];
    const active: RippleNode[] = [];
    for (let i = 0; i < rawNodes.length; i++) {
      const node = rawNodes[i];
      if (node.strength > .004 && node.radius > 1) active.push(node);
    }
    if (!active.length) return;

    // Sample the same palette as the radial gradient. Only the pointer
    // distortion region needs pixel remapping, keeping the full canvas fast.
    if (!colors || stops.length !== lastStops.length ||
        stops.some(([offset, color], i) => offset !== lastStops[i][0] || color !== lastStops[i][1])) {
      const gradient = rampCtx.createLinearGradient(0, 0, ramp.width, 0);
      for (const [offset, color] of stops) gradient.addColorStop(offset, color);
      rampCtx.fillStyle = gradient;
      rampCtx.fillRect(0, 0, ramp.width, 1);
      colors = rampCtx.getImageData(0, 0, ramp.width, 1).data;
      lastStops = stops;
    }

    let minX = width, minY = height, maxX = 0, maxY = 0;
    for (let i = 0; i < active.length; i++) {
      const n = active[i];
      minX = Math.min(minX, n.x - n.radius);
      minY = Math.min(minY, n.y - n.radius);
      maxX = Math.max(maxX, n.x + n.radius);
      maxY = Math.max(maxY, n.y + n.radius);
    }
    const left = Math.max(0, Math.floor(minX));
    const top = Math.max(0, Math.floor(minY));
    const right = Math.min(Math.ceil(width), Math.ceil(maxX) + 1);
    const bottom = Math.min(Math.ceil(height), Math.ceil(maxY) + 1);
    const patchW = right - left;
    const patchH = bottom - top;
    if (patchW <= 0 || patchH <= 0) return;

    if (!pixels || patch.width < patchW || patch.height < patchH) {
      patch.width = Math.max(patch.width, Math.ceil(patchW / 32) * 32);
      patch.height = Math.max(patch.height, Math.ceil(patchH / 32) * 32);
      pixels = patchCtx.createImageData(patch.width, patch.height);
    }
    const stride = patch.width;
    const data = pixels.data;
    const count = active.length;
    const nx = active.map(n => n.x);
    const ny = active.map(n => n.y);
    const invR2 = active.map(n => 1 / (n.radius * n.radius));
    const nw = active.map(n => (n.weight ?? 1) * n.strength);
    const ns = active.map(n => n.strength);
    const leadRadius = active[0].radius;
    const remap = .152 * leadRadius;
    const rampScale = ramp.width / outerRadius;
    const maxSample = ramp.width - 1;

    for (let row = 0; row < patchH; row++) {
      const py = top + row + .5;
      const cy = py - centerY;
      const cy2 = cy * cy;
      const rowOffset = row * stride;
      for (let col = 0; col < patchW; col++) {
        const px = left + col + .5;
        let field = 0;
        let maxFalloff = 0;
        let maxStrength = 0;
        for (let k = 0; k < count; k++) {
          const dx = px - nx[k];
          const dy = py - ny[k];
          const f = 1 - (dx * dx + dy * dy) * invR2[k];
          if (f > 0) {
            field += f * f * nw[k];
            if (f > maxFalloff) maxFalloff = f;
            if (ns[k] > maxStrength) maxStrength = ns[k];
          }
        }
        const index = (rowOffset + col) * 4;
        if (field <= .0004) {
          data[index + 3] = 0;
          continue;
        }
        const cx = px - centerX;
        const distance = Math.sqrt(cx * cx + cy2);
        const softField = Math.min(1.15, field);
        const offset = distance + remap * softField * Math.min(1, distance / leadRadius);
        const sample = Math.min(maxSample, Math.floor(offset * rampScale)) * 4;
        data[index] = colors[sample];
        data[index + 1] = colors[sample + 1];
        data[index + 2] = colors[sample + 2];
        data[index + 3] = 255 * Math.min(1, maxFalloff * 5, softField * 18, maxStrength * 12);
      }
    }
    patchCtx.putImageData(pixels, 0, 0, 0, 0, patchW, patchH);
    ctx.drawImage(patch, 0, 0, patchW, patchH, left, top, patchW, patchH);
  };
}

export function createOpeningGrainDataUrl() {
  if (typeof document === 'undefined') return '';
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const grain = tile.getContext('2d');
  if (!grain) return '';
  const pixels = grain.createImageData(tile.width, tile.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shade = Math.random() < .5 ? 0 : 255;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
    pixels.data[i + 3] = Math.random() * 54;
  }
  grain.putImageData(pixels, 0, 0);
  return tile.toDataURL();
}

export function createOpeningRenderer(ctx: CanvasRenderingContext2D, includeGrain = true) {
  const grain = includeGrain ? createOpeningGrain(ctx) : null;
  const paintDistortion = typeof document === 'undefined' ? undefined : createDistortionPainter();

  return (width: number, height: number, travel: number, hue: number, reveal: number, ripple?: RippleInput, dim = 0, flight = 0) => {
    drawOpeningGradient(ctx, grain, paintDistortion, width, height, travel, hue, reveal, ripple, dim, flight);
  };
}

function drawOpeningGradient(
  ctx: CanvasRenderingContext2D, grain: CanvasPattern | null,
  paintDistortion: ReturnType<typeof createDistortionPainter>,
  width: number, height: number, travel: number, hue: number, reveal: number, ripple?: RippleInput, dim = 0, flight = 0,
) {
  const x = width / 2;
  // Keep the projection centre on the bottom edge throughout the flight.
  const y = height;
  const shortSide = Math.min(width, height);
  const reach = Math.hypot(x, y);
  // Geometric spacing makes the far bands narrower. Wrapping by one full
  // band keeps their outward motion continuous while the viewer advances.
  const fraction = travel - Math.floor(travel);
  const firstRadius = shortSide * .12 * BAND_RATIO ** (fraction - 4);
  const count = Math.ceil(Math.log(reach / firstRadius) / Math.log(BAND_RATIO));
  // Each band sits on a plane perpendicular to the viewing axis. Move the
  // camera through the planes so close bands pass faster than distant ones.
  const advance=6.4*flight*flight;
  const project=(r:number)=>reach/Math.max(.002,reach/r-advance);
  const outerRadius = flight ? 4*reach : firstRadius * BAND_RATIO ** count;
  const banded = ctx.createRadialGradient(x, y, 0, x, y, outerRadius);
  const color = (h: number, s: number, l: number) => `hsl(${h + hue} ${s}% ${l}%)`;

  const stops: ColorStop[] = [[0, color(...CREAM)]];
  let innerRadius = firstRadius;
  for (let band = 0; band < count; band++) {
    const nextRadius = firstRadius * BAND_RATIO ** (band + 1);
    for (const [offset, h, s, l] of BAND_COLORS) {
      const radius = innerRadius + (nextRadius - innerRadius) * offset;
      const projected=flight?project(radius):radius;
      stops.push([Math.min(1,projected / outerRadius), color(h+flight*band*3, s, l)]);
      if(projected>=outerRadius)break;
    }
    if(stops[stops.length-1][0]>=1)break;
    innerRadius = nextRadius;
  }
  if(stops[stops.length-1][0]<1)stops.push([1, color(...CREAM)]);
  for (const [offset, shade] of stops) banded.addColorStop(offset, shade);
  ctx.fillStyle = banded;
  ctx.fillRect(0, 0, width, height);
  if (ripple) paintDistortion?.(ctx, width, height, x, y, outerRadius, stops, ripple);

  const extent = shortSide * .16*(1-.4*flight);
  const depth = ctx.createRadialGradient(x, y, 0, x, y, extent);
  depth.addColorStop(0, color(157, 35, 10));
  depth.addColorStop(.48, color(151, 72, 19));
  depth.addColorStop(1, `hsl(${151 + hue} 72% 27% / 0)`);
  ctx.fillStyle = depth;
  ctx.fillRect(x - extent, y - extent, extent * 2, extent * 2);

  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, width, height);
  }

  if (dim > 0) {
    ctx.fillStyle = 'rgba(18,18,22,' + .75 * dim * dim * (3 - 2 * dim) + ')';
    ctx.fillRect(0, 0, width, height);
  }

  if (reveal > 0) {
    const radius = reach * 1.42 * reveal;
    const aperture = ctx.createRadialGradient(x, y, radius * .72, x, y, radius);
    aperture.addColorStop(0, '#000');
    aperture.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = aperture;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }
}

export type Flight={width:number;height:number;travel:number;hue:number;duration:number;start:number};
export function fly(ctx:CanvasRenderingContext2D,options:Flight,finish:()=>void) {
  const {width,height,travel,hue,duration,start}=options;
  const render=createOpeningRenderer(ctx);
  const tick=()=>{
    const t=Math.min(1,Math.max(0,(performance.timeOrigin+performance.now()-start)/duration));
    const dim=Math.max(0,(t-.70)/.30),reveal=Math.max(0,(t-.72)/.28);
    render(width,height,travel,hue+158*t+42*t*t,reveal*reveal,undefined,dim,t);
    if(t<1)requestAnimationFrame(tick);
    else finish();
  };
  tick();
}
