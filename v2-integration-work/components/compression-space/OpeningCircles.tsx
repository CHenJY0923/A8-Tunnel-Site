'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createOpeningGrainDataUrl, createOpeningRenderer, fly } from './opening-gradient';

const MOTION_PREFERENCE = '(prefers-reduced-motion: reduce)';
const TITLE_BLANK_MS = 180;
const TITLE_REVEAL_CHAR_MS = 520;
const TITLE_REVEAL_STAGGER_MS = 50;
const TITLE_REVEAL_TOTAL_MS = TITLE_BLANK_MS + 12 * TITLE_REVEAL_STAGGER_MS + TITLE_REVEAL_CHAR_MS;
const TITLE_HOLD_MS = 1500;
const TITLE_SPLIT_MS = 1420;
const TITLE_STAGGER_MS = 24;
const WORD_CHARS = ['T', 'u', 'n', 'n', 'n', 'n', 'n', 'e', 'l', '.', 'z', 'i', 'p'] as const;
const ROW1_CHARS = ['T', 'u', 'n', 'n'] as const;
const ROW3_CHARS = ['n', 'n', 'e', 'l'] as const;
const ROW4_CHARS = ['z', 'i', 'p'] as const;
const ENTRY_DURATION = 1050;
const REDUCED_ENTRY_DURATION = 200;
const HANDOFF_LIMIT = 2450;
const PIXELS_PER_WHEEL_STEP = 100;
const WHEEL_BURST_GAP = 80;
const LETTER_PAIR_INTERVAL = 42;
const IDLE_TRAVEL_PER_SECOND = .23;
const IDLE_HUE_PER_SECOND = 9;
const WHEEL_TRAVEL_PER_PIXEL = .0065;
const WHEEL_MOMENTUM_SECONDS = .48;
const HUE_DEGREES_PER_TRAVEL = 96;

export default function OpeningCircles({ ready, onEnter, onComplete }: {
  ready: boolean;
  onEnter: () => void;
  onComplete: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLElement>(null);
  const letterRow = useRef<HTMLSpanElement>(null);
  const measureRow = useRef<HTMLDivElement>(null);
  const glyphRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const measureRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const dotRef = useRef<HTMLElement>(null);
  const activated = useRef(false);
  const launch = useRef<()=>void>(()=>{});
  const [entering, setEntering] = useState(false);
  const [flightDone, setFlightDone] = useState(false);
  const [letterPairs, setLetterPairs] = useState(0);
  const [introPhase, setIntroPhase] = useState<'reveal' | 'hold' | 'split' | 'done'>(() =>
    typeof window !== 'undefined' && window.matchMedia(MOTION_PREFERENCE).matches ? 'done' : 'reveal');
  const enter = useCallback(() => {
    if (activated.current) return;
    activated.current = true;
    launch.current();
    setEntering(true);
    onEnter();
  }, [onEnter]);

  useEffect(() => {
    if (!flightDone) return;
    if (ready) { onComplete(); return; }
    const timeout = window.setTimeout(onComplete, HANDOFF_LIMIT);
    return () => clearTimeout(timeout);
  }, [flightDone, ready, onComplete]);

  useEffect(() => {
    if (letterPairs > 0 && (introPhase === 'reveal' || introPhase === 'hold')) setIntroPhase('split');
  }, [letterPairs, introPhase]);

  useLayoutEffect(() => {
    if (introPhase === 'done') return;
    const opening = surface.current;
    const ruler = measureRow.current;
    if (!opening || !ruler) return;

    const wordIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12];
    const placeHorizontal = (opacity?: string) => {
      const openingRect = opening.getBoundingClientRect();
      const rulerRect = ruler.getBoundingClientRect();
      const maxWidth = Math.max(1, openingRect.width - 28);
      const fitScale = rulerRect.width > maxWidth ? maxWidth / rulerRect.width : 1;
      const centerX = openingRect.left + openingRect.width / 2;
      const centerY = openingRect.top + openingRect.height / 2;
      // Map each target glyph (0..11, skipping index 9 which is '.') to its
      // horizontal position in "Tunnnnnel.zip".
      for (let i = 0; i < wordIndices.length; i++) {
        const target = glyphRefs.current[i];
        const source = measureRefs.current[wordIndices[i]];
        if (!target || !source) continue;
        target.style.transition = 'none';
        target.style.transform = '';
        const src = source.getBoundingClientRect();
        const dst = target.getBoundingClientRect();
        const srcCx = src.left + src.width / 2;
        const srcCy = src.top + src.height / 2;
        const dstCx = dst.left + dst.width / 2;
        const dstCy = dst.top + dst.height / 2;
        const dx = centerX + (srcCx - centerX) * fitScale - dstCx;
        const dy = centerY + (srcCy - centerY) * fitScale - dstCy;
        target.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${fitScale})`;
        if (opacity !== undefined) target.style.opacity = opacity;
      }
      const dot = dotRef.current;
      const dotSrc = measureRefs.current[9];
      if (dot && dotSrc) {
        const s = dotSrc.getBoundingClientRect();
        const x = centerX + (s.left + s.width / 2 - centerX) * fitScale - openingRect.left;
        const y = centerY + (s.top + s.height / 2 - centerY) * fitScale - openingRect.top;
        dot.style.transition = 'none';
        dot.style.left = `${x}px`;
        dot.style.top = `${y}px`;
        if (opacity !== undefined) dot.style.opacity = opacity;
        dot.style.transform = `translate(-50%, -50%) scale(${fitScale})`;
      }
    };

    if (introPhase === 'reveal') {
      placeHorizontal('0');
      const onResize = () => placeHorizontal();
      window.addEventListener('resize', onResize);
      const animations: Animation[] = [];
      for (let i = 0; i < wordIndices.length; i++) {
        const target = glyphRefs.current[i];
        if (!target) continue;
        const delay = TITLE_BLANK_MS + wordIndices[i] * TITLE_REVEAL_STAGGER_MS;
        animations.push(target.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: TITLE_REVEAL_CHAR_MS,
          delay,
          easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
          fill: 'both',
        }));
      }
      const dot = dotRef.current;
      if (dot) {
        animations.push(dot.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: TITLE_REVEAL_CHAR_MS,
          delay: TITLE_BLANK_MS + 9 * TITLE_REVEAL_STAGGER_MS,
          easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
          fill: 'both',
        }));
      }
      const holdTimer = window.setTimeout(() => setIntroPhase('hold'), TITLE_REVEAL_TOTAL_MS);
      return () => {
        for (const anim of animations) anim.cancel();
        window.removeEventListener('resize', onResize);
        window.clearTimeout(holdTimer);
      };
    }

    if (introPhase === 'hold') {
      placeHorizontal('1');
      const onResize = () => placeHorizontal('1');
      window.addEventListener('resize', onResize);
      const timer = window.setTimeout(() => setIntroPhase('split'), TITLE_HOLD_MS);
      return () => {
        window.removeEventListener('resize', onResize);
        window.clearTimeout(timer);
      };
    }

    // Play the smooth letter migration from horizontal "Tunnnnnel.zip" into the 4 rows.
    void opening.offsetWidth;
    const frame = requestAnimationFrame(() => {
      for (let i = 0; i < 12; i++) {
        const target = glyphRefs.current[i];
        if (!target) continue;
        const delay = i * TITLE_STAGGER_MS;
        target.style.opacity = '1';
        target.style.transition = `transform ${TITLE_SPLIT_MS}ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
        target.style.transform = 'translate3d(0, 0, 0) scale(1)';
      }
      const dot = dotRef.current;
      if (dot) {
        dot.style.transition = 'opacity 520ms ease-out 100ms, transform 520ms ease-out 100ms';
        dot.style.opacity = '0';
        dot.style.transform = 'translate(-50%, -50%) scale(0.35)';
      }
    });
    const doneTimer = window.setTimeout(() => {
      for (let i = 0; i < 12; i++) {
        const target = glyphRefs.current[i];
        if (!target) continue;
        target.style.transition = '';
        target.style.transform = '';
        target.style.opacity = '';
      }
      setIntroPhase('done');
    }, TITLE_SPLIT_MS + 12 * TITLE_STAGGER_MS + 80);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(doneTimer);
    };
  }, [introPhase]);

  useEffect(() => {
    const row = letterRow.current!;
    const opening = surface.current!;
    const observer = new ResizeObserver(() => {
      if (row.childElementCount > 1 && row.getBoundingClientRect().width > opening.clientWidth) {
        enter();
      }
    });
    observer.observe(row);
    observer.observe(opening);
    return () => observer.disconnect();
  }, [enter]);

  useEffect(() => {
    const el = canvas.current!;
    const opening = surface.current!;
    const ctx = el.getContext('2d',{alpha:false});
    if (!ctx) return;

    const render = createOpeningRenderer(ctx, false);
    const grainUrl = createOpeningGrainDataUrl();
    if (grainUrl) opening.style.setProperty('--opening-grain', `url("${grainUrl}")`);
    const reduced = window.matchMedia(MOTION_PREFERENCE);
    let width = 1, height = 1;
    let frame = 0, previous = 0, lastPaint = 0;
    let travel = 0, hue = 0, wheelDrive = 0, wheelVelocity = 0;
    let shownPairs = 0, requestedPairs = 0, lastLetterChange = 0;
    let lastWheel = -Infinity, lastDirection = 0, growthDirection = 0;
    let pixelStep = PIXELS_PER_WHEEL_STEP, partialPixelStep = 0;
    let pointer: { x: number; y: number } | undefined;
    const RIPPLE_WEIGHTS = [.56, .24, .13, .07] as const;
    const RIPPLE_RADIUS_SCALE = [1, .94, .87, .78] as const;
    const RIPPLE_FOLLOW_MS = [28, 62, 108, 165] as const;
    const RIPPLE_RISE_MS = [78, 95, 118, 145] as const;
    const RIPPLE_DECAY_MS = [250, 310, 380, 460] as const;
    const ripples = RIPPLE_WEIGHTS.map(weight => ({ x: 0, y: 0, radius: 0, strength: 0, weight }));

    // Use a transparent drawing surface only for the brief flight. The
    // worker keeps painting while the main thread builds the gallery.
    let flightLayer:HTMLCanvasElement|undefined,worker:Worker|undefined,timer=0;
    if(typeof OffscreenCanvas!=='undefined'&&el.transferControlToOffscreen){
      try{
        worker=new Worker(new URL('./opening-flight.worker.ts',import.meta.url),{type:'module'});
        worker.onerror=()=>{worker?.terminate();worker=undefined;};
      }catch{/* use the same projection on the main thread */}
    }
    const finishFlight=()=>setFlightDone(true);
    launch.current=()=>{
      if(reduced.matches){
        el.animate([{opacity:1},{opacity:0}],{duration:REDUCED_ENTRY_DURATION,fill:'forwards'}).onfinish=finishFlight;
        return;
      }
      const options={width,height,travel,hue,start:performance.timeOrigin+performance.now(),duration:ENTRY_DURATION};
      const createLayer=()=>{
        const layer=document.createElement('canvas');
        const ratio=Math.min(1,Math.sqrt(1080000/(width*height)));
        layer.width=Math.round(width*ratio);layer.height=Math.round(height*ratio);
        layer.setAttribute('aria-hidden','true');
        el.after(layer);
        return layer;
      };
      flightLayer=createLayer();
      el.animate([{opacity:1},{opacity:0}],{delay:450,duration:180,fill:'forwards'});
      const fallback=()=>{
        worker?.terminate();
        flightLayer?.remove();
        flightLayer=createLayer();
        const ctx=flightLayer.getContext('2d')!;
        ctx.scale(flightLayer.width/width,flightLayer.height/height);
        fly(ctx,options,finishFlight);
      };
      timer=window.setTimeout(finishFlight,ENTRY_DURATION+100);
      try{
        if(!worker){fallback();return;}
        worker.onerror=fallback;
        worker.onmessage=finishFlight;
        const output=flightLayer.transferControlToOffscreen();
        worker.postMessage({...options,canvas:output},[output]);
      }catch{fallback();}
    };
    const scheduleDraw = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const draw = (now: number) => {
      frame = 0;
      const dt = previous ? Math.min(34, now - previous) : 16;
      const animate = !reduced.matches;
      if (activated.current) return;

      if (animate) {
        const seconds = dt / 1000;
        // Ease into each wheel impulse and let it decay onto the same
        // outward motion that runs between scrolls.
        wheelVelocity += (wheelDrive - wheelVelocity) * (1 - Math.exp(-seconds / .085));
        wheelDrive *= Math.exp(-seconds / WHEEL_MOMENTUM_SECONDS);
        const wheelTravel = wheelVelocity * seconds;
        travel = (travel + IDLE_TRAVEL_PER_SECOND * seconds + wheelTravel) % 1;
        hue = (hue + IDLE_HUE_PER_SECOND * seconds + wheelTravel * HUE_DEGREES_PER_TRAVEL) % 360;
      }

      const targetPairs = Math.min(Math.ceil(width / 20), requestedPairs);
      const lettersPending = !activated.current && shownPairs !== targetPairs;
      if (lettersPending && now - lastLetterChange >= LETTER_PAIR_INTERVAL) {
        shownPairs += Math.sign(targetPairs - shownPairs);
        lastLetterChange = now;
        setLetterPairs(shownPairs);
      }

      const hover = animate && !activated.current ? pointer : undefined;
      const targetStrength = hover ? 1 : 0;
      let hasRipple = false;
      for (let i = 0; i < ripples.length; i++) {
        const node = ripples[i];
        const settling = Math.abs(targetStrength - node.strength) > .003;
        const rate = targetStrength > node.strength ? RIPPLE_RISE_MS[i] : RIPPLE_DECAY_MS[i];
        const strengthFollow = animate && settling ? 1 - Math.exp(-dt / rate) : 1;
        node.strength += (targetStrength - node.strength) * strengthFollow;
        if (node.strength < .003 && !hover) node.strength = 0;
        const targetPos = i === 0 ? hover : ripples[i - 1];
        if (targetPos && (hover || node.strength > 0)) {
          const follow = 1 - Math.exp(-dt / RIPPLE_FOLLOW_MS[i]);
          node.x += (targetPos.x - node.x) * follow;
          node.y += (targetPos.y - node.y) * follow;
        }
        if (node.strength > 0) hasRipple = true;
      }

      if (!lastPaint || animate) {
        render(width, height, animate ? travel : 0, hue, 0, hasRipple ? ripples : undefined);
        lastPaint = now;
      }

      if (animate || lettersPending) {
        previous = now;
        scheduleDraw();
      } else {
        previous = 0;
      }
    };

    const resize = () => {
      if (activated.current) return;
      const rect = el.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const baseRadius = Math.max(70, Math.min(142, Math.min(width, height) * .156));
      for (let i = 0; i < ripples.length; i++) {
        ripples[i].radius = baseRadius * RIPPLE_RADIUS_SCALE[i];
      }
      // Soft radial gradients stay crisp at a bounded pixel budget while cutting fill cost >2x.
      const dpr = Math.min(window.devicePixelRatio || 1, 1, Math.sqrt(650000 / (width * height)));
      el.width = Math.max(1, Math.floor(width * dpr));
      el.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(el.width / width, 0, 0, el.height / height, 0, 0);
      lastPaint = 0;
      scheduleDraw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    const move = (event: PointerEvent) => {
      if (activated.current || reduced.matches || event.pointerType === 'touch') return;
      const rect = opening.getBoundingClientRect();
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (!ripples[0].strength && !ripples[ripples.length - 1].strength) {
        for (let i = 0; i < ripples.length; i++) {
          ripples[i].x = pointer.x;
          ripples[i].y = pointer.y;
        }
      }
      scheduleDraw();
    };
    const leave = () => {
      pointer = undefined;
      scheduleDraw();
    };
    const wheel = (event: WheelEvent) => {
      const mode = event.deltaMode;
      const raw = event.deltaY;
      if (event.ctrlKey || !raw) return;
      event.preventDefault();
      if (activated.current) return;

      const direction = Math.sign(raw);
      const pixels = Math.min(400, Math.abs(raw) * (mode === 1 ? 16 : mode === 2 ? height : 1));
      const distance = direction * pixels * WHEEL_TRAVEL_PER_PIXEL;
      if (reduced.matches) {
        hue = (hue + distance * HUE_DEGREES_PER_TRAVEL) % 360;
        lastPaint = 0;
      } else {
        wheelDrive = Math.max(-6, Math.min(6, wheelDrive + distance / WHEEL_MOMENTUM_SECONDS));
      }

      // Either direction can start the row. Keep that choice until a new
      // gesture at the center so an inertial tail cannot regrow the letters.
      const newGesture = event.timeStamp - lastWheel > WHEEL_BURST_GAP;
      if (!requestedPairs && newGesture) growthDirection = direction;
      let steps = 1;
      if (mode === 0) {
        // An isolated wheel tick always counts. Closely spaced pixel events
        // accumulate so a trackpad gesture does not add a pair on every event.
        if (newGesture || direction !== lastDirection) {
          pixelStep = pixels >= 40 ? Math.min(160, pixels) : PIXELS_PER_WHEEL_STEP;
          partialPixelStep = 0;
        } else {
          partialPixelStep += pixels;
          steps = Math.floor(partialPixelStep / pixelStep);
          partialPixelStep -= steps * pixelStep;
        }
      }
      lastWheel = event.timeStamp;
      lastDirection = direction;
      const pairChange = direction === growthDirection ? steps : -steps;
      requestedPairs = Math.max(0, Math.min(Math.ceil(width / 20), requestedPairs + pairChange));
      scheduleDraw();
    };
    opening.addEventListener('pointermove', move);
    opening.addEventListener('pointerleave', leave);
    opening.addEventListener('wheel', wheel, { passive: false });
    const motionPreferenceChanged = () => {
      wheelDrive = wheelVelocity = 0;
      lastPaint = 0;
      scheduleDraw();
    };
    reduced.addEventListener('change', motionPreferenceChanged);
    return () => {
      worker?.terminate();flightLayer?.remove();clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      opening.removeEventListener('pointermove', move);
      opening.removeEventListener('pointerleave', leave);
      opening.removeEventListener('wheel', wheel);
      reduced.removeEventListener('change', motionPreferenceChanged);
    };
  }, []);

  return <section ref={surface} className={'tunnel-opening' + (entering ? ' is-entering' : '') + (flightDone ? ' is-flight-done' : '')}
    aria-label="隧道.zip 展览开屏" data-state={entering ? 'entering' : 'intro'} data-home-ready={ready}
    aria-busy={entering}>
    {entering&&!ready&&<div className="tunnel-opening-loader" role="status" aria-label="正在准备首页隧道">
      <div className="page-transition-animation"><img src="/A8-Tunnel-Site/tunnel-loader-sprite.webp" alt="" decoding="async"/></div>
    </div>}
    <canvas ref={canvas} aria-hidden="true"/>
    <h1 className="tunnel-opening-title" aria-label="Tunnel.zip" data-title-phase={introPhase}>
      <span aria-hidden="true">
        {ROW1_CHARS.map((ch, i) => <span key={i} className="tunnel-opening-glyph" ref={el => { glyphRefs.current[i] = el; }}>{ch}</span>)}
      </span>
      <span ref={letterRow} className="tunnel-opening-letters" aria-hidden="true">
        {Array.from({ length: letterPairs * 2 + 1 }, (_, index) => {
          const offset = index - letterPairs;
          return <span key={offset} className={offset === 0 ? 'tunnel-opening-glyph' : undefined}
            ref={offset === 0 ? el => { glyphRefs.current[4] = el; } : undefined}>n</span>;
        })}
      </span>
      <span aria-hidden="true">
        {ROW3_CHARS.map((ch, i) => <span key={i} className="tunnel-opening-glyph" ref={el => { glyphRefs.current[5 + i] = el; }}>{ch}</span>)}
      </span>
      <span aria-hidden="true">
        {ROW4_CHARS.map((ch, i) => <span key={i} className="tunnel-opening-glyph" ref={el => { glyphRefs.current[9 + i] = el; }}>{ch}</span>)}
      </span>
      {introPhase !== 'done' && <i ref={dotRef} className="tunnel-opening-dot" aria-hidden="true">.</i>}
      {introPhase !== 'done' && <div ref={measureRow} className="tunnel-opening-measure" aria-hidden="true">
        {WORD_CHARS.map((ch, i) => <span key={i} ref={el => { measureRefs.current[i] = el; }}>{ch}</span>)}
      </div>}
    </h1>
    <button type="button" className="tunnel-opening-enter" aria-label="点击任意位置进入隧道"
      disabled={entering} onClick={enter}/>
  </section>;
}
