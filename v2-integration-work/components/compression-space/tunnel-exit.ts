import * as THREE from 'three';
import { BAND_COLORS } from './opening-gradient';

const SCROLL_DISTANCE = 15;
const TUNNEL_LENGTH = 32;
const OUTSIDE_LENGTH = 9;
const RINGS = 72;
const RING_VERTICES = 73;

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
  const gallery = THREE.MathUtils.clamp(state.target, range.start, range.cameraEnd);
  const next = gallery + state.exitTarget * SCROLL_DISTANCE + distance;
  state.target = THREE.MathUtils.clamp(next, range.start, range.cameraEnd);
  state.exitTarget = THREE.MathUtils.clamp((next - range.cameraEnd) / SCROLL_DISTANCE, 0, 1);
}

export function passageView(progress: number, join: number, remaining: number) {
  const cameraTravel = progress * (join + TUNNEL_LENGTH + OUTSIDE_LENGTH);
  const distanceInside = cameraTravel - join - remaining;
  const distanceOutside = distanceInside - TUNNEL_LENGTH;
  const galleryOpacity = 1 - THREE.MathUtils.smoothstep(progress, .01, .24);
  const tunnelOpacity = THREE.MathUtils.smoothstep(progress, .008, .20);
  const chromeFade = THREE.MathUtils.smoothstep(progress, .008, .15);
  return {
    cameraTravel,
    distanceInside,
    distanceOutside,
    galleryOpacity,
    tunnelOpacity,
    chromeFade,
    sky: THREE.MathUtils.smoothstep(distanceInside, TUNNEL_LENGTH * .36, TUNNEL_LENGTH * .86),
    text: THREE.MathUtils.smoothstep(distanceOutside, .9, 6.8),
  };
}

const stops = [...BAND_COLORS, [1, ...BAND_COLORS[0].slice(1)] as [number, number, number, number]];
const colors = stops.map(([, h, s, l]) => {
  const color = new THREE.Color().setHSL(h / 360, s / 100, l / 100, THREE.SRGBColorSpace);
  return 'vec3(' + color.toArray().map(component => component.toFixed(4)).join(', ') + ')';
});
const palette = stops.slice(1).map(([at], i) =>
  'if (phase < ' + at.toFixed(3) + ') return mix(' + colors[i] + ', ' + colors[i + 1] +
  ', smoothstep(' + stops[i][0].toFixed(3) + ', ' + at.toFixed(3) + ', phase));'
).join('\n');

const vertex = [
  'attribute float aFloor;',
  'varying vec3 vSurface;',
  'varying float vFloor;',
  'void main(){',
  '  vSurface=position; vFloor=aFloor;',
  '  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);',
  '}',
].join('\n');

const fragment = [
  'uniform float uInside, uNight, uOpacity;',
  'varying vec3 vSurface;',
  'varying float vFloor;',
  'vec3 wallPalette(float phase) {',
  palette,
  'return ' + colors[0] + '; }',
  'void main(){',
  '  float station=max(0.0, -vSurface.z);',
  // The stripes are anchored on the tunnel surface. At the wall they pass
  // the camera and the stripes at the far opening stay in perspective.
  '  float phase=fract(station * .295);',
  '  float colour=smoothstep(0.0, 12.0, station)*smoothstep(-3.0, 13.5, uInside);',
  '  float openingLight=smoothstep(11.0, 26.0, uInside);',
  '  float rim=exp(-(32.0-station)*.38)*openingLight;',
  '  float depthLit=mix(.47, .83, smoothstep(2.0, 30.0, station));',
  '  vec3 neutral=mix(vec3(.72),vec3(.012),uNight)*mix(1.0,.82,vFloor);',
  '  float nearShade=mix(.38,1.0,smoothstep(1.3,12.5,station-uInside));',
  '  vec3 pigment=wallPalette(phase)*depthLit*nearShade*mix(1.0,.42,vFloor);',
  '  vec3 surface=mix(neutral,pigment,colour);',
  '  surface=mix(surface,vec3(1.0, .93, .82),rim*.82);',
  '  float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;',
  '  float mouthFeather=smoothstep(0.0, 5.5, station);',
  '  float alpha=uOpacity*mix(mouthFeather, 1.0, smoothstep(2.0, 10.0, uInside));',
  '  gl_FragColor=vec4(max(vec3(0.0),surface+grain*.015*colour),alpha);',
  '  #include <colorspace_fragment>',
  '}',
].join('\n');

export function createTunnelExit(halfWidth: number, halfHeight: number) {
  const positions: number[] = [];
  const floorBlend: number[] = [];
  const triangles: number[] = [];
  const radius = Math.min(halfWidth, halfHeight * 1.18);
  const last = RING_VERTICES - 1;
  for (let ring = 0; ring <= RINGS; ring++) {
    const t = ring / RINGS;
    const rounding = THREE.MathUtils.smoothstep(t, .02, .84);
    const exponent = THREE.MathUtils.lerp(9, 2, rounding);
    const width = THREE.MathUtils.lerp(halfWidth, radius, rounding);
    const ground = THREE.MathUtils.lerp(-halfHeight, -radius * .52, rounding);
    const rise = THREE.MathUtils.lerp(2 * halfHeight, radius, rounding);
    // The first and last roof points share the floor's straight edge.
    for (let i = 0; i < RING_VERTICES; i++) {
      const theta = i * Math.PI / last;
      const x = Math.cos(theta);
      const y = i === 0 || i === last ? 0 : Math.sin(theta);
      positions.push(width * Math.sign(x) * Math.pow(Math.abs(x), 2 / exponent),
        ground + rise * Math.pow(y, 2 / exponent), -TUNNEL_LENGTH * t);
      floorBlend.push(1 - THREE.MathUtils.smoothstep(y, 0, .47));
      if (ring === RINGS) continue;
      const a = ring * RING_VERTICES + i;
      const b = ring * RING_VERTICES + ((i + 1) % RING_VERTICES);
      triangles.push(a, b, a + RING_VERTICES, b, b + RING_VERTICES, a + RING_VERTICES);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('aFloor',new THREE.Float32BufferAttribute(floorBlend,1));
  geometry.setIndex(triangles);
  const material = new THREE.ShaderMaterial({
    vertexShader:vertex, fragmentShader:fragment, side:THREE.DoubleSide,
    uniforms:{uInside:{value:0},uNight:{value:1},uOpacity:{value:0}},
    transparent:true, depthWrite:false, toneMapped:false,
  });
  const mesh = new THREE.Mesh(geometry,material);
  mesh.visible = false;
  mesh.renderOrder = -5;
  mesh.raycast = () => {};
  return {
    mesh,
    position(join: number, distanceInside: number, night: number, opacity: number, visible: boolean) {
      mesh.position.z=-join;
      mesh.visible=visible && opacity > 0.001;
      material.uniforms.uInside.value=distanceInside;
      material.uniforms.uNight.value=night;
      material.uniforms.uOpacity.value=opacity;
      material.depthWrite=opacity>=0.999;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
