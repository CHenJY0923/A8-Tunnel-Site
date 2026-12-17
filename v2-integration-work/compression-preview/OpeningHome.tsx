import {startTransition,lazy,Suspense,useState,useEffect,useCallback} from 'react';
import {preloadHomePhotos} from '../components/compression-space/home-photo-atlas';
import {warmFifthPreviews} from '../components/compression-space/fifth-preview-cache';
import OpeningCircles from '../components/compression-space/OpeningCircles';
import {readTunnelReturn} from '../components/compression-space/tunnel-return';

const loadHome=()=>import('../components/compression-space/TunnelCompressionHomeTuned');
const Home=lazy(loadHome);

export default function OpeningHome({archive}: {archive:Parameters<typeof import('../components/compression-space/TunnelCompressionHomeTuned').default>[0]['archive']}){
 const [resuming] = useState(() => !!readTunnelReturn());
 const [loadScene, setLoadScene] = useState(resuming);
 useEffect(() => {
   if (resuming) return;
   delete document.documentElement.dataset.pageTransition;
   let live = true;
   let frame = 0;
   const entrance = archive.entries.filter(entry => entry.category === 'E1');
   const photos = preloadHomePhotos().catch(() => {});
   void warmFifthPreviews(entrance, 8);
   void Promise.all([loadHome(), photos]).then(() => {
     if (live) frame = requestAnimationFrame(() => startTransition(() => setLoadScene(true)));
   }).catch(() => {});
   return () => { live = false; cancelAnimationFrame(frame); };
 }, [archive, resuming]);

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
       <Home archive={archive} skipOpening preparing={opening}/>
     </Suspense>
   </div>}
   {opening && <OpeningCircles ready={ready} onEnter={enter} onComplete={finish}/>}
 </>;
}
