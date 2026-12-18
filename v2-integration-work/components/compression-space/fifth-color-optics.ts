import { clueInkShader } from './fifth-clue-palette';
import { FIFTH_HOVER } from './fifth-hover-layers';

// The band and its feather are measured in CSS pixels on the projected rectangle.
export const FIFTH_COLOR_STYLE = {
  narrowWidth: [2.50, 5.35],
  accentWidth: [6.7, 11.2],
  accentRate: .19,
  darkWidth: .75,
  insetRatio: .68,
  apertureLimit: .25,
  depthWidth: .16,
  featherPixels: .42,
  opacity: 1,
  emphasisChroma: .64,
  shadowLevel: .44,
  highlightLift: .23,
  accentFraction: .075,
  depthExposure: .13,
  unresolvedStrandMix: .30,
  sourceHue: .38,
  sourceChroma: .42,
  sourceContrast: .80,
  bandTransition: .20,
  strandShear: .24,
  maxPixelRatio: 1.75,
} as const;

const style = FIFTH_COLOR_STYLE;
const glsl = (value: number) => value.toFixed(3);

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
    float width=archiveStyle.x*(1.0+${glsl(style.depthWidth)}*archiveDepth);
    float shortSide=min(framePixels.x,framePixels.y);
    vBandWidth=min(width,shortSide*${glsl(style.apertureLimit)});
    // Miter the four strips on the original plane. Reserve the center even
    // for the small rectangles at the vanishing point.
    float margin=min(${glsl(style.featherPixels + .64)},shortSide*.14);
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
uniform float uColorOptics,uPixelRatio,uStripCount,uOutlineOpacity;
uniform sampler2D uColorStrips;
varying vec2 vUv; varying vec3 vTint; varying float vIndex,vDepth;
varying vec2 vStyle;
varying vec2 vStroke;
varying float vTunnel,vLocalDepth;
varying float vBandWidth;
${clueInkShader}

void main(){
  float selected=1.0-step(.1,abs(vIndex-uActive));
  if(vStyle.y<.0001)discard;
  vec2 width=vStroke*(1.0+selected*.45);
  float clueEdge=min(min(vUv.x,1.0-vUv.x)/width.x,min(vUv.y,1.0-vUv.y)/width.y);
  float clueCore=(1.0-smoothstep(.65,1.0,clueEdge))*step(0.0,clueEdge);
  float alpha=clueCore*(1.0-vDepth*.15);
  float inkOpacity=vStyle.y;
  vec4 clue=clueInk(vTint,vUv,vDepth,vTunnel);
  vec3 color=mix(vTint,clue.rgb,uClueNight)*(1.0+selected*.35);
  alpha*=mix(1.0,clue.a,uClueNight);

  if(uColorOptics>0.0){
    vec2 distances=(abs(vUv-.5)-.5)/max(fwidth(vUv)*uPixelRatio,vec2(.00001));
    float distance=max(distances.x,distances.y);
    float depth=smoothstep(.18,.94,vDepth);
    float innerWidth=vBandWidth*${glsl(style.insetRatio)};
    float outerWidth=vBandWidth-innerWidth;
    float feather=max(${glsl(style.featherPixels)},.58/uPixelRatio);
    float coverage=smoothstep(-innerWidth-feather,-innerWidth+feather,distance)*
      (1.0-smoothstep(outerWidth-feather,outerWidth+feather,distance));

    // Sample the compressed photograph across the border. A shallow diagonal
    // shear makes strands follow the rectangle through its corners.
    float crossBand=(distance+innerWidth)/max(.01,vBandWidth);
    float drift=dot(vUv-.5,vec2(.86,-.54))*${glsl(style.strandShear)};
    float strand=clamp(crossBand+drift,0.0,1.0);
    float row=(min(vIndex,uStripCount-1.0)+.5)/uStripCount;
    vec4 ribbon=texture2D(uColorStrips,vec2(strand,row));
    // Preserve the stable base color of undersampled outlines near the hub.
    float resolved=smoothstep(1.0,5.5,vBandWidth*uPixelRatio);
    vec3 pigment=mix(vTint,ribbon.rgb,mix(${glsl(style.unresolvedStrandMix)},1.0,resolved));
    pigment*=(1.0-${glsl(style.depthExposure)}*depth);
    float bandAlpha=coverage*${glsl(style.opacity)};
    alpha=mix(alpha,bandAlpha,uColorOptics);
    inkOpacity=mix(vStyle.y,1.0,uColorOptics*ribbon.a);
    color=mix(color,pigment*(1.0+selected*.15),uColorOptics);
  }
  if(alpha<.001)discard;
  float sameTunnel=1.0-step(.1,abs(vTunnel-uSelectedTunnel));
  float foreground=sameTunnel*(1.0-step(uSelectedLocalDepth,vLocalDepth));
  float fade=mix(1.0,${glsl(FIFTH_HOVER.frontOpacity)},foreground*uFrontBlend);
  gl_FragColor=vec4(color,clamp(alpha*inkOpacity*fade*uOutlineOpacity,0.0,1.0));
  #include <colorspace_fragment>
}
`;
