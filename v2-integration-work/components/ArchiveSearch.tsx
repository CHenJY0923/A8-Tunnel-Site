'use client';

/* eslint-disable react-hooks/immutability -- R3F animation intentionally mutates Three.js objects and refs inside effects/useFrame. */

import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import {ArrowLeft,SlidersHorizontal,X,Moon,Sun} from 'lucide-react';
import {cachedFifthPreview,loadTunnelPreview} from './compression-space/fifth-preview-cache';
import './search-controls.css';
import { CaseLinks, buildRelations, type CaseRelations } from './CaseLinks';
import SceneReady, { SceneAssetReady } from './SceneReady';

type Entry = {
  id: string;
  index: number;
  category: string;
  categoryLabel: string;
  title: string;
  source: string;
  year: string;
  tags: string[];
  description: string;
  image: string;
  catalogueNumber?: string;
  medium?: string;
  collection?: string;
  domain?: string;
  tunnelFunctions?: string[];
  tunnelTypes?: string[];
  tunnelType?: string;
  reference?: string;
};

type Archive = { entries: Entry[] };
type FilterState = { types: string[]; functions: string[]; tunnelTypes: string[]; tags: string[] };
type InteractionState =
  | 'initial'
  | 'introImage'
  | 'expanding'
  | 'sphereBrowsing'
  | 'reforming'
  | 'focusing'
  | 'revealing'
  | 'detail'
  | 'closing'
  | 'settled';
type LayoutMode = 'field' | 'sphere' | 'flat';
type LayoutTarget = {
  entry: Entry;
  position: [number, number, number];
  order: number;
  size: number;

};
type SearchLayout = {
  items: LayoutTarget[];
  byId: Map<string, LayoutTarget>;
  mode: LayoutMode;
  period: number;
};
type PointerTracker = {
  down: boolean;
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
  distance: number;
};
type SphereControlState = {
  yaw: number;
  pitch: number;
  targetYaw: number;
  targetPitch: number;
  velocityYaw: number;
  velocityPitch: number;
  offset: THREE.Vector3;
  targetOffset: THREE.Vector3;
  radiusScale: number;
  targetRadiusScale: number;
  dragging: boolean;
};
type SelectedEntry = {
  entry: Entry;
  worldPosition: THREE.Vector3;
  worldQuaternion: THREE.Quaternion;
  worldWidth: number;
  worldHeight: number;
};
type CameraSnapshot = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  zoom: number;
};

const categories = [
  { id: 'E1', label: '入口' },
  { id: 'MM', label: '隧道-毫米' },
  { id: 'M', label: '隧道-米' },
  { id: 'KM', label: '隧道-千米' },
  { id: 'LY', label: '隧道-光年' },
  { id: 'E2', label: '出口' },
] as const;
const PLANE_GEOMETRY = new THREE.PlaneGeometry(1, 1);
const NO_RAYCAST: THREE.Mesh['raycast'] = () => undefined;
const REFLOW_MS = 720;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const CLASSIC_SPHERE_THRESHOLD = 10;
const CLASSIC_PITCH_LIMIT = .82;
const CLASSIC_FLAT_DISTANCE = 8.6;
const ZOOM_MIN_SCALE = .72;
const ZOOM_MAX_SCALE = 1.45;
const CLOSE_DURATION_SECONDS = 0.42;

const CAMERA_FOV = 52;
const PANEL_LONGEST = 2.2;
const BROWSING_IMAGE_SCALE = 1.2;
const DISPLAY_LONGEST = PANEL_LONGEST * BROWSING_IMAGE_SCALE;
const MOBILE_LAYOUT_BREAKPOINT = 900;
const UP = new THREE.Vector3(0, 1, 0);
const MESH_RAYCAST:THREE.Mesh['raycast']=function(ray,hits){
  if(this.visible&&this.userData.interactive)THREE.Mesh.prototype.raycast.call(this,ray,hits);
};

const imageVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const imageFragmentShader = `
  uniform sampler2D uMap;
  uniform vec2 uCover;
  uniform float uOpacity;
  uniform float uSaturation;
  uniform float uNight;
  uniform float uFade;
  varying vec2 vUv;
  void main() {
    vec4 pixel = texture2D(uMap, (vUv-.5)*uCover+.5);
    if (pixel.a < 0.01) discard;
    float luminance = dot(pixel.rgb, vec3(0.299, 0.587, 0.114));
    vec3 muted = mix(vec3(0.72,0.72,0.70),vec3(0.98,0.97,0.28),smoothstep(0.06,0.88,luminance));

    gl_FragColor = vec4(pixel.rgb, pixel.a * uOpacity * uFade);
    #include <colorspace_fragment>
    // The original yellow and grey are display-space swatches.
    gl_FragColor.rgb=mix(muted,gl_FragColor.rgb,max(uNight,uSaturation));
  }
`;

function hash(id: string) {
  let value = 2166136261;
  for (const char of id) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

function fraction(seed: number) {
  let value = (seed + 0x9e3779b9) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function easeOutCubic(value: number) {
  return 1 - Math.pow(1 - value, 3);
}

function easeInOutCubic(value: number) {
  return value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function stableSize(entry:Entry){
  return .62+fraction(hash(entry.id)^345)**1.55*.81;
}

// Repeat a tilted volume, so even a straight path visits new rows and columns.
// A single mesh per case is recycled only outside the visible volume.
const FIELD_TILT=new THREE.Quaternion().setFromEuler(new THREE.Euler(.37,.68,0,'XYZ'));
const FORWARD_CENTRE=16;
// The pre-video arrangement uses a shallow display for a few cases
// and a shell of evenly spaced 4:3 photographs for larger result sets.
function buildClassicLayout(entries: Entry[], aspect: number): SearchLayout {
  const ordered = [...entries].sort((a, b) => hash(a.id) - hash(b.id));
  const count = ordered.length;
  const mode = count < CLASSIC_SPHERE_THRESHOLD ? 'flat' : 'sphere';
  let items: LayoutTarget[];

  if (mode === 'flat') {
    const columns = count <= 1 ? 1 : count <= 4 ? 2 : 3;
    const rows = Math.ceil(count / columns);
    items = ordered.map((entry, order) => {
      const row = Math.floor(order / columns);
      const itemsInRow = Math.min(columns, count - row * columns);
      const x = (order % columns - (itemsInRow - 1) / 2) * DISPLAY_LONGEST * 1.42;
      const y = ((rows - 1) / 2 - row) * DISPLAY_LONGEST * 1.08;
      return { entry, order, position: [x, y, (order % 2) * -.2], size: 1 };
    });
  } else {
    const directions = ordered.map((_, index) => {
      const y = 1 - 2 * (index + .5) / count;
      const ringRadius = Math.sqrt(1 - y * y);
      const angle = index * GOLDEN_ANGLE;
      return new THREE.Vector3(Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius);
    });
    const diagonal = Math.SQRT2 * DISPLAY_LONGEST;
    const aspectFactor = aspect < .9 ? 1 + (.9 - aspect) * .28 : 1;
    let radius = Math.max(10.6, diagonal * 1.34 * Math.sqrt(count / (4 * Math.PI)) * 1.13 * aspectFactor * 58 / CAMERA_FOV);

    // Leave the same clearance between cards as in the original shell.
    let minimumChordSquared = Infinity;
    for (let left = 0; left < count - 1; left++) {
      for (let right = left + 1; right < count; right++) {
        minimumChordSquared = Math.min(minimumChordSquared, directions[left].distanceToSquared(directions[right]));
      }
    }
    const requiredScale = (diagonal + .56) / (Math.sqrt(minimumChordSquared) * radius);
    if (requiredScale > 1.001) radius *= requiredScale * 1.025;

    items = ordered.map((entry, order) => ({
      entry,
      order,
      position: directions[order].multiplyScalar(radius).toArray(),
      size: 1,
    }));
  }

  return { items, byId: new Map(items.map(item => [item.entry.id, item])), mode, period: 0 };
}

function buildFieldLayout(entries: Entry[], aspect: number, relations: CaseRelations): SearchLayout {
  const ordered = [...entries].sort((a,b) => hash(a.id) - hash(b.id));
  const count = ordered.length;
  const narrow = aspect < .85;
  const period = narrow ? 39 : 47;
  const items: LayoutTarget[] = ordered.map((entry, order) => {
    const seed = hash(entry.id);
    // Jitter a wrapped lattice. The strides spread the 226 archives evenly
    // over all three axes, keeping a minimum spacing even across a seam.
    const coord=(stride:number)=>period*(((order*stride+.5)%count)/count-.5+(fraction(seed^stride)-.5)*.063);
    return {entry,position:[coord(35),coord(55),coord(1)],order,size:stableSize(entry)*(narrow ? .51:.73)};
  });
  // Move catalogued partners to nearby slots in the fixed lattice. Swapping
  // entries preserves the field density and never adds a duplicate photo.
  const slotByCase = new Map(items.map(slot => [slot.entry.id, slot]));
  const assigned = new Set<LayoutTarget>();
  for (const source of items) {
    if (assigned.has(source)) continue;
    assigned.add(source);
    const partners = relations.get(source.entry.id) ?? [];
    for (const { entry } of partners.slice(0, 2)) {
      const original = slotByCase.get(entry.id);
      if (!original || assigned.has(original)) continue;
      let nearest = original;
      let distance = Infinity;
      for (const slot of items) {
        if (assigned.has(slot)) continue;
        const squared = source.position.reduce((sum, coordinate, axis) => {
          const delta = Math.abs(coordinate - slot.position[axis]);
          return sum + Math.min(delta, period - delta) ** 2;
        }, 0);
        if (squared < distance) {
          distance = squared;
          nearest = slot;
        }
      }
      [nearest.entry, original.entry] = [original.entry, nearest.entry];
      slotByCase.set(nearest.entry.id, nearest);
      slotByCase.set(original.entry.id, original);
      assigned.add(nearest);
    }
  }
  // Reserve the header and separate silhouettes in the resting view.
  // These offsets are baked into world coordinates, never screen-locked.
  const inverse=FIELD_TILT.clone().invert();
  const centre=new THREE.Vector3(0,0,-FORWARD_CENTRE).applyQuaternion(inverse);
  const boxes=items.flatMap(item=>{
    const world=new THREE.Vector3(...item.position);
    const view=world.clone();
    for(const axis of ['x','y','z'] as const)view[axis]+=period*Math.round((centre[axis]-view[axis])/period);
    view.applyQuaternion(FIELD_TILT);
    const d=-view.z;
    if(d<3||d>32)return [];
    const x=view.x/d,y=view.y/d;
    if(Math.abs(x)>aspect*.51||Math.abs(y)>.51)return [];
    const crop=THREE.MathUtils.clamp(cachedFifthPreview(item.entry)?.aspect??4/3,.72,1.95);
    const w=DISPLAY_LONGEST*item.size*Math.sqrt(crop/(4/3))*.5/d;
    return [{item,world,d,x,y,x0:x,y0:y,w,h:w/crop}];
  });
  for(let pass=0;pass<12;pass++){
    for(const a of boxes){
      a.y=THREE.MathUtils.clamp(a.y,a.h-.426,(narrow ? .34:.383)-a.h);
      a.x=THREE.MathUtils.clamp(a.x,a.w-.466*aspect,.466*aspect-a.w);
      for(const b of boxes){
        if(a===b)continue;
        const dx=a.x-b.x,dy=a.y-b.y;
        const ox=a.w+b.w+.025-Math.abs(dx),oy=a.h+b.h+.025-Math.abs(dy);
        if(ox<=0||oy<=0)continue;
        const axis=ox<oy?'x':'y';
        const shift=Math.min(ox,oy)*Math.sign((a[axis]-b[axis])||1)*.47;
        a[axis]+=shift;
        b[axis]-=shift;
      }
    }
  }
  for(const {item,world,d,x,y,x0,y0} of boxes){
    const shift=new THREE.Vector3((x-x0)*d,(y-y0)*d,0).applyQuaternion(inverse);
    item.position=world.add(shift).toArray();
  }
  return {items,byId:new Map(items.map(item=>[item.entry.id,item])),mode:'field',period};
}
function createMissingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const context = canvas.getContext('2d');
  if (!context) return new THREE.CanvasTexture(canvas);
  context.fillStyle = '#d9d7d0';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function usePlaneMotion({
  meshRef,
  entry,
  target,
  dimensions,
  state,
  introId,
  stateStartedAt,
  selected,
  hovered,
}: {
  meshRef: MutableRefObject<THREE.Mesh | null>;
  entry: Entry;
  target: LayoutTarget | null;
  dimensions: [number, number];
  state: InteractionState;
  introId: string | null;
  stateStartedAt: MutableRefObject<number>;
  selected: boolean;
  hovered: boolean;
}) {
  const { camera } = useThree();
  const seed = hash(entry.id);
  const origin = useMemo(() => new THREE.Vector3(
    (fraction(seed ^ 13) - 0.5) * 0.42,
    (fraction(seed ^ 29) - 0.5) * 0.42,
    (fraction(seed ^ 47) - 0.5) * 0.25,
  ), [seed]);
  const desiredPosition = useMemo(() => new THREE.Vector3(), []);
  const view = useMemo(()=>new THREE.Vector3(),[]);
  const inverseParent = useMemo(() => new THREE.Quaternion(), []);
  const motion = useMemo(() => ({
    layout: null as SearchLayout | null,
    pose: new THREE.Vector2(),
    from: new THREE.Vector2(),
    fromDepth: 1,
    fromWidth: 0,
    fromHeight: 0,
    fromFade: 0,
    startedAt: -Infinity,
  }), []);
  const parentQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const cameraQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const localQuaternion = useMemo(() => new THREE.Quaternion(), []);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const elapsed = Math.max(0, (performance.now() - stateStartedAt.current) / 1000);
    let visibleScale = target ? 1 : 0;

    if (state === 'initial') {
      visibleScale = 0;
      desiredPosition.copy(origin);
    } else if (state === 'introImage') {
      visibleScale = entry.id === introId ? 1 : 0;
      desiredPosition.set(0, 0, 0);
    } else if (state === 'expanding' && target) {
      const delay = target.order * 0.00072;
      const progress = easeOutCubic(THREE.MathUtils.clamp((elapsed - delay) / .40, 0, 1));
      desiredPosition.set(...target.position).lerp(origin, 1 - progress);
      visibleScale = entry.id === introId ? 1 : progress;
    } else if (target) {
      desiredPosition.set(...target.position);
    }

    const field=mesh.parent?.userData;
    const period=field?.period;
    if (field?.layout?.mode === 'sphere') desiredPosition.multiplyScalar(field.radiusScale);
    let fade=1;
    if(target && period){
      const centre=field.centre as THREE.Vector3;
      const p=desiredPosition;
      // Move to the periodic copy nearest a point ahead of the camera.
      p.set(...target.position);
      p.x+=period*Math.round((centre.x-p.x)/period);
      p.y+=period*Math.round((centre.y-p.y)/period);
      p.z+=period*Math.round((centre.z-p.z)/period);
      const edge=Math.max(Math.abs(p.x-centre.x),Math.abs(p.y-centre.y),Math.abs(p.z-centre.z));
      fade=1-THREE.MathUtils.smoothstep(edge,period*.42,period*.5);
    }
    const parent = mesh.parent;
    if (!parent) return;
    parentQuaternion.copy(parent.quaternion);
    inverseParent.copy(parentQuaternion).invert();

    const layout = parent.userData.layout as SearchLayout;
    const now = performance.now();
    const depth = Math.max(.05, -view.z);
    const edgeY = Math.tan(CAMERA_FOV * Math.PI / 360);
    const edgeX = edgeY * (camera as THREE.PerspectiveCamera).aspect;
    const last = motion.pose;
    if (motion.layout !== layout) {
      if (motion.layout && state !== 'initial' && state !== 'introImage' && state !== 'expanding') {
        motion.from.copy(last);
        motion.fromDepth = depth;
        motion.fromWidth = mesh.scale.x / depth;
        motion.fromHeight = mesh.scale.y / depth;
        const wasOnScreen = Math.abs(last.x) < edgeX + motion.fromWidth / 2
          && Math.abs(last.y) < edgeY + motion.fromHeight / 2;
        motion.fromFade = mesh.visible && wasOnScreen ? mesh.userData.fade : 0;
        motion.startedAt = now;
      }
      motion.layout = layout;
    }

    view.copy(desiredPosition).applyQuaternion(parentQuaternion).add(parent.position);
    view.applyMatrix4(camera.matrixWorldInverse);
    if (period) {
      fade *= THREE.MathUtils.smoothstep(-view.z, 2.6, 5.6) * (1 - THREE.MathUtils.smoothstep(-view.z, 25, 32));
    }
    if (!target) fade = 0;

    const duration = parent.userData.reducedMotion ? 0 : REFLOW_MS;
    const progress = duration ? Math.min((now - motion.startedAt) / duration, 1) : 1;
    const endDepth = Math.max(.05, -view.z);
    const endWidth = dimensions[0] / endDepth;
    const endHeight = dimensions[1] / endDepth;
    const x = view.x / endDepth;
    const y = view.y / endDepth;
    const endsOnScreen = -view.z > .05 && fade > .01
      && Math.abs(x) < edgeX + endWidth / 2 && Math.abs(y) < edgeY + endHeight / 2;
    const isMoving = progress < 1 && (motion.fromFade > .01 || endsOnScreen);
    if (isMoving) {
      // Interpolate the visible centre and size in screen space so resetting
      // the navigation transform never teleports a card through the camera.
      const side = Math.sign(motion.from.x || x || (seed % 2 ? 1 : -1));
      const t = easeInOutCubic(progress);
      const fromOnScreen = motion.fromFade > .01;
      const fromWidth = fromOnScreen ? motion.fromWidth : endWidth * .7;
      const fromHeight = fromOnScreen ? motion.fromHeight : endHeight * .7;
      const toWidth = endsOnScreen ? endWidth : fromWidth * .8;
      const toHeight = endsOnScreen ? endHeight : fromHeight * .8;
      const moveDepth = THREE.MathUtils.lerp(fromOnScreen ? motion.fromDepth : endDepth, endsOnScreen ? endDepth : motion.fromDepth, t);
      const fromX = fromOnScreen ? motion.from.x : Math.sign(x || side) * (edgeX + fromWidth / 2 + .03);
      const fromY = fromOnScreen ? motion.from.y : y;
      const endX = endsOnScreen ? x : side * (edgeX + toWidth / 2 + .04);
      const endY = endsOnScreen ? y : motion.from.y + .06;
      view.set(
        THREE.MathUtils.lerp(fromX, endX, t) * moveDepth,
        THREE.MathUtils.lerp(fromY, endY, t) * moveDepth,
        -moveDepth,
      );
      fade = THREE.MathUtils.lerp(motion.fromFade, endsOnScreen ? fade : 0, t);
      mesh.position.copy(view).applyMatrix4(camera.matrixWorld).sub(parent.position).applyQuaternion(inverseParent);
      mesh.scale.set(
        THREE.MathUtils.lerp(fromWidth, toWidth, t) * moveDepth,
        THREE.MathUtils.lerp(fromHeight, toHeight, t) * moveDepth,
        1,
      );
    } else {
      if (target || state === 'initial' || state === 'introImage') mesh.position.copy(desiredPosition);
      mesh.scale.x = THREE.MathUtils.damp(mesh.scale.x, dimensions[0] * visibleScale, 10, delta);
      mesh.scale.y = THREE.MathUtils.damp(mesh.scale.y, dimensions[1] * visibleScale, 10, delta);
      // Capture the position actually drawn, including the intro pose.
      view.copy(mesh.position).applyQuaternion(parentQuaternion).add(parent.position).applyMatrix4(camera.matrixWorldInverse);
    }

    last.set(view.x / Math.max(.05, -view.z), view.y / Math.max(.05, -view.z));
    mesh.userData.entryId = entry.id;
    mesh.userData.view = view;
    mesh.userData.fade = selected ? 1 : fade;
    mesh.visible = selected || (-view.z > .05 && fade > .01 && mesh.scale.x > .005);
    mesh.userData.interactive = mesh.visible && !!target && progress >= 1;
    mesh.userData.hovered = hovered && mesh.userData.interactive;
    if(!mesh.visible)return;
    camera.getWorldQuaternion(cameraQuaternion);
    localQuaternion.copy(parentQuaternion).invert().multiply(cameraQuaternion);
    mesh.quaternion.copy(localQuaternion);
    const closingProgress = state === 'closing'
      ? THREE.MathUtils.clamp((performance.now() - stateStartedAt.current) / 1000 / CLOSE_DURATION_SECONDS, 0, 1)
      : 0;
    const keepSelectedOnTop = selected
      && state !== 'sphereBrowsing'
      && state !== 'reforming'
      && !(state === 'closing' && closingProgress >= 1);
    mesh.renderOrder = keepSelectedOnTop ? 1000 : 0;
  });
}

function ImageArchivePlane({
  entry,
  target,
  classic,
  state,
  introId,
  stateStartedAt,
  selected,
  browseReady,
  canActivate,
  onOpen,
}: {
  entry: Entry;
  target: LayoutTarget | null;
  classic: boolean;
  state: InteractionState;
  introId: string | null;
  stateStartedAt: MutableRefObject<number>;
  selected: boolean;
  browseReady: boolean;
  canActivate: () => boolean;
  onOpen: (entry: Entry, mesh: THREE.Mesh) => void;
}) {
  const preview = cachedFifthPreview(entry);
  const aspect = preview?.aspect ?? 4/3;
  const gl=useThree(root=>root.gl);
  const invalidate=useThree(root=>root.invalidate);
  const meshRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const size = target?.size ?? stableSize(entry);
  const texture = useMemo(() => {
    if (!preview) return createMissingTexture();
    const map = new THREE.Texture(preview.image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.minFilter = THREE.LinearFilter;
    map.generateMipmaps = false;
    map.needsUpdate = true;
    return map;
  }, [preview]);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    loadTunnelPreview(entry).then(({image}) => {
      if (live) { texture.image = image; texture.needsUpdate = true; invalidate(); }
    }).catch(() => {});
    return () => { live = false; };
  }, [selected,entry,texture,invalidate]);
  const crop = classic ? 4 / 3 : THREE.MathUtils.clamp(aspect, .72, 1.95);
  const dimensions = useMemo<[number,number]>(() => {
    const width=DISPLAY_LONGEST*size*Math.sqrt(crop/(4/3));
    return [width,width/crop];
  }, [crop,size]);
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uMap: { value: texture }, uNight:{value:0}, uFade:{value:1}, uCover: {value:new THREE.Vector2(1, 1)}, uOpacity: { value: 1 }, uSaturation: { value: 0 } },
    vertexShader: imageVertexShader,
    fragmentShader: imageFragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  }), [texture]);
  const interactive = !!target && browseReady;
  const closeStart = useRef<{ opacity: number; saturation: number } | null>(null);

  // Upload offscreen textures now, not on their first visible frame.
  useEffect(() => { gl.initTexture(texture); }, [gl, texture]);
  useEffect(()=>{invalidate();},[hovered,invalidate]);
  useEffect(()=>{if(!interactive)setHovered(false);},[interactive]);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => { document.body.style.cursor = ''; }, []);

  usePlaneMotion({ meshRef, entry, target, dimensions, state, introId, stateStartedAt, selected, hovered });
  useFrame(({invalidate}, delta) => {
    delta=Math.min(delta,.05);
    const mesh=meshRef.current;
    if (mesh && mesh.scale.x > 0 && mesh.scale.y > 0) {
      const displayedAspect = mesh.scale.x / mesh.scale.y;
      material.uniforms.uCover.value.set(Math.min(1, displayedAspect / aspect), Math.min(1, aspect / displayedAspect));
    }
    material.uniforms.uNight.value=mesh?.parent?.userData.night?1:0;
    material.uniforms.uFade.value=mesh?.userData.fade??1;
    const detailActive = state === 'focusing' || state === 'revealing' || state === 'detail';
    if (state === 'closing') {
      closeStart.current ??= {
        opacity: material.uniforms.uOpacity.value,
        saturation: material.uniforms.uSaturation.value,
      };
      const progress = easeOutCubic(THREE.MathUtils.clamp(
        (performance.now() - stateStartedAt.current) / 1000 / CLOSE_DURATION_SECONDS,
        0,
        1,
      ));
      material.uniforms.uOpacity.value = THREE.MathUtils.lerp(closeStart.current.opacity, 1, progress);
      material.uniforms.uSaturation.value = THREE.MathUtils.lerp(closeStart.current.saturation, 0, progress);
    } else {
      closeStart.current = null;
      material.uniforms.uOpacity.value = THREE.MathUtils.damp(material.uniforms.uOpacity.value, detailActive && !selected ? 0.16 : 1, 8, delta);
      material.uniforms.uSaturation.value = THREE.MathUtils.damp(material.uniforms.uSaturation.value, selected || hovered ? 1 : 0, 9, delta);
    }
    if(state!=='closing' && Math.abs(material.uniforms.uSaturation.value-(selected||hovered?1:0))>.003)invalidate();
    const closingProgress = state === 'closing'
      ? THREE.MathUtils.clamp((performance.now() - stateStartedAt.current) / 1000 / CLOSE_DURATION_SECONDS, 0, 1)
      : 0;
    const keepSelectedOnTop = selected
      && (detailActive || (state === 'closing' && closingProgress < 1));
    if (mesh?.userData.interactive) {
      material.uniforms.uFade.value = THREE.MathUtils.lerp(material.uniforms.uFade.value, 1, material.uniforms.uSaturation.value);
    }
    material.depthTest = !keepSelectedOnTop;
  });

  return (
    <mesh
      ref={meshRef}
      geometry={PLANE_GEOMETRY}
      material={material}
      position={[0, 0, 0]}
      scale={[0, 0, 1]}
      frustumCulled
      raycast={interactive ? MESH_RAYCAST : NO_RAYCAST}
      onPointerOver={(event) => {
        event.stopPropagation();
        if (!interactive) return;
        setHovered(true);
        if(event.nativeEvent?.target instanceof HTMLElement)event.nativeEvent.target.style.cursor='pointer';
      }}
      onPointerOut={(event) => {
        if(event.nativeEvent?.target instanceof HTMLElement)event.nativeEvent.target.style.cursor='';
        setHovered(false);
        document.body.style.cursor = '';
      }}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        if (interactive && meshRef.current && canActivate()) {
          setHovered(false);
          document.body.style.cursor = '';
          onOpen(entry, meshRef.current);
        }
      }}
    />
  );
}

function TextArchivePlane({
  entry,
  target,
  state,
  introId,
  stateStartedAt,
  selected,
  browseReady,
  canActivate,
  onOpen,
}: {
  entry: Entry;
  target: LayoutTarget | null;
  state: InteractionState;
  introId: string | null;
  stateStartedAt: MutableRefObject<number>;
  selected: boolean;
  browseReady: boolean;
  canActivate: () => boolean;
  onOpen: (entry: Entry, mesh: THREE.Mesh) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.MeshBasicMaterial>(null);
  const [hovered, setHovered] = useState(false);
  const texture = useMemo(
    () => createMissingTexture(),
    [],
  );
  const targetColor = useMemo(() => new THREE.Color(), []);
  const size = target?.size ?? stableSize(entry);
  const dimensions = useMemo<[number, number]>(() => [DISPLAY_LONGEST * size, DISPLAY_LONGEST * size * 0.625], [size]);
  const interactive = !!target && browseReady;
  const closeStartOpacity = useRef<number | null>(null);

  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => { document.body.style.cursor = ''; }, []);
  usePlaneMotion({ meshRef, entry, target, dimensions, state, introId, stateStartedAt, selected, hovered });
  useFrame((_, delta) => {
    const material = materialRef.current;
    if (!material) return;
    const detailActive = state === 'focusing' || state === 'revealing' || state === 'detail';
    if (state === 'closing') {
      closeStartOpacity.current ??= material.opacity;
      const progress = easeOutCubic(THREE.MathUtils.clamp(
        (performance.now() - stateStartedAt.current) / 1000 / CLOSE_DURATION_SECONDS,
        0,
        1,
      ));
      material.opacity = THREE.MathUtils.lerp(closeStartOpacity.current, 1, progress);
    } else {
      closeStartOpacity.current = null;
      material.opacity = THREE.MathUtils.damp(material.opacity, detailActive && !selected ? 0.16 : 1, 8, delta);
    }
    targetColor.set(hovered && interactive ? '#9b372f' : '#242421');
    material.color.lerp(targetColor, 1 - Math.exp(-8 * delta));
    const closingProgress = state === 'closing'
      ? THREE.MathUtils.clamp((performance.now() - stateStartedAt.current) / 1000 / CLOSE_DURATION_SECONDS, 0, 1)
      : 0;
    const keepSelectedOnTop = selected
      && (detailActive || (state === 'closing' && closingProgress < 1));
    material.depthTest = !keepSelectedOnTop;
  });

  return (
    <mesh
      ref={meshRef}
      geometry={PLANE_GEOMETRY}
      position={[0, 0, 0]}
      scale={[0, 0, 1]}
      frustumCulled
      raycast={interactive ? MESH_RAYCAST : NO_RAYCAST}
      onPointerOver={(event) => {
        event.stopPropagation();
        if (!interactive) return;
        setHovered(true);
        if(event.nativeEvent?.target instanceof HTMLElement)event.nativeEvent.target.style.cursor='pointer';
      }}
      onPointerOut={(event) => {
        if(event.nativeEvent?.target instanceof HTMLElement)event.nativeEvent.target.style.cursor='';
        setHovered(false);
        document.body.style.cursor = '';
      }}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        if (interactive && meshRef.current && canActivate()) {
          setHovered(false);
          document.body.style.cursor = '';
          onOpen(entry, meshRef.current);
        }
      }}
    >
      <meshBasicMaterial
        ref={materialRef}
        map={texture}
        transparent
        opacity={1}
        depthWrite={false}
        depthTest
        side={THREE.DoubleSide}
        toneMapped={false}
      />
    </mesh>
  );
}

const ArchivePlane = memo(function ArchivePlane(props: {
  classic: boolean;
  entry: Entry;
  target: LayoutTarget | null;
  state: InteractionState;
  introId: string | null;
  stateStartedAt: MutableRefObject<number>;
  selected: boolean;
  browseReady: boolean;
  canActivate: () => boolean;
  onOpen: (entry: Entry, mesh: THREE.Mesh) => void;
}) {
  return props.entry.image ? <ImageArchivePlane {...props} /> : <TextArchivePlane {...props} />;
});

function SphereGroup({
  note,night,archive,relations,reducedMotion,
  layout,
  state,
  introId,
  stateStartedAt,
  controlRef,
  selectedId,
  browseReady,
  canActivate,
  onOpen,
}: {
  note:MutableRefObject<HTMLSpanElement|null>;
  night:boolean;
  reducedMotion:boolean;
  archive: Archive;
  relations: CaseRelations;
  layout: SearchLayout;
  state: InteractionState;
  introId: string | null;
  stateStartedAt: MutableRefObject<number>;
  controlRef: MutableRefObject<SphereControlState>;
  selectedId: string | null;
  browseReady: boolean;
  canActivate: () => boolean;
  onOpen: (entry: Entry, mesh: THREE.Mesh) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const inField = layout.mode === 'field';
  const wasInField = useRef(inField);
  const fieldView = useMemo(() => ({ yaw: 0, pitch: 0, offset: new THREE.Vector3() }), []);
  useEffect(() => {
    const control = controlRef.current;
    if (inField === wasInField.current) return;
    if (!inField) {
      fieldView.yaw = control.yaw;
      fieldView.pitch = control.pitch;
      fieldView.offset.copy(control.offset);
      control.offset.set(0, 0, 0);
      control.yaw = control.pitch = 0;
      control.radiusScale = control.targetRadiusScale = 1;
    } else {
      control.offset.copy(fieldView.offset);
      control.yaw = fieldView.yaw;
      control.pitch = fieldView.pitch;
    }
    control.targetOffset.copy(control.offset);
    control.targetYaw = control.yaw;
    control.targetPitch = control.pitch;
    control.velocityYaw = control.velocityPitch = 0;
    wasInField.current = inField;
  }, [inField, controlRef, fieldView]);
  const centre=useMemo(()=>new THREE.Vector3(),[]);
  const inverse=useMemo(()=>new THREE.Quaternion(),[]);
  const [loadedCount, setLoadedCount] = useState(30);
  const resolvedIds = useRef(new Set<string>());
  const [uploaded, setUploaded] = useState(false);
  // During staging the square loader covers the canvas. Keep transforms
  // updating, but skip GPU draws of incomplete batches.
  const invalidate=useThree(root=>root.invalidate);
  const settlingUntil=useRef(0);
  const refreshHover=useRef(false);
  useEffect(()=>{
    settlingUntil.current=performance.now()+1100;
    refreshHover.current=true;
    invalidate();
  },[state,uploaded,layout,night,invalidate]);
  useFrame(({ gl, scene, camera, events }) => {
    const control=controlRef.current;
    const moving=Math.abs(control.yaw-control.targetYaw)+Math.abs(control.pitch-control.targetPitch)
      +control.offset.distanceTo(control.targetOffset)
      +Math.abs(control.radiusScale-control.targetRadiusScale)+Math.abs(control.velocityYaw)+Math.abs(control.velocityPitch);
    if(moving>.0001 || performance.now()<settlingUntil.current ||
      document.documentElement.dataset.pageTransition==='active' ||
      (state==='closing'&&selectedId!==null)||['focusing','revealing','expanding','reforming'].includes(state))invalidate();
    if (uploaded) gl.render(scene, camera);
    if(uploaded && browseReady && (moving>.0001 || refreshHover.current) && gl.domElement.matches(":hover")){
      events.update?.();
      refreshHover.current=false;
    }
  }, 1);
  const assetReady = useCallback((id: string) => {
    resolvedIds.current.add(id);
    document.documentElement.dataset.loadedAssets = String(resolvedIds.current.size);
    if (resolvedIds.current.size === archive.entries.length) setUploaded(true);
  }, [archive.entries.length]);
  useEffect(() => {
    document.documentElement.dataset.totalAssets = String(archive.entries.length);
  }, [archive.entries.length]);
  const loadOrder = useMemo(() => {
    const first = archive.entries.find((entry) => entry.id === introId);
    return first ? [first, ...archive.entries.filter((entry) => entry !== first)] : archive.entries;
  }, [archive.entries, introId]);
  useEffect(() => {
    if (loadedCount >= loadOrder.length) return;
    const frame = requestAnimationFrame(() => setLoadedCount(count => Math.min(loadOrder.length,count+36)));
    return () => cancelAnimationFrame(frame);
  }, [loadedCount,loadOrder.length]);
  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const control = controlRef.current;
    delta=Math.min(delta,.05);
    const pitchLimit = inField ? Math.PI / 2 : CLASSIC_PITCH_LIMIT;
    if (browseReady && !control.dragging) {
      control.targetYaw += control.velocityYaw * delta;
      control.targetPitch = THREE.MathUtils.clamp(control.targetPitch + control.velocityPitch * delta, -pitchLimit, pitchLimit);
      const decay = Math.exp(-5.2 * delta);
      control.velocityYaw *= decay;
      control.velocityPitch *= decay;
    }
    control.yaw = THREE.MathUtils.damp(control.yaw, control.targetYaw, 9, delta);
    control.pitch = THREE.MathUtils.damp(control.pitch, control.targetPitch, 9, delta);
    control.offset.lerp(control.targetOffset,1-Math.exp(-7*delta));
    control.radiusScale = THREE.MathUtils.damp(control.radiusScale, control.targetRadiusScale, 6.5, delta);
    group.rotation.set(control.pitch, control.yaw, 0, inField ? 'XYZ' : 'YXZ');
    if(layout.period){
      group.quaternion.multiply(FIELD_TILT);
      for(const axis of ['x','y','z'] as const){
        const shift=layout.period*Math.round(control.offset[axis]/layout.period);
        control.offset[axis]-=shift;
        control.targetOffset[axis]-=shift;
      }
      centre.set(0,0,-FORWARD_CENTRE).applyQuaternion(inverse.copy(group.quaternion).invert()).sub(control.offset);
    }
    group.userData.centre=centre;
    group.userData.layout = layout;
    group.userData.reducedMotion = reducedMotion;
    group.userData.period=layout.period;
    group.userData.radiusScale = control.radiusScale;
    group.userData.night=night;
    if (inField) {
      group.position.copy(control.offset).applyQuaternion(group.quaternion);
    } else {
      const intro = state === 'initial' || state === 'introImage';
      const z = intro || layout.mode === 'flat' ? -CLASSIC_FLAT_DISTANCE * control.radiusScale : 0;
      group.position.set(0, 0, z);
    }
  },-1);

  return <>
    <CaseLinks note={note} relations={relations} entries={archive.entries} group={groupRef} night={night} enabled={browseReady && layout.mode === 'field'}/>
    <group ref={groupRef}>
      {loadOrder.slice(0, loadedCount).map((entry) => (
        <Suspense key={entry.id} fallback={null}>
          <SceneAssetReady id={entry.id} onReady={assetReady} />
          <ArchivePlane
            entry={entry}
            target={layout.byId.get(entry.id) ?? null}
            classic={layout.mode !== 'field'}
            state={state}
            introId={introId}
            stateStartedAt={stateStartedAt}
            selected={entry.id === selectedId}
            browseReady={browseReady}
            canActivate={canActivate}
            onOpen={onOpen}
          />
        </Suspense>
      ))}
      <SceneReady movingScene ready={browseReady && uploaded} />
    </group>
  </>;
}

function cameraQuaternion(position: THREE.Vector3, target: THREE.Vector3) {
  const matrix = new THREE.Matrix4().lookAt(position, target, UP);
  return new THREE.Quaternion().setFromRotationMatrix(matrix);
}

type FocusCameraPose = {
  cameraPosition: THREE.Vector3;
  cameraQuaternion: THREE.Quaternion;
  controlsTarget: THREE.Vector3;
  focusDistance: number;
};

// Computes the focus pose from the image's real world size, the camera FOV and
// the viewport, so the image lands near viewport (30%, 50%) on desktop or in
// the upper area on mobile, fully visible and clear of the detail panel.
function calculateFocusCameraPose({
  imageWorldPosition,
  imageWidth,
  imageHeight,
  camera,
  viewport,
  targetScreenX = 0.3,
  targetScreenY = 0.5,
}: {
  imageWorldPosition: THREE.Vector3;
  imageWidth: number;
  imageHeight: number;
  camera: THREE.PerspectiveCamera;
  viewport: { width: number; height: number };
  targetScreenX?: number;
  targetScreenY?: number;
}): FocusCameraPose {
  const aspect = viewport.width / Math.max(1, viewport.height);
  const mobile = viewport.width < MOBILE_LAYOUT_BREAKPOINT;
  const targetNdcX = mobile ? 0 : targetScreenX * 2 - 1;
  const targetNdcY = mobile ? 0.4 : 1 - targetScreenY * 2;
  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

  // Allowed image half-extents in NDC. Desktop keeps the right edge clear of
  // the detail panel (which starts near viewport 52%) with a 4-6vw gap;
  // vertical limits keep the image below the header and above the page edge.
  const allowedHalfW = mobile ? 0.82 : 0.34;
  const allowedHalfH = mobile ? 0.44 : 0.72;
  const FILL = 0.76; // long edge occupies ~65-82% of the available region

  const distanceForWidth = imageWidth / 2 / (tanHalfFov * aspect * allowedHalfW * FILL);
  const distanceForHeight = imageHeight / 2 / (tanHalfFov * allowedHalfH * FILL);
  const focusDistance = THREE.MathUtils.clamp(Math.max(distanceForWidth, distanceForHeight), 2.6, 36);

  // Images billboard toward the camera, so the image-to-camera direction
  // doubles as the plane normal at click time.
  const viewDirection = camera.position.clone().sub(imageWorldPosition);
  if (viewDirection.lengthSq() < 1e-6) viewDirection.set(0, 0, 1);
  viewDirection.normalize();

  const basePosition = imageWorldPosition.clone().addScaledVector(viewDirection, focusDistance);
  const baseQuaternion = cameraQuaternion(basePosition, imageWorldPosition);
  const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(baseQuaternion);
  const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(baseQuaternion);

  const halfW = tanHalfFov * focusDistance * aspect;
  const halfH = tanHalfFov * focusDistance;
  const cameraPosition = basePosition.clone()
    .addScaledVector(cameraRight, -targetNdcX * halfW)
    .addScaledVector(cameraUp, -targetNdcY * halfH);
  const controlsTarget = imageWorldPosition.clone()
    .addScaledVector(cameraRight, -targetNdcX * halfW)
    .addScaledVector(cameraUp, -targetNdcY * halfH);

  // Projection-based correction: nudge camera and target together until the
  // image center projects onto the requested NDC coordinate.
  const scratch = new THREE.PerspectiveCamera(camera.fov, aspect, camera.near, camera.far);
  for (let iteration = 0; iteration < 2; iteration += 1) {
    scratch.position.copy(cameraPosition);
    scratch.quaternion.copy(cameraQuaternion(cameraPosition, controlsTarget));
    scratch.updateMatrixWorld();
    scratch.updateProjectionMatrix();
    const projected = imageWorldPosition.clone().project(scratch);
    const errorX = projected.x - targetNdcX;
    const errorY = projected.y - targetNdcY;
    if (Math.abs(errorX) <= 0.02 && Math.abs(errorY) <= 0.02) break;
    cameraPosition.addScaledVector(cameraRight, errorX * halfW).addScaledVector(cameraUp, errorY * halfH);
    controlsTarget.addScaledVector(cameraRight, errorX * halfW).addScaledVector(cameraUp, errorY * halfH);
  }

  return {
    cameraPosition,
    cameraQuaternion: cameraQuaternion(cameraPosition, controlsTarget),
    controlsTarget,
    focusDistance,
  };
}

function SearchCameraController({
  selected,
  state,
  stateStartedAt,
  savedViewRef,
  reducedMotion,
  onReveal,
  onFocused,
  onClosed,
}: {
  selected: SelectedEntry | null;
  state: InteractionState;
  stateStartedAt: MutableRefObject<number>;
  savedViewRef: MutableRefObject<CameraSnapshot | null>;
  reducedMotion: boolean;
  onReveal: () => void;
  onFocused: () => void;
  onClosed: () => void;
}) {
  const { camera, size } = useThree();
  const focusRef = useRef<{
    elapsed: number;
    startPosition: THREE.Vector3;
    startQuaternion: THREE.Quaternion;
    targetPosition: THREE.Vector3;
    targetQuaternion: THREE.Quaternion;
    revealSent: boolean;
    completeSent: boolean;
  } | null>(null);
  const returnRef = useRef<{
    startPosition: THREE.Vector3;
    startQuaternion: THREE.Quaternion;
    settledFrames: number;
    completeSent: boolean;
  } | null>(null);

  const perspectiveCamera = camera as THREE.PerspectiveCamera;
  useEffect(() => {
    if (state !== 'focusing' || !selected) return;
    savedViewRef.current = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      zoom: camera.zoom,
    };
    const pose = calculateFocusCameraPose({
      imageWorldPosition: selected.worldPosition,
      imageWidth: selected.worldWidth,
      imageHeight: selected.worldHeight,
      camera: perspectiveCamera,
      viewport: { width: size.width, height: size.height },
    });
    focusRef.current = {
      elapsed: 0,
      startPosition: camera.position.clone(),
      startQuaternion: camera.quaternion.clone(),
      targetPosition: pose.cameraPosition,
      targetQuaternion: pose.cameraQuaternion,
      revealSent: false,
      completeSent: false,
    };
    // size is read inside the pose calculation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, savedViewRef, selected, state]);

  // Re-focus on viewport resize so the left-image / right-detail composition
  // survives window geometry changes without reopening the entry.
  useEffect(() => {
    if (!selected || !focusRef.current) return;
    if (state !== 'revealing' && state !== 'detail') return;
    const pose = calculateFocusCameraPose({
      imageWorldPosition: selected.worldPosition,
      imageWidth: selected.worldWidth,
      imageHeight: selected.worldHeight,
      camera: perspectiveCamera,
      viewport: { width: size.width, height: size.height },
    });
    focusRef.current.targetPosition = pose.cameraPosition;
    focusRef.current.targetQuaternion = pose.cameraQuaternion;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, selected, size.width, size.height, state]);

  useEffect(() => {
    if (state !== 'closing' || !savedViewRef.current) return;
    returnRef.current = {
      startPosition: camera.position.clone(),
      startQuaternion: camera.quaternion.clone(),
      settledFrames: 0,
      completeSent: false,
    };
  }, [camera, savedViewRef, state]);

  useFrame((_, delta) => {
    const frameDelta = Math.min(delta, 0.05);
    if ((state === 'focusing' || state === 'revealing') && focusRef.current) {
      const transition = focusRef.current;
      transition.elapsed += frameDelta;
      const progress = reducedMotion ? 1 : Math.min(1, transition.elapsed / 1.02);
      const eased = easeInOutCubic(progress);
      camera.position.lerpVectors(transition.startPosition, transition.targetPosition, eased);
      camera.quaternion.slerpQuaternions(transition.startQuaternion, transition.targetQuaternion, eased);
      if (progress >= 0.78 && !transition.revealSent) {
        transition.revealSent = true;
        onReveal();
      }
      if (progress >= 1 && !transition.completeSent) {
        transition.completeSent = true;
        onFocused();
      }
    } else if (state === 'detail' && focusRef.current) {
      const target = focusRef.current;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, target.targetPosition.x, 14, frameDelta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, target.targetPosition.y, 14, frameDelta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, target.targetPosition.z, 14, frameDelta);
      camera.quaternion.slerp(target.targetQuaternion, 1 - Math.exp(-14 * frameDelta));
    } else if (state === 'closing' && returnRef.current && savedViewRef.current) {
      const transition = returnRef.current;
      const progress = reducedMotion ? 1 : THREE.MathUtils.clamp(
        (performance.now() - stateStartedAt.current) / 1000 / CLOSE_DURATION_SECONDS,
        0,
        1,
      );
      const eased = easeOutCubic(progress);
      camera.position.lerpVectors(transition.startPosition, savedViewRef.current.position, eased);
      camera.quaternion.slerpQuaternions(transition.startQuaternion, savedViewRef.current.quaternion, eased);
      camera.zoom = THREE.MathUtils.lerp(camera.zoom, savedViewRef.current.zoom, eased);
      camera.updateProjectionMatrix();
      if (progress >= 1 && !transition.completeSent) {
        // Render two complete frames in the normal camera/depth state before
        // releasing the selected React state. This keeps the hand-off visually
        // identical instead of changing render order and UI DOM in one frame.
        transition.settledFrames += 1;
        if (transition.settledFrames >= 2) {
          transition.completeSent = true;
          onClosed();
        }
      }
    }
  });
  return null;
}

function FilterGroup({
  title,
  options,
  selected,
  onToggle,
  onClear,
}: {
  title: string;
  options: Array<{ id: string; label: string }>;
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
}) {
  if (!options.length) return null;
  return (
    <section className="search-filter-group">
      <header><span>{title}</span>{selected.length > 0 && <button type="button" onClick={onClear}>清空</button>}</header>
      {options.length > 0 ? (
        <div className="search-filter-chips">
          {options.map((option) => (
            <button
              type="button"
              key={option.id}
              className={selected.includes(option.id) ? 'is-active' : ''}
              aria-pressed={selected.includes(option.id)}
              onClick={() => onToggle(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : <span className="search-filter-empty">暂无字段</span>}
    </section>
  );
}

function SearchDetailPanel({ entry, state, onClose }: { entry: Entry; state: InteractionState; onClose: () => void }) {
  const reference = entry.reference && /^https?:\/\//i.test(entry.reference) ? entry.reference : null;
  const category = categories.find((item) => item.id === entry.category)?.label || entry.categoryLabel;
  const facts = [
    ['编号', entry.catalogueNumber || entry.id],
    ['年代', entry.year],
    ['类型', category],
    ['出处 / 作者', entry.source],
    ['媒介', entry.medium],
    ['馆藏', entry.collection],
    ['案例领域', entry.domain && entry.domain !== entry.medium ? entry.domain : ''],
    ['标签', entry.tags?.join(' · ')],
    ['隧道功能', entry.tunnelFunctions?.join(' · ')],
    ['隧道类型', (entry.tunnelTypes?.length ? entry.tunnelTypes : entry.tunnelType ? [entry.tunnelType] : []).join(' · ')],
  ].filter(([, value]) => value);
  return (
    <div className={`search-focus-layer is-${state}`}>
      <aside className="search-focus-detail" role="dialog" aria-modal="true" aria-label={entry.title}>
        <button className="search-detail-close" type="button" aria-label="关闭详情" onClick={onClose}>×</button>
        <div className="search-detail-copy">
          <span className="search-detail-eyebrow">TUNNEL ARCHIVE / ENTRY</span>
          <h2>{entry.title}</h2>
          <dl>
            {facts.map(([label, value], index) => (
              <div className="search-detail-reveal" style={{ '--step': index } as React.CSSProperties} key={label}>
                <dt>{label}</dt><dd>{value}</dd>
              </div>
            ))}
          </dl>
          {entry.description && (
            <section className="search-detail-reveal" style={{ '--step': facts.length } as React.CSSProperties}>
              <h3>介绍</h3><p>{entry.description}</p>
            </section>
          )}
          {reference && (
            <a className="search-detail-reveal search-reference" style={{ '--step': facts.length + 1 } as React.CSSProperties} href={reference} target="_blank" rel="noopener noreferrer">
              查看资料来源 ↗
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}

function toggle(values: string[], value: string) {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

function matchesAny(selected: string[], values: string[]) {
  return selected.length === 0 || selected.some((value) => values.includes(value));
}

export default function ArchiveSearch({
  archive,
  initialQuery,
  initialFilters,
}: {
  archive: Archive;
  initialQuery: string;
  initialFilters: FilterState;
}) {
  const optionSets = useMemo(() => ({
    types: categories.map((item) => ({ id: item.id, label: item.label })),
    functions: [...new Set(archive.entries.flatMap((entry) => entry.tunnelFunctions || []))].map((value) => ({ id: value, label: value })),
    tunnelTypes: [...new Set(archive.entries.flatMap((entry) => entry.tunnelTypes || []))].map((value) => ({ id: value, label: value })),
    tags: [...new Set(archive.entries.flatMap((entry) => entry.tags || []))].map((value) => ({ id: value, label: value })),
  }), [archive.entries]);
  const allowed = useMemo(() => ({
    types: new Set<string>(optionSets.types.map((item) => item.id)),
    functions: new Set(optionSets.functions.map((item) => item.id)),
    tunnelTypes: new Set(optionSets.tunnelTypes.map((item) => item.id)),
    tags: new Set(optionSets.tags.map((item) => item.id)),
  }), [optionSets]);
  const note=useRef<HTMLSpanElement>(null);
  const [night,setNight] = useState(() => {
    try { return localStorage.getItem('tunnel-search-theme') === 'night'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('tunnel-search-theme',night?'night':'day'); } catch { /* optional preference */ }
  },[night]);
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [filters, setFilters] = useState<FilterState>(() => ({
    types: initialFilters.types.filter((value) => allowed.types.has(value)),
    functions: initialFilters.functions.filter((value) => allowed.functions.has(value)),
    tunnelTypes: initialFilters.tunnelTypes.filter((value) => allowed.tunnelTypes.has(value)),
    tags: initialFilters.tags.filter((value) => allowed.tags.has(value)),
  }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterMode, setFilterMode] = useState(() => Object.values(filters).some(values => values.length > 0));
  const [state, setState] = useState<InteractionState>('initial');
  const [selected, setSelected] = useState<SelectedEntry | null>(null);
  const [viewportAspect, setViewportAspect] = useState(() => typeof window === 'undefined' ? 16 / 9 : window.innerWidth / Math.max(1, window.innerHeight));
  const wake = useRef<()=>void>(()=>{});

  const stateStartedAt = useRef(0);
  const pointerRef = useRef<PointerTracker>({ down: false, x: 0, y: 0, startX: 0, startY: 0, startTime: 0, distance: 0 });
  const controlRef = useRef<SphereControlState>({
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    velocityYaw: 0,
    velocityPitch: 0,
    offset: new THREE.Vector3(),
    targetOffset: new THREE.Vector3(),
    radiusScale: 1,
    targetRadiusScale: 1,
    dragging: false,
  });
  const savedViewRef = useRef<CameraSnapshot | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const transitionTo = useCallback((next: InteractionState) => {
    stateStartedAt.current = performance.now();
    setState(next);
  }, []);
  const browseReady = state === 'sphereBrowsing' || state === 'settled';
  const sceneState: InteractionState = state === 'settled' ? 'sphereBrowsing' : state;
  const controlsLocked = !browseReady && state!=='reforming';
  const filtersMounted = state !== 'initial' && state !== 'introImage' && state !== 'expanding';
  const activeFilterCount = filters.types.length + filters.functions.length + filters.tunnelTypes.length + filters.tags.length;
  const searchTerm = debouncedQuery.toLocaleLowerCase();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 180);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const values: Array<[string, string[]]> = [
      ['type', filters.types],
      ['function', filters.functions],
      ['tunnelType', filters.tunnelTypes],
      ['tags', filters.tags],
    ];
    if (debouncedQuery) url.searchParams.set('q', debouncedQuery); else url.searchParams.delete('q');
    values.forEach(([key, selectedValues]) => {
      if (selectedValues.length) url.searchParams.set(key, selectedValues.join(',')); else url.searchParams.delete(key);
    });
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }, [debouncedQuery, filters]);
  useEffect(() => {
    const onResize = () => setViewportAspect(window.innerWidth / Math.max(1, window.innerHeight));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const matchingEntries = useMemo(() => archive.entries.filter((entry) => {
    if (!matchesAny(filters.types, [entry.category])) return false;
    if (!matchesAny(filters.functions, entry.tunnelFunctions || [])) return false;
    if (!matchesAny(filters.tunnelTypes, entry.tunnelTypes || [])) return false;
    if (!matchesAny(filters.tags, entry.tags || [])) return false;
    if (!searchTerm) return true;
    const haystack = [
      entry.id,
      entry.catalogueNumber,
      entry.categoryLabel,
      entry.title,
      entry.source,
      entry.year,
      entry.description,
      entry.medium,
      entry.collection,
      entry.domain,
      ...(entry.tags || []),
      ...(entry.tunnelFunctions || []),
      ...(entry.tunnelTypes || []),
    ].join(' ').toLocaleLowerCase();
    return haystack.includes(searchTerm);
  }), [archive.entries, filters, searchTerm]);
  const matchingSignature = useMemo(() => matchingEntries.map((entry) => entry.id).sort().join('|'), [matchingEntries]);
  const classic = filterMode || !!searchTerm;
  const relations = useMemo(() => buildRelations(archive.entries), [archive.entries]);
  const layout = useMemo(() => classic
    ? buildClassicLayout(matchingEntries, viewportAspect)
    : buildFieldLayout(matchingEntries, viewportAspect, relations), [matchingEntries, viewportAspect, classic, relations]);
  const introId = useMemo(() => matchingEntries.find((entry) => entry.image)?.id ?? matchingEntries[0]?.id ?? null, [matchingEntries]);
  const layoutSignature = layout.mode + ":" + matchingSignature;
  const previousSignatureRef = useRef(layoutSignature);

  useEffect(() => {
    const introDelay = reducedMotion ? 0 : 80;
    const expansionDelay = reducedMotion ? 130 : 680;
    const introTimer = setTimeout(() => transitionTo('introImage'), 0);
    const expandTimer = setTimeout(() => transitionTo('expanding'), introDelay);
    const browseTimer = setTimeout(() => transitionTo('sphereBrowsing'), expansionDelay);
    timersRef.current.push(introTimer, expandTimer, browseTimer);
    return () => {
      clearTimeout(introTimer);
      clearTimeout(expandTimer);
      clearTimeout(browseTimer);
    };
  }, [reducedMotion, transitionTo]);

  useEffect(() => {
    if (previousSignatureRef.current === layoutSignature) return;
    previousSignatureRef.current = layoutSignature;
    if (controlsLocked) return;
    const reformTimer = setTimeout(() => transitionTo('reforming'), 0);
    const browseTimer = setTimeout(() => transitionTo('sphereBrowsing'), reducedMotion ? 0 : REFLOW_MS);
    return ()=>{clearTimeout(reformTimer);clearTimeout(browseTimer);};
  }, [controlsLocked, layoutSignature, reducedMotion, transitionTo]);

  useEffect(() => () => {
    timersRef.current.forEach(clearTimeout);
    document.body.style.cursor = '';
  }, []);

  const canActivate = useCallback(() => {
    const elapsed = performance.now() - pointerRef.current.startTime;
    return browseReady && pointerRef.current.distance < 8 && elapsed < 800;
  }, [browseReady]);

  const openEntry = useCallback((entry: Entry, mesh: THREE.Mesh) => {
    if (!browseReady) return;
    const control = controlRef.current;
    control.targetYaw = control.yaw;
    control.targetPitch = control.pitch;
    control.targetOffset.copy(control.offset);
    control.targetRadiusScale = control.radiusScale;
    control.velocityYaw = 0;
    control.velocityPitch = 0;
    control.dragging = false;
    setFiltersOpen(false);
    const worldScale = mesh.getWorldScale(new THREE.Vector3());
    setSelected({
      entry,
      worldPosition: mesh.getWorldPosition(new THREE.Vector3()),
      worldQuaternion: mesh.getWorldQuaternion(new THREE.Quaternion()),
      worldWidth: Math.abs(worldScale.x),
      worldHeight: Math.abs(worldScale.y),
    });
    transitionTo('focusing');
  }, [browseReady, transitionTo]);

  const closeEntry = useCallback(() => {
    if (state === 'initial' || state === 'introImage' || state === 'expanding' || state === 'sphereBrowsing' || state === 'reforming' || state === 'closing' || state === 'settled') return;
    transitionTo('closing');
  }, [state, transitionTo]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeEntry(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeEntry, selected]);

  const updateFilter = (key: keyof FilterState, value: string) => {
    if (controlsLocked) return;
    setFilters((current) => ({ ...current, [key]: toggle(current[key], value) }));
  };
  const clearGroup = (key: keyof FilterState) => {
    if (controlsLocked) return;
    setFilters((current) => ({ ...current, [key]: [] }));
  };
  const clearAll = () => {
    if (controlsLocked) return;
    setQuery('');
    setDebouncedQuery('');
    setFilters({ types: [], functions: [], tunnelTypes: [], tags: [] });
  };

  const exitFilters = () => {
    clearAll();
    setFiltersOpen(false);
    setFilterMode(false);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (controlsLocked || event.button !== 0) return;
    pointerRef.current = {
      down: true,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      startTime: performance.now(),
      distance: 0,
    };
    controlRef.current.dragging = true;
    controlRef.current.velocityYaw = 0;
    controlRef.current.velocityPitch = 0;
  };

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!pointerRef.current.down || controlsLocked) return;
      wake.current();
      const dx = event.clientX - pointerRef.current.x;
      const dy = event.clientY - pointerRef.current.y;
      pointerRef.current.distance = Math.hypot(event.clientX - pointerRef.current.startX, event.clientY - pointerRef.current.startY);
      if (pointerRef.current.distance >= 7) {
        const control = controlRef.current;
        const pitchLimit = classic ? CLASSIC_PITCH_LIMIT : Math.PI / 2;
        control.targetYaw += dx * .005;
        control.targetPitch = THREE.MathUtils.clamp(control.targetPitch + dy * .004, -pitchLimit, pitchLimit);
        control.velocityYaw = dx * .045;
        control.velocityPitch = dy * .032;
      }
      pointerRef.current.x = event.clientX;
      pointerRef.current.y = event.clientY;
    };
    const up = (event: PointerEvent) => {
      if (!pointerRef.current.down) return;
      pointerRef.current.distance = Math.hypot(event.clientX - pointerRef.current.startX, event.clientY - pointerRef.current.startY);
      pointerRef.current.down = false;
      controlRef.current.dragging = false;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [controlsLocked, classic]);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (controlsLocked || event.ctrlKey) return;
    const control = controlRef.current;
    wake.current();
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?window.innerHeight:1);
    if (classic) {
      control.targetRadiusScale = THREE.MathUtils.clamp(control.targetRadiusScale + delta * .00052, ZOOM_MIN_SCALE, ZOOM_MAX_SCALE);
      return;
    }
    const step=THREE.MathUtils.clamp(delta,-450,450)*.023;
    const orientation=new THREE.Quaternion().setFromEuler(new THREE.Euler(control.pitch,control.yaw,0,'XYZ')).multiply(FIELD_TILT);
    control.targetOffset.add(new THREE.Vector3(0,0,step).applyQuaternion(orientation.invert()));
  };

  return (
    <main data-theme={night?"night":"day"} data-layout={layout.mode} className={`search-app state-${browseReady ? 'sphereBrowsing' : state}`}>
      <button type="button" className="search-theme" aria-pressed={night}
        aria-label={night?'切换到白天模式':'切换到黑夜模式'} title={night?'白天模式':'黑夜模式'}
        onClick={()=>setNight(value=>!value)}>{night?<Moon/>:<Sun/>}</button>
      <a className="search-return" href="/A8-Tunnel-Site/" aria-label="返回隧道"><ArrowLeft aria-hidden="true"/><span>返回隧道</span></a>
      <div className="search-stage" onPointerDown={handlePointerDown} onWheel={handleWheel}>
        <Canvas frameloop="demand" onCreated={root=>{wake.current=()=>root.invalidate();}} camera={{ position: [0, 0, 0], fov: CAMERA_FOV, near: 0.05, far: 260 }} dpr={[1, 1.2]} gl={{ alpha: true, antialias: true }}>
          <SearchCameraController
            selected={selected}
            state={state}
            stateStartedAt={stateStartedAt}
            savedViewRef={savedViewRef}
            reducedMotion={reducedMotion}
            onReveal={() => setState((current) => current === 'focusing' ? 'revealing' : current)}
            onFocused={() => setState((current) => current === 'revealing' || current === 'focusing' ? 'detail' : current)}
            onClosed={() => {
              setSelected(null);
              savedViewRef.current = null;
              setState('settled');
            }}
          />
          <SphereGroup
            note={note} night={night} archive={archive} relations={relations} reducedMotion={reducedMotion}
            layout={layout}
            state={sceneState}
            introId={introId}
            stateStartedAt={stateStartedAt}
            controlRef={controlRef}
            selectedId={selected?.entry.id ?? null}
            browseReady={browseReady}
            canActivate={canActivate}
            onOpen={openEntry}
          />
        </Canvas>
      </div>

      <div className={`search-tools${controlsLocked ? ' is-locked' : ''}`}>
        <label htmlFor="archive-query">检索档案</label>
        <div className="search-input-wrap">
          <input
            id="archive-query"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="标题、作者、年代、标签…"
            autoComplete="off"
            disabled={controlsLocked}
          />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="清空搜索" disabled={controlsLocked}>×</button>}
        </div>
        <span aria-live="polite">{matchingEntries.length} 条结果</span>
      </div>

      {filtersMounted && (
        <div className="search-filter-drawer" onKeyDown={event => {
          if (event.key === 'Escape' && filtersOpen) {
            event.stopPropagation();
            setFiltersOpen(false);
          }
        }}>
          <button
            className="search-filter-toggle"
            type="button"
            onClick={() => {
              setFilterMode(true);
              setFiltersOpen(open => !open);
            }}
            aria-expanded={filtersOpen}
            data-filtering={filterMode || undefined}
            aria-controls="search-filter-panel"
            disabled={controlsLocked}
          >
            <SlidersHorizontal aria-hidden="true"/><span>筛选{activeFilterCount ? ` · ${activeFilterCount}` : ''}</span>
          </button>
          <aside id="search-filter-panel" className={`search-filters${filtersOpen ? ' is-open' : ''}${controlsLocked ? ' is-locked' : ''}`} aria-label="档案筛选" aria-hidden={!filtersOpen}
            ref={node=>{if(node)node.inert=!filtersOpen;}}>
            <div className="search-filter-drawer-heading"><span>筛选案例</span><button type="button" aria-label="清空并退出筛选" title="清空并退出筛选" onClick={exitFilters}><X aria-hidden="true"/></button></div>
            <FilterGroup title="类型" options={optionSets.types} selected={filters.types} onToggle={(value) => updateFilter('types', value)} onClear={() => clearGroup('types')} />
            <FilterGroup title="隧道功能" options={optionSets.functions} selected={filters.functions} onToggle={(value) => updateFilter('functions', value)} onClear={() => clearGroup('functions')} />
            <FilterGroup title="隧道类型" options={optionSets.tunnelTypes} selected={filters.tunnelTypes} onToggle={(value) => updateFilter('tunnelTypes', value)} onClear={() => clearGroup('tunnelTypes')} />
            <FilterGroup title="标签" options={optionSets.tags} selected={filters.tags} onToggle={(value) => updateFilter('tags', value)} onClear={() => clearGroup('tags')} />
            <button className="search-filter-clear" type="button" onClick={clearAll} disabled={controlsLocked}>清除全部筛选</button>
          </aside>
        </div>
      )}

      {matchingEntries.length === 0 && (browseReady || state === 'reforming') && (
        <div className="search-no-results"><strong>没有符合条件的案例</strong><button type="button" onClick={clearAll}>清空搜索与筛选</button></div>
      )}
      <span ref={note} className="search-common-clues"/>
      <div className="search-hud">
        <span>{classic ? '拖动旋转 / 滚轮缩放 / 点击案例' : '拖动旋转 / 滚轮前进或后退 / 点击案例'}</span>
      </div>
      {selected && (state === 'revealing' || state === 'detail' || state === 'closing') && (
        <SearchDetailPanel entry={selected.entry} state={state} onClose={closeEntry} />
      )}
    </main>
  );
}
