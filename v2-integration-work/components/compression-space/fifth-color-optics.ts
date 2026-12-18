import * as THREE from 'three';
import { FIFTH_HOVER } from './fifth-hover-layers';

// The band and its feather are measured in CSS pixels on the projected rectangle.
export const FIFTH_COLOR_STYLE = {
  minWidth: 4.8,
  maxWidth: 9.4,
  nearWidthScale: .78,
  depthWidth: .22,
  insetRatio: .70,
  apertureLimit: .28,
  featherPixels: .96,
  depthFeather: .84,
  saturation: 1.58,
  lightnessFloor: .052,
  lightnessCeiling: .85,
  lightnessCurve: .75,
  opacity: .93,
  shoulderBrightness: .44,
  crestBrightness: 1.13,
  depthExposure: .16,
} as const;

const style = FIFTH_COLOR_STYLE;
const glsl = (value: number) => value.toFixed(3);

export function colorFrameTint(primary: readonly number[]) {
  const tint = new THREE.Color().setRGB(primary[0], primary[1], primary[2], THREE.SRGBColorSpace);
  const { h, s, l } = tint.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const saturation = 1 - Math.pow(1 - s, style.saturation);
  const lightness = THREE.MathUtils.lerp(style.lightnessFloor, style.lightnessCeiling, Math.pow(l, style.lightnessCurve));
  return tint.setHSL(h, saturation, lightness, THREE.SRGBColorSpace);
}

export const frameVertex = `
attribute vec3 archiveTint;
attribute vec2 archiveStyle;
attribute vec2 archiveStroke;
attribute vec2 inset;
attribute vec3 archiveIdentity;
attribute float archiveDepth;
uniform float uColorOptics, uViewportHeight;
varying vec2 vUv;
varying vec3 vTint;
varying vec2 vStyle;
varying vec2 vStroke;
varying float vIndex,vDepth;
varying float vTunnel,vLocalDepth;
varying float vBandWidth;

void main(){
  mat4 instanceView = modelViewMatrix * instanceMatrix;
  vec3 p = position;
  vec2 clueBorder = position.xy + inset * min(archiveStroke * 2.2, vec2(.5));
  vBandWidth = 0.0;
  if(uColorOptics > 0.0){
    float project = .5 * uViewportHeight * projectionMatrix[1][1] / max(.10, -instanceView[3].z);
    vec2 axes = vec2(length(instanceView[0].xy), length(instanceView[1].xy));
    vec2 framePixels = max(vec2(.01), axes * project);
    float peak=max(max(archiveTint.r,archiveTint.g),archiveTint.b);
    float low=min(min(archiveTint.r,archiveTint.g),archiveTint.b);
    float weight=clamp(.64*sqrt(peak)+.36*sqrt(peak-low),0.0,1.0);
    float width=mix(${glsl(style.minWidth)},${glsl(style.maxWidth)},weight)*mix(${glsl(style.nearWidthScale)},1.0,smoothstep(0.0,.48,archiveDepth))*(1.0+${glsl(style.depthWidth)}*archiveDepth);
    float shortSide=min(framePixels.x,framePixels.y);
    vBandWidth=min(width,shortSide*${glsl(style.apertureLimit)});
    // Miter the four strips on the original plane. Reserve the center even
    // for the small rectangles at the vanishing point.
    float margin=min(${glsl(style.featherPixels + style.depthFeather + .55)},shortSide*.14);
    float inner=step(.5,dot(inset,inset));
    float outerWidth=vBandWidth*(1.0-${glsl(style.insetRatio)})+margin;
    float innerWidth=vBandWidth*${glsl(style.insetRatio)}+margin;
    vec2 band=position.xy+sign(position.xy)*mix(outerWidth,-innerWidth,inner)/framePixels;
    p.xy=mix(clueBorder,band,uColorOptics);
  } else {
    p.xy=clueBorder;
  }
  vUv=p.xy+.5; vTint=archiveTint; vStyle=archiveStyle; vStroke=archiveStroke;
  vIndex=archiveIdentity.x; vDepth=archiveDepth;
  vTunnel=archiveIdentity.y; vLocalDepth=archiveIdentity.z;
  gl_Position=projectionMatrix*instanceView*vec4(p,1.0);
}
`;

export const frameFragment = `
uniform float uActive,uSelectedTunnel,uSelectedLocalDepth,uFrontBlend,uClueNight;
uniform float uColorOptics,uPixelRatio;
varying vec2 vUv; varying vec3 vTint; varying float vIndex,vDepth;
varying vec2 vStyle;
varying vec2 vStroke;
varying float vTunnel,vLocalDepth;
varying float vBandWidth;

void main(){
  float selected=1.0-step(.1,abs(vIndex-uActive));
  if(vStyle.y<.0001)discard;
  vec2 width=vStroke*(1.0+selected*.45);
  float clueEdge=min(min(vUv.x,1.0-vUv.x)/width.x,min(vUv.y,1.0-vUv.y)/width.y);
  float clueCore=(1.0-smoothstep(.65,1.0,clueEdge))*step(0.0,clueEdge);
  float alpha=clueCore*(1.0-vDepth*.15);
  vec3 color=mix(vTint,vec3(1.0)-vTint,uClueNight)*(1.0+selected*.6);

  if(uColorOptics>0.0){
    vec2 distances=(abs(vUv-.5)-.5)/max(fwidth(vUv)*uPixelRatio,vec2(.00001));
    float distance=max(distances.x,distances.y);
    float depth=smoothstep(.18,.94,vDepth);
    float innerWidth=vBandWidth*${glsl(style.insetRatio)};
    float outerWidth=vBandWidth-innerWidth;
    float feather=min(${glsl(style.featherPixels)}+${glsl(style.depthFeather)}*depth,max(.37,vBandWidth*.32));
    float coverage=smoothstep(-innerWidth-feather,-innerWidth+feather,distance)*
      (1.0-smoothstep(outerWidth-feather,outerWidth+feather,distance));

    // Keep the pigment uniform along the whole outline. Softness comes from
    // the cross-section and the overlap of frames with different source colors.
    float crossBand=clamp((distance+innerWidth)/max(.01,vBandWidth),0.0,1.0);
    float crest=sin(crossBand*3.141593);
    float brightness=mix(${glsl(style.shoulderBrightness)},${glsl(style.crestBrightness)},crest);
    vec3 pigment=vTint*brightness*(1.0-${glsl(style.depthExposure)}*depth);
    float bandAlpha=coverage*${glsl(style.opacity)}*(.74+.26*crest)*(1.0-.10*depth);
    alpha=mix(alpha,bandAlpha,uColorOptics);
    color=mix(color,pigment*(1.0+selected*.15),uColorOptics);
  }
  if(alpha<.001)discard;
  float sameTunnel=1.0-step(.1,abs(vTunnel-uSelectedTunnel));
  float foreground=sameTunnel*(1.0-step(uSelectedLocalDepth,vLocalDepth));
  float fade=mix(1.0,${glsl(FIFTH_HOVER.frontOpacity)},foreground*uFrontBlend);
  gl_FragColor=vec4(color,clamp(alpha*vStyle.y*fade,0.0,1.0));
  #include <colorspace_fragment>
}
`;
