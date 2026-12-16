const BAND_RATIO = 1.56;
const CREAM = [20, 100, 96] as const;
const BAND_COLORS = [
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
type Ripple = { x: number; y: number; radius: number; strength: number };

function createOpeningGrain(ctx: CanvasRenderingContext2D) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const grain = tile.getContext('2d');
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
  ramp.width = 4096;
  ramp.height = 1;
  const rampCtx = ramp.getContext('2d', { willReadFrequently: true });
  const patch = document.createElement('canvas');
  const patchCtx = patch.getContext('2d');
  if (!rampCtx || !patchCtx) return;

  let pixels: ImageData | undefined;
  let lastStops: ColorStop[] = [];
  let colors: Uint8ClampedArray | undefined;

  return (
    ctx: CanvasRenderingContext2D, centerX: number, centerY: number,
    outerRadius: number, stops: ColorStop[], { x, y, radius, strength }: Ripple,
  ) => {
    // Sample the same palette as the radial gradient. Only the small pointer
    // patch needs pixel remapping, so the full-size canvas stays on its fast path.
    if (!colors || stops.length !== lastStops.length ||
        stops.some(([offset, color], i) => offset !== lastStops[i][0] || color !== lastStops[i][1])) {
      const gradient = rampCtx.createLinearGradient(0, 0, ramp.width, 0);
      for (const [offset, color] of stops) gradient.addColorStop(offset, color);
      rampCtx.fillStyle = gradient;
      rampCtx.fillRect(0, 0, ramp.width, 1);
      colors = rampCtx.getImageData(0, 0, ramp.width, 1).data;
      lastStops = stops;
    }

    const size = Math.ceil(radius * 2) + 2;
    if (pixels?.width !== size) {
      patch.width = patch.height = size;
      pixels = patchCtx.createImageData(size, size);
    }
    const data = pixels.data;
    const left = Math.floor(x - radius);
    const top = Math.floor(y - radius);
    const radiusSquared = radius ** 2;
    const remap = .125 * radius * strength;
    for (let row = 0; row < size; row++) {
      const py = top + row + .5;
      const dySquared = (py - y) ** 2;
      for (let col = 0; col < size; col++) {
        const px = left + col + .5;
        const falloff = 1 - ((px - x) ** 2 + dySquared) / radiusSquared;
        const index = (row * size + col) * 4;
        if (falloff <= 0) {
          data[index + 3] = 0;
          continue;
        }
        const distance = Math.sqrt((px - centerX) ** 2 + (py - centerY) ** 2);
        const offset = distance + remap * falloff ** 2 * Math.min(1, distance / radius);
        const sample = Math.min(ramp.width - 1, Math.floor(offset / outerRadius * ramp.width)) * 4;
        data[index] = colors[sample];
        data[index + 1] = colors[sample + 1];
        data[index + 2] = colors[sample + 2];
        data[index + 3] = 255 * Math.min(1, falloff * 5, strength * 12);
      }
    }
    patchCtx.putImageData(pixels, 0, 0);
    ctx.drawImage(patch, left, top);
  };
}

function easeBetween(value: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

// Project one continuous colour ramp onto the faces of a rounded square.
// A superellipse grows square corners as its exponent increases.
function drawPortalWalls(ctx: CanvasRenderingContext2D, x: number, y: number,
  radius: number, stops: ColorStop[], morph: number) {
  const gradient = ctx.createLinearGradient(0, 0, 1, 0);
  for (const [offset, shade] of stops) gradient.addColorStop(offset, shade);
  const exponent = 2 + 22 * morph;
  const slices = 64;
  const point = (index: number) => {
    const angle = index * Math.PI * 2 / slices;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const length = radius / (Math.abs(dx) ** exponent + Math.abs(dy) ** exponent) ** (1 / exponent);
    return [dx * length, dy * length];
  };
  let a = point(0);
  for (let i = 1; i <= slices; i++) {
    const b = point(i);
    ctx.save();
    ctx.transform((a[0] + b[0]) / 2, (a[1] + b[1]) / 2,
      (b[0] - a[0]) / 2, (b[1] - a[1]) / 2, x, y);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(1, -1.025);
    ctx.lineTo(1, 1.025);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    a = b;
  }
}

export function createOpeningRenderer(ctx: CanvasRenderingContext2D) {
  const grain = createOpeningGrain(ctx);
  const paintDistortion = createDistortionPainter();

  return (width: number, height: number, travel: number, hue: number, progress: number, ripple?: Ripple, animate = true) => {
    drawOpeningGradient(ctx, grain, paintDistortion, width, height, travel, hue, progress, animate, ripple);
  };
}

function drawOpeningGradient(
  ctx: CanvasRenderingContext2D, grain: CanvasPattern | null,
  paintDistortion: ReturnType<typeof createDistortionPainter>,
  width: number, height: number, travel: number, hue: number, progress: number, animate: boolean, ripple?: Ripple,
) {
  const x = width / 2;
  const y = height * (1 - .5 * (animate ? easeBetween(progress, 0, .33) : 0));
  const morph = animate ? easeBetween(progress, .33, .69) : 0;
  const shortSide = Math.min(width, height);
  const reach = Math.hypot(x, y);
  // Geometric spacing makes the far bands narrower. Wrapping by one full
  // band keeps their outward motion continuous while the viewer advances.
  const fraction = travel - Math.floor(travel);
  const firstRadius = shortSide * .12 * BAND_RATIO ** (fraction - 4);
  const count = Math.ceil(Math.log(reach / firstRadius) / Math.log(BAND_RATIO));
  const outerRadius = firstRadius * BAND_RATIO ** count;
  const banded = ctx.createRadialGradient(x, y, 0, x, y, outerRadius);
  const color = (h: number, s: number, l: number) => `hsl(${h + hue} ${s}% ${l}%)`;

  const stops: ColorStop[] = [[0, color(...CREAM)]];
  let innerRadius = firstRadius;
  for (let band = 0; band < count; band++) {
    const nextRadius = firstRadius * BAND_RATIO ** (band + 1);
    for (const [offset, h, s, l] of BAND_COLORS) {
      const radius = innerRadius + (nextRadius - innerRadius) * offset;
      stops.push([radius / outerRadius, color(h, s, l)]);
    }
    innerRadius = nextRadius;
  }
  stops.push([1, color(...CREAM)]);
  for (const [offset, shade] of stops) banded.addColorStop(offset, shade);
  if (morph > 0) {
    drawPortalWalls(ctx, x, y, outerRadius, stops, morph);
  } else {
    ctx.fillStyle = banded;
    ctx.fillRect(0, 0, width, height);
  }
  if (ripple) paintDistortion?.(ctx, x, y, outerRadius, stops, ripple);

  const depth = ctx.createRadialGradient(x, y, 0, x, y, shortSide * .16);
  depth.addColorStop(0, color(157, 35, 10));
  depth.addColorStop(.48, color(151, 72, 19));
  depth.addColorStop(1, `hsl(${151 + hue} 72% 27% / 0)`);
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, width, height);

  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, width, height);
  }

  if (progress > 0) {
    ctx.fillStyle = 'rgba(18, 18, 22,' + (.84 * easeBetween(progress, .2, .76)) + ')';
    ctx.fillRect(0, 0, width, height);
    const reveal = easeBetween(progress, .70, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    if (animate && reveal > 0) {
      const radius = Math.max(width, height) * .54 * reveal;
      ctx.beginPath();
      ctx.roundRect(x - radius, y - radius, radius * 2, radius * 2, radius * .065);
      ctx.fillStyle = '#000';
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,' + reveal + ')';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
