'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createOpeningRenderer,fly } from './opening-gradient';

const MOTION_PREFERENCE = '(prefers-reduced-motion: reduce)';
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
  const activated = useRef(false);
  const launch = useRef<()=>void>(()=>{});
  const [entering, setEntering] = useState(false);
  const [flightDone, setFlightDone] = useState(false);
  const [letterPairs, setLetterPairs] = useState(0);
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

    const render = createOpeningRenderer(ctx);
    const reduced = window.matchMedia(MOTION_PREFERENCE);
    let width = 1, height = 1;
    let frame = 0, previous = 0, lastPaint = 0;
    let travel = 0, hue = 0, wheelDrive = 0, wheelVelocity = 0;
    let shownPairs = 0, requestedPairs = 0, lastLetterChange = 0;
    let lastWheel = -Infinity, lastDirection = 0, growthDirection = 0;
    let pixelStep = PIXELS_PER_WHEEL_STEP, partialPixelStep = 0;
    let pointer: { x: number; y: number } | undefined;
    const ripple = { x: 0, y: 0, radius: 0, strength: 0 };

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
      const settling = Math.abs(targetStrength - ripple.strength) > .005;
      const strengthFollow = animate && settling ? 1 - Math.exp(-dt / 82) : 1;
      ripple.strength += (targetStrength - ripple.strength) * strengthFollow;
      const shifting = !!hover && Math.hypot(hover.x - ripple.x, hover.y - ripple.y) > .2;
      if (hover) {
        const pointerFollow = shifting ? 1 - Math.exp(-dt / 25) : 1;
        ripple.x += (hover.x - ripple.x) * pointerFollow;
        ripple.y += (hover.y - ripple.y) * pointerFollow;
      }

      if (!lastPaint || (animate && now - lastPaint >= 15)) {
        render(width, height, animate ? travel : 0, hue, 0, ripple.strength ? ripple : undefined);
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
      ripple.radius = Math.max(52, Math.min(104, Math.min(width, height) * .115));
      // Keep the fill cost bounded on large and high-density screens.
      const dpr = Math.min(window.devicePixelRatio || 1, 1.2, Math.sqrt(1450000 / (width * height)));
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
      if (!ripple.strength) {
        ripple.x = pointer.x;
        ripple.y = pointer.y;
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
    <h1 className="tunnel-opening-title" aria-label="Tunnel.zip">
      <span aria-hidden="true">Tunn</span>
      <span ref={letterRow} className="tunnel-opening-letters" aria-hidden="true">
        {Array.from({ length: letterPairs * 2 + 1 }, (_, index) => <span key={index - letterPairs}>n</span>)}
      </span>
      <span aria-hidden="true">nnel</span>
      <span aria-hidden="true">zip</span>
    </h1>
    <button type="button" className="tunnel-opening-enter" aria-label="点击任意位置进入隧道"
      disabled={entering} onClick={enter}/>
  </section>;
}
