import {startTransition,lazy,Suspense,useState,useEffect,useCallback} from 'react';
import {warmFifthPreviews} from '../components/compression-space/fifth-preview-cache';
import OpeningCircles from '../components/compression-space/OpeningCircles';
import {readTunnelReturn} from '../components/compression-space/tunnel-return';

const loadHome=()=>import('../components/compression-space/TunnelCompressionHomeTuned');
const Home=lazy(loadHome);

export default function OpeningHome({archive}: {archive:Parameters<typeof import('../components/compression-space/TunnelCompressionHomeTuned').default>[0]['archive']}){
 const [resuming] = useState(() => !!readTunnelReturn());
 useEffect(() => {
   if (resuming) return;
   delete document.documentElement.dataset.pageTransition;
   void loadHome().catch(() => {});
   // Only fetch the small shared pack. Keep both 3D contexts off the intro.
   void warmFifthPreviews(archive.entries, 3);
 }, [archive, resuming]);
 const [loadScene, setLoadScene] = useState(resuming);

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
   {loadScene && <div ref={node => { if (node) node.inert = opening; }} aria-hidden={opening || undefined}>
     <Suspense fallback={null}>
       <Home archive={archive} skipOpening preparing={opening}/>
     </Suspense>
   </div>}
   {opening && <OpeningCircles ready={ready} onEnter={enter} onComplete={finish}/>}
 </>;
}
