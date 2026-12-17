import * as THREE from 'three';
import { BAND_COLORS } from './opening-gradient';

const EXIT_TRAVEL = 5.2;

type Travel = {
  target: number;
  exitTarget: number;
  singleRange: { start: number; cameraEnd: number } | null;
};

export function scrollThroughTunnel(state: Travel, distance: number) {
  const range = state.singleRange;
  if (!range) {
    state.target += distance;
    state.exitTarget = 0;
    return;
  }

  // Continue on the same scroll axis after the physical camera reaches the end.
  const position = THREE.MathUtils.clamp(state.target, range.start, range.cameraEnd);
  const next = position + state.exitTarget * EXIT_TRAVEL + distance;
  state.target = THREE.MathUtils.clamp(next, range.start, range.cameraEnd);
  state.exitTarget = THREE.MathUtils.clamp((next - range.cameraEnd) / EXIT_TRAVEL, 0, 1);
}

const stops = [...BAND_COLORS, [1, BAND_COLORS[0][1], BAND_COLORS[0][2], BAND_COLORS[0][3]] as const];
const colors = stops.map(([, h, s, l]) => {
  const color = new THREE.Color().setHSL(h / 360, s / 100, l / 100);
  return 'vec3(' + color.toArray().map(component => component.toFixed(4)).join(', ') + ')';
});
const transition = stops.slice(1).map(([at], i) =>
  'if (phase < ' + at.toFixed(3) + ') return mix(' + colors[i] + ', ' + colors[i + 1] +
  ', smoothstep(' + stops[i][0].toFixed(3) + ', ' + at.toFixed(3) + ', phase));'
).join('\n');

const vertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const fragment = [
  'uniform float uProgress;',
  'uniform vec2 uViewport;',
  'varying vec2 vUv;',
  'vec3 tunnelColor(float phase) {',
  transition,
  'return ' + colors[0] + '; }',
  'void main() {',
  '  float shape = smoothstep(0.04, 0.96, uProgress);',
  '  vec2 units = uViewport / min(uViewport.x, uViewport.y);',
  '  vec2 center = vec2(0.5, mix(0.5, 0.0, shape));',
  '  vec2 point = abs((vUv - center) * units);',
  '  float exponent = mix(12.0, 2.0, shape);',
  '  float distanceToExit = pow(pow(point.x, exponent) + pow(point.y, exponent), 1.0 / exponent);',
  '  float phase = fract(log(max(distanceToExit, 0.02) / 0.100) / log(1.56) - uProgress * 0.60);',
  '  float depth = 1.0 - smoothstep(0.16, 1.18, distanceToExit);',
  '  float sides = 1.0 - smoothstep(0.64, 1.0, abs(vUv.x * 2.0 - 1.0));',
  '  float top = 1.0 - smoothstep(0.68, 1.0, vUv.y);',
  '  vec3 wall = tunnelColor(phase) * mix(0.018, 0.92, depth * sides * top);',
  '  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;',
  '  wall = max(vec3(0.0), wall + grain * 0.04 * depth * sides * top);',
  '  float core = 1.0 - smoothstep(0.040, mix(0.085, 0.126, shape), distanceToExit);',
  '  float halo = exp(-pow(distanceToExit / mix(0.14, 0.22, shape), 1.65));',
  '  wall = mix(wall, vec3(1.0, 0.94, 0.85), halo * 0.62);',
  '  wall = mix(wall, vec3(1.0), core);',
  '  float alpha = smoothstep(0.0, 0.85, uProgress);',
  '  gl_FragColor = vec4(wall, alpha);',
  '}',
].join('\n');

export function createTunnelExit() {
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { uProgress: { value: 0 }, uViewport: { value: new THREE.Vector2(1, 1) } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();
  return {
    render(gl: THREE.WebGLRenderer, width: number, height: number, progress: number) {
      material.uniforms.uViewport.value.set(width, height);
      material.uniforms.uProgress.value = progress;
      gl.render(scene, camera);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
