import * as THREE from 'three';

type ColorBand = readonly [end: number, color: string];

// Each run is one tunnel's color sequence, from the foreground to the vanishing point.
// Long blocks of color alternate with short accents and near-black intervals.
const tunnelBands = {
  blue: [
    [.13, '#253b55'], [.25, '#567d98'], [.30, '#a0c7d7'],
    [.41, '#1e4157'], [.48, '#0f242b'], [.51, '#eac682'], [.53, '#b67149'],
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
    [.12, '#b86c38'], [.19, '#eea343'], [.23, '#f6ca75'], [.28, '#ffe9b0'],
    [.34, '#d88342'], [.45, '#563e2e'], [.52, '#2e222c'],
    [.60, '#a14f69'], [.66, '#6c668c'], [.76, '#44687e'],
    [.85, '#2b484e'], [.92, '#f3c56d'], [1, '#745130'],
  ],
  purple: [
    [.10, '#38243c'], [.21, '#742b60'], [.28, '#e04788'], [.31, '#f4659a'],
    [.38, '#f89499'], [.46, '#8e374d'], [.55, '#2b203a'],
    [.65, '#29486c'], [.72, '#799db4'], [.78, '#edbb87'],
    [.89, '#bf635b'], [1, '#42263e'],
  ],
  green: [
    [.16, '#182f29'], [.27, '#435e47'], [.36, '#7c8254'],
    [.42, '#dcbb62'], [.46, '#f4d895'], [.54, '#b56b42'],
    [.64, '#273332'], [.76, '#355e69'], [.81, '#8ab2ba'],
    [.87, '#793952'], [1, '#301e37'],
  ],
  dark: [
    [.17, '#392936'], [.31, '#7d566c'], [.41, '#be867f'],
    [.47, '#efb67c'], [.59, '#795148'], [.67, '#382f41'],
    [.84, '#46697c'], [.91, '#78959c'], [1, '#252f33'],
  ],
} satisfies Record<string, readonly ColorBand[]>;

export type ColorTunnelFamily = keyof typeof tunnelBands;

export function colorFrameTint(family: ColorTunnelFamily, depth: number, thumbnailValue: number) {
  const bands = tunnelBands[family];
  const index = bands.findIndex(([end]) => depth <= end);
  const [end, color] = bands[index];
  const tint = new THREE.Color(color);
  const next = bands[index + 1];

  if (next) {
    const start = bands[index - 1]?.[0] ?? 0;
    const transition = THREE.MathUtils.smoothstep(depth, start + (end - start) * .75, end);
    tint.lerp(new THREE.Color(next[1]), transition);
  }

  // Preserve a small tonal variation between thumbnails sharing a color band.
  return tint.multiplyScalar(THREE.MathUtils.lerp(.80, 1.06, thumbnailValue));
}
