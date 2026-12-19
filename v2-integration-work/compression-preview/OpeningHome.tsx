import {startTransition,lazy,Suspense,useState,useEffect,useCallback} from 'react';
import {preloadHomePhotos} from '../components/compression-space/home-photo-atlas';
import OpeningCircles from '../components/compression-space/OpeningCircles';
import {readTunnelReturn} from '../components/compression-space/tunnel-return';

const loadHome=()=>import('../components/compression-space/TunnelCompressionHomeTuned');
const Home=lazy(loadHome);

export function warmTunnelHome(){
 return Promise.all([loadHome(),preloadHomePhotos().catch(() => {})]);
}

type Props={archive:Parameters<typeof import('../components/compression-space/TunnelCompressionHomeTuned').default>[0]['archive']; routeActive?:boolean; enterTunnel?:boolean};

export default function OpeningHome({archive,routeActive=true,enterTunnel=false}: Props){
 const [resuming] = useState(() => enterTunnel||!!readTunnelReturn());
 const [loadScene, setLoadScene] = useState(resuming);
 useEffect(() => {
   if (resuming) return;
   delete document.documentElement.dataset.pageTransition;
   let live = true;
   let frame = 0;
   let timer = 0;
   const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
   // Defer heavy Three.js evaluation and WebGL mount until after the full
   // opening title choreography (reveal + hold + split) finishes, keeping the
   // flowing rainbow background locked at 60fps. Clicking early enters immediately.
   const beginPreload = () => {
     if (!live) return;
     void preloadHomePhotos().catch(() => {});
     void loadHome().then(() => {
       if (live) frame = requestAnimationFrame(() => startTransition(() => setLoadScene(true)));
     }).catch(() => {});
   };
   if (reduced) beginPreload();
   else timer = window.setTimeout(beginPreload, 4650);
   return () => { live = false; clearTimeout(timer); cancelAnimationFrame(frame); };
 }, [resuming]);

 const [opening, setOpening] = useState(!resuming);
 const [ready, setReady] = useState(false);
 useEffect(() => {
   const prepared = () => setReady(true);
   window.addEventListener('tunnel-scene-ready', prepared);
   return () => window.removeEventListener('tunnel-scene-ready', prepared);
 }, []);
 const enter = useCallback(() => {
   // Give the compositor a painted frame before creating the WebGL renderer.
   requestAnimationFrame(() => requestAnimationFrame(() => startTransition(() => setLoadScene(true))));
 }, []);
 const finish = useCallback(() => setOpening(false), []);
 return <>
   {loadScene && <div className="opening-home-surface" ref={node => { if (node) node.inert = opening; }} aria-hidden={opening || undefined}>
     <Suspense fallback={null}>
       <Home archive={archive} skipOpening preparing={opening} routeActive={routeActive}/>
     </Suspense>
   </div>}
   {opening && <OpeningCircles ready={ready} onEnter={enter} onComplete={finish}/>}
 </>;
}
