'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createOpeningRenderer } from './opening-gradient';

const MOTION_PREFERENCE = '(prefers-reduced-motion: reduce)';
const ENTRY_DURATION = 2000;
const REDUCED_ENTRY_DURATION = 200;
const WHEEL_PIXELS_PER_TRAVEL = 560;
const WHEEL_PIXELS_PER_LETTER = 37;
const LETTER_INTERVAL = 42;
const IDLE_HUE_DEGREES_PER_MS = .006;
const HUE_DEGREES_PER_TRAVEL = 90;

export default function OpeningCircles({ ready, onEnter, onComplete }: {
  ready: boolean;
  onEnter: () => void;
  onComplete: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLElement>(null);
  const letterRow = useRef<HTMLSpanElement>(null);
  const startFlight = useRef<() => void>();
  const activated = useRef(false);
  const [entering, setEntering] = useState(false);
  const [letterCount, setLetterCount] = useState(1);
  const enter = useCallback(() => {
    if (activated.current) return;
    activated.current = true;
    setEntering(true);
    onEnter();
  }, [onEnter]);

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
    const ctx = el.getContext('2d');
    if (!ctx) return;

    const render = createOpeningRenderer(ctx);
    const reduced = window.matchMedia(MOTION_PREFERENCE);
    let width = 1, height = 1;
    let frame = 0, previous = 0, lastPaint = 0, flightStarted: number | undefined;
    let travel = 0, targetTravel = 0;
    let idleHue = 0, scrollHue = 0;
    let shownLetters = 1, lastLetterChange = 0;
    let pointer: { x: number; y: number } | undefined;
    const ripple = { x: 0, y: 0, radius: 0, strength: 0 };

    const scheduleDraw = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const draw = (now: number) => {
      frame = 0;
      const dt = previous ? Math.min(34, now - previous) : 16;
      const animate = !reduced.matches;
      const duration = animate ? ENTRY_DURATION : REDUCED_ENTRY_DURATION;
      const progress = flightStarted === undefined ? 0 : Math.max(0, Math.min(1, (now - flightStarted) / duration));
      const moving = Math.abs(targetTravel - travel) > .0001;
      const follow = animate && moving ? 1 - Math.exp(-dt / 105) : 1;
      travel += (targetTravel - travel) * follow;

      // Color follows the continuous wheel input, independently of the
      // whole letters that can appear on any given frame.
      const targetHue = targetTravel * HUE_DEGREES_PER_TRAVEL;
      const changingHue = Math.abs(targetHue - scrollHue) > .01;
      scrollHue += (targetHue - scrollHue) * (animate && changingHue ? 1 - Math.exp(-dt / 185) : 1);
      if (animate) idleHue = (idleHue + dt * IDLE_HUE_DEGREES_PER_MS) % 360;

      const requestedLetters = 1 + Math.floor(targetTravel * WHEEL_PIXELS_PER_TRAVEL / WHEEL_PIXELS_PER_LETTER);
      const targetLetters = Math.min(Math.ceil(width / 12) + 1, requestedLetters);
      const lettersPending = !activated.current && shownLetters !== targetLetters;
      if (lettersPending && now - lastLetterChange >= LETTER_INTERVAL) {
        shownLetters += Math.sign(targetLetters - shownLetters);
        lastLetterChange = now;
        setLetterCount(shownLetters);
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

      const flying = flightStarted !== undefined;
      // The slow idle color only needs about 30 paints per second.
      if (!lastPaint || moving || changingHue || settling || shifting || flying || (animate && now - lastPaint >= 31)) {
        const flightTravel = animate ? 3.8 * progress ** 2 : 0;
        const aperture = Math.max(0, (progress - .58) / .42);
        const reveal = aperture ** 2 * (3 - 2 * aperture);
        render(width, height, animate ? travel + flightTravel : 0,
          idleHue + scrollHue + flightTravel * HUE_DEGREES_PER_TRAVEL, reveal,
          ripple.strength ? ripple : undefined);
        lastPaint = now;
      }

      if ((!activated.current && (animate || lettersPending)) || (flying && progress < 1)) {
        previous = now;
        scheduleDraw();
      } else {
        previous = 0;
      }
    };

    const resize = () => {
      const rect = el.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      ripple.radius = Math.max(52, Math.min(104, Math.min(width, height) * .115));
      // Keep the fill cost bounded on large and high-density screens.
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2400000 / (width * height)));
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
      if (event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      if (activated.current) return;
      const delta = event.deltaY * (mode === 1 ? 16 : mode === 2 ? height : 1);
      targetTravel = Math.max(0, targetTravel + Math.max(-400, Math.min(400, delta)) / WHEEL_PIXELS_PER_TRAVEL);
      scheduleDraw();
    };
    opening.addEventListener('pointermove', move);
    opening.addEventListener('pointerleave', leave);
    opening.addEventListener('wheel', wheel, { passive: false });
    reduced.addEventListener('change', scheduleDraw);
    startFlight.current = () => {
      if (flightStarted !== undefined) return;
      flightStarted = performance.now();
      scheduleDraw();
    };

    return () => {
      startFlight.current = undefined;
      cancelAnimationFrame(frame);
      observer.disconnect();
      opening.removeEventListener('pointermove', move);
      opening.removeEventListener('pointerleave', leave);
      opening.removeEventListener('wheel', wheel);
      reduced.removeEventListener('change', scheduleDraw);
    };
  }, []);

  useEffect(() => {
    if (!entering) return;
    startFlight.current?.();
    const duration = window.matchMedia(MOTION_PREFERENCE).matches ? REDUCED_ENTRY_DURATION : ENTRY_DURATION;
    const timer = setTimeout(onComplete, duration + 20);
    return () => clearTimeout(timer);
  }, [entering, onComplete]);

  return <section ref={surface} className={'tunnel-opening' + (entering ? ' is-entering' : '')}
    aria-label="隧道.zip 展览开屏" data-state={entering ? 'entering' : 'intro'} data-home-ready={ready}
    aria-busy={entering}>
    <canvas ref={canvas} aria-hidden="true"/>
    <h1 className="tunnel-opening-title" aria-label="Tunnel.zip">
      <span aria-hidden="true">Tunn</span>
      <span ref={letterRow} className="tunnel-opening-letters" aria-hidden="true">
        {Array.from({ length: letterCount }, (_, index) => <span key={index}>n</span>)}
      </span>
      <span aria-hidden="true">nnel</span>
      <span aria-hidden="true">zip</span>
    </h1>
    <button type="button" className="tunnel-opening-enter" aria-label="点击任意位置进入隧道"
      disabled={entering} onClick={enter}/>
  </section>;
}
