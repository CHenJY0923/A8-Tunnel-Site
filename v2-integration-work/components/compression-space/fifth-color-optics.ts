import * as THREE from 'three';
import { FIFTH_HOVER } from './fifth-hover-layers';

// All color-mode styling lives here. Width, glow and soft focus are in CSS pixels.
export const FIFTH_COLOR_STYLE = {
  widthPixels: 1.68,
  saturation: 1.38,
  shadowLift: .41,
  neutralShadowLift: .19,
  brightness: 1.10,
  opacity: 1.04,
  highlightAttenuation: .14,
  depthFalloff: .17,
  bloom: { intensity: .20, threshold: .28 },
  glowRadiusPixels: 2.55,
  depthOfField: .42,
} as const;

const style = FIFTH_COLOR_STYLE;
const glsl = (value: number) => value.toFixed(3);

export function colorFrameTint(primary: readonly number[]) {
  const tint = new THREE.Color().setRGB(primary[0], primary[1], primary[2], THREE.SRGBColorSpace);
  const { h, s, l } = tint.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const saturation = 1 - Math.pow(1 - s, style.saturation);
  const lift = THREE.MathUtils.lerp(style.neutralShadowLift, style.shadowLift, THREE.MathUtils.smoothstep(s, .04, .35));
  return tint.setHSL(h, saturation, l + (1 - l) * lift * (1 - .52 * l), THREE.SRGBColorSpace);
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

void main(){
  mat4 instanceView = modelViewMatrix * instanceMatrix;
  vec3 p = position;
  vec2 clueBorder = position.xy + inset * min(archiveStroke * 2.2, vec2(.5));
  // These are the same four coplanar strips. The color shader shades their
  // narrow screen-space footprint on either side of the original rectangle.
  if(uColorOptics > 0.0){
    float project = .5 * uViewportHeight * projectionMatrix[1][1] / max(.10, -instanceView[3].z);
    vec2 axes = vec2(length(instanceView[0].xy), length(instanceView[1].xy));
    vec2 extent = min(vec2(.49), ${glsl(style.glowRadiusPixels + .16)} / max(vec2(.01), axes * project));
    float inner = step(.5, dot(inset, inset));
    vec2 band = position.xy + sign(position.xy) * extent * (1.0 - 2.0 * inner);
    p.xy = mix(clueBorder, band, uColorOptics);
  } else {
    p.xy = clueBorder;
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

void main(){
  float selected=1.0-step(.1,abs(vIndex-uActive));
  if(vStyle.y<.0001)discard;
  vec2 width=vStroke*(1.0+selected*.45);
  float clueEdge=min(min(vUv.x,1.0-vUv.x)/width.x,min(vUv.y,1.0-vUv.y)/width.y);
  float clueCore=(1.0-smoothstep(.65,1.0,clueEdge))*step(0.0,clueEdge);
  float alpha=clueCore*(1.0-vDepth*.15);
  vec3 color=mix(vTint,vec3(1.0)-vTint,uClueNight)*(1.0+selected*.6);

  if(uColorOptics>0.0){
    vec2 toRectangle=(abs(vUv-.5)-.5)/max(fwidth(vUv)*uPixelRatio,vec2(.00001));
    float edgeDistance=abs(length(max(toRectangle,0.0))+min(max(toRectangle.x,toRectangle.y),0.0));
    float deep=smoothstep(.24,.96,vDepth);
    float defocus=smoothstep(.16,.66,abs(vDepth-.32))*${glsl(style.depthOfField)};
    float softness=.47/max(1.0,uPixelRatio)+defocus;
    float halfWidth=${glsl(style.widthPixels / 2)}*(1.0+selected*.28);
    float core=1.0-smoothstep(halfWidth-softness,halfWidth+softness,edgeDistance);

    float peak=max(max(vTint.r,vTint.g),vTint.b);
    float bright=smoothstep(${glsl(style.bloom.threshold)},.86,sqrt(peak));
    float glow=1.0-smoothstep(halfWidth*.45,${glsl(style.glowRadiusPixels)},edgeDistance);
    float halo=${glsl(style.bloom.intensity)}*bright*glow*glow;
    float luminance=dot(vTint,vec3(.2126,.7152,.0722));
    float highlight=1.0-${glsl(style.highlightAttenuation)}*smoothstep(.52,.93,luminance)*mix(.5,1.0,deep);
    float opticalAlpha=highlight*(core+(1.0-core)*halo)*${glsl(style.opacity)}*(.74+.24*sqrt(peak))*(1.0-${glsl(style.depthFalloff)}*(deep+defocus));
    alpha=mix(alpha,opticalAlpha,uColorOptics);
    // Preserve the primary hue when lifting highlights near display white.
    float gain=min(${glsl(style.brightness)}*(1.0+.12*selected),.975/max(peak,.01));
    color=mix(color,vTint*gain,uColorOptics);
  }
  if(alpha<.001)discard;
  float sameTunnel=1.0-step(.1,abs(vTunnel-uSelectedTunnel));
  float foreground=sameTunnel*(1.0-step(uSelectedLocalDepth,vLocalDepth));
  float fade=mix(1.0,${glsl(FIFTH_HOVER.frontOpacity)},foreground*uFrontBlend);
  gl_FragColor=vec4(color,clamp(alpha*vStyle.y*fade,0.0,1.0));
  #include <colorspace_fragment>
}
`;
