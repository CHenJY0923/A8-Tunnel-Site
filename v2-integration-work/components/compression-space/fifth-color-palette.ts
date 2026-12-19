import * as THREE from 'three';
import imageStrips from './fifth-image-strips.json';
import { FIFTH_COLOR_STYLE as style } from './fifth-color-optics';

type ColorBand = readonly [end: number, color: string];

// Each run is one tunnel's color sequence, from the foreground to the vanishing point.
// Long blocks of color alternate with short accents and near-black intervals.
const tunnelBands = {
  blue: [
    [.14, '#173442'], [.20, '#468cac'], [.34, '#759aa9'],
    [.46, '#122631'], [.49, '#ef642d'], [.55, '#ead6a9'],
    [.60, '#bb496e'], [.71, '#554870'], [.81, '#283346'],
    [.91, '#456f79'], [1, '#0d1b21'],
  ],
  red: [
    [.08, '#502637'], [.18, '#be4771'], [.24, '#fa8c66'],
    [.38, '#8f4027'], [.47, '#291d26'], [.56, '#55416b'],
    [.62, '#6b99ac'], [.68, '#f4c490'], [.78, '#9d5147'],
    [.90, '#451c31'], [1, '#2c2e42'],
  ],
  light: [
    [.10, '#435d63'], [.24, '#78a9bf'], [.30, '#bfdde0'],
    [.37, '#fff0cc'], [.42, '#ffac55'], [.51, '#b34d34'], [.54, '#e7775b'],
    [.59, '#aa3665'], [.69, '#2d203e'], [.80, '#253d4a'],
    [.90, '#7daabf'], [1, '#bb967a'],
  ],
  cyan: [
    [.12, '#1e3731'], [.22, '#456d64'], [.32, '#759f9d'],
    [.36, '#f5dfa3'], [.43, '#dd9454'], [.46, '#edb982'], [.54, '#493636'],
    [.65, '#173745'], [.76, '#44758c'], [.81, '#be5b83'],
    [.90, '#4f3451'], [1, '#0f242a'],
  ],
  yellow: [
    [.09, '#633a24'], [.18, '#bd6331'], [.27, '#f58c30'], [.31, '#b88364'],
    [.37, '#192d38'], [.48, '#f6dda9'], [.62, '#422b23'],
    [.67, '#f8c849'], [.71, '#6f9eaa'], [.88, '#b38265'], [1, '#e25a36'],
  ],
  purple: [
    [.04, '#e23e81'], [.12, '#281b30'], [.28, '#62578f'], [.32, '#946780'],
    [.35, '#efd3b0'], [.44, '#372131'], [.63, '#dd3f82'],
    [.69, '#e87451'], [.75, '#192e3c'], [.83, '#55768f'], [1, '#80334f'],
  ],
  green: [
    [.19, '#677d64'], [.308, '#122928'], [.39, '#26594e'],
    [.42, '#f1c757'], [.47, '#729fac'], [.61, '#34594d'],
    [.76, '#142825'], [.85, '#dec99c'], [.90, '#655069'], [1, '#245446'],
  ],
  dark: [
    [.17, '#392936'], [.31, '#7d566c'], [.41, '#be867f'],
    [.47, '#efb67c'], [.59, '#795148'], [.67, '#382f41'],
    [.84, '#46697c'], [.91, '#78959c'], [1, '#252f33'],
  ],
} satisfies Record<string, readonly ColorBand[]>;

export type ColorTunnelFamily = keyof typeof tunnelBands;

export type PhotoColorProfile = {
  primary: number[];
  hue: number;
  value: number;
  family: ColorTunnelFamily;
  palette: { rgb: number[]; area: number }[];
};

export type ColorStroke = { tint: THREE.Color; width: number; samples: Uint8Array };

// Each packed row is 24 RGB samples from diagonal slices of the bundled WebP preview.
const sampleCount = imageStrips.samples;
const strips: Record<string, string> = imageStrips.strips;
const families = Object.keys(tunnelBands) as ColorTunnelFamily[];
const srgb = THREE.SRGBColorSpace;
const photoColor = (rgb: readonly number[]) => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], srgb);
const emphasisHues = [.036, .13, .55, .60, .76, .93];
const hueDifference = (from: number, to: number) => THREE.MathUtils.euclideanModulo(to - from + .5, 1) - .5;
const hsl = (color: THREE.Color) => color.getHSL({ h: 0, s: 0, l: 0 }, srgb);

export function tunnelBandColorAt(family: ColorTunnelFamily, depth: number): THREE.Color {
  const bands = tunnelBands[family];
  const index = bands.findIndex(([end]) => depth <= end);
  const safeIndex = index === -1 ? bands.length - 1 : index;
  const [end, color] = bands[safeIndex];
  const anchor = new THREE.Color(color);
  const start = bands[safeIndex - 1]?.[0] ?? 0;
  const next = bands[safeIndex + 1];
  if (next) {
    const amount = THREE.MathUtils.smoothstep(depth, start + (end - start) * (1 - style.bandTransition), end);
    anchor.lerp(new THREE.Color(next[1]), amount);
  }
  return anchor;
}

// Extract representative vivid wireframe colors directly from tunnelBands so
// the Fifth Space entry transit rings match the exact destination wireframe palette.
export function fifthTransitPalette(): THREE.Color[] {
  return [
    '#fa8c66', '#f58c30', '#f8c849', '#677d64',
    '#759f9d', '#468cac', '#dd3f82', '#bfdde0',
    '#be4771', '#f6dda9',
  ].map(hex => new THREE.Color(hex));
}

function frameVariation(family: ColorTunnelFamily, index: number) {
  const seed = Math.imul(families.indexOf(family) + 1, 0x9e3779b1) ^ index;
  const mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 0x100000000;
}

export function colorFrameStroke(family: ColorTunnelFamily, depth: number, localIndex: number,
  entryId: string, thumbnail: PhotoColorProfile): ColorStroke {
  const anchor = tunnelBandColorAt(family, depth);

  const reference = hsl(anchor);
  const primary = hsl(photoColor(thumbnail.primary));
  const swatches = thumbnail.palette.slice(0, 12).map(entry => hsl(photoColor(entry.rgb)));
  const secondary = swatches[1] ?? primary;
  const variation = frameVariation(family, localIndex);
  const contrasting = reference.l > .23 && reference.l < .68 && secondary.s > .25
    && variation > 1 - style.accentFraction;
  const accentHue = contrasting ? hueDifference(reference.h, secondary.h) * .30 : 0;
  const emphasis = Math.max(...emphasisHues.map(hue =>
    1 - THREE.MathUtils.smoothstep(Math.abs(hueDifference(hue, reference.h + accentHue)), .035, .105)))
    * THREE.MathUtils.smoothstep(reference.s, .14, .58);
  const shadow = Math.min(primary.l, ...swatches.map(swatch => swatch.l));
  const highlight = Math.max(primary.l, ...swatches.map(swatch => swatch.l));
  const tonalCenter = (shadow + highlight) * .5;
  const tonalRange = Math.max(.24, highlight - shadow);
  const packed = strips[entryId] ? atob(strips[entryId]) : null;
  const pixels = new Uint8Array(sampleCount * 4);
  const average = new THREE.Color(0, 0, 0);
  const sample = new THREE.Color();
  const value = { r: 0, g: 0, b: 0 };

  for (let i = 0; i < sampleCount; i++) {
    const offset = i * 3;
    const swatch = packed
      ? hsl(sample.setRGB(packed.charCodeAt(offset) / 255, packed.charCodeAt(offset + 1) / 255, packed.charCodeAt(offset + 2) / 255, srgb))
      : primary;
    const sourceHue = swatch.s > .10 ? swatch.h : secondary.h;
    const hue = reference.h + accentHue
      + hueDifference(reference.h, sourceHue) * style.sourceHue * Math.max(swatch.s, secondary.s * .5);
    const saturation = THREE.MathUtils.lerp(reference.s, Math.max(swatch.s, primary.s * .6), style.sourceChroma);
    const chroma = THREE.MathUtils.lerp(saturation, 1, emphasis * style.emphasisChroma);
    const tone = THREE.MathUtils.clamp((swatch.l - tonalCenter) / tonalRange, -.55, .55) * style.sourceContrast;
    const mid = THREE.MathUtils.clamp(reference.l + tone * Math.min(reference.l, 1 - reference.l), 0, 1);
    const shadowScale = THREE.MathUtils.lerp(style.shadowLevel, 1, THREE.MathUtils.smoothstep(mid, .08, .36));
    const lightLift = (1 - mid) * style.highlightLift * THREE.MathUtils.smoothstep(mid, .40, .85);
    const colorLift = emphasis * THREE.MathUtils.smoothstep(mid, .23, .52) * (1 - THREE.MathUtils.smoothstep(mid, .62, .85));
    const lightness = THREE.MathUtils.clamp(mid * shadowScale + lightLift + colorLift * .075 + (contrasting ? .032 : 0), .008, .98);
    // The atlas is stored in sRGB. RGB is decoded by the GPU, while alpha
    // carries ink coverage for accents and highlights instead of display color.
    sample.setHSL(hue, chroma, lightness, srgb);
    average.add(sample);
    sample.getRGB(value, srgb);
    const ink = Math.max(emphasis * THREE.MathUtils.smoothstep(lightness, .29, .58),
      THREE.MathUtils.smoothstep(lightness, .59, .85));
    pixels.set([Math.round(value.r * 255), Math.round(value.g * 255), Math.round(value.b * 255), Math.round(ink * 255)], i * 4);
  }

  const accent = style.accentRate * (.55 + reference.l + secondary.s * .3);
  const widthRange = variation < accent ? style.accentWidth : style.narrowWidth;
  const width = THREE.MathUtils.lerp(widthRange[0], widthRange[1], frameVariation(family, localIndex + 773))
    * THREE.MathUtils.lerp(style.darkWidth, 1, THREE.MathUtils.smoothstep(reference.l, .08, .46));

  return { tint: average.multiplyScalar(1 / sampleCount), width, samples: pixels };
}

export function createColorStripTexture(strokes: readonly ColorStroke[]) {
  const rows = Math.max(1, strokes.length);
  const pixels = new Uint8Array(sampleCount * rows * 4);
  strokes.forEach((stroke, index) => pixels.set(stroke.samples, index * sampleCount * 4));
  const texture = new THREE.DataTexture(pixels, sampleCount, rows);
  texture.colorSpace = srgb;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
