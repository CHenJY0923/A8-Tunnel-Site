import {lazy,Suspense,useState,useEffect,useCallback} from 'react';
import OpeningCircles from '../components/compression-space/OpeningCircles';
import {readTunnelReturn} from '../components/compression-space/tunnel-return';

// Do not request or execute the WebGL module while the opening is interactive.
const Home=lazy(()=>import('../components/compression-space/TunnelCompressionHomeTuned'));

export default function OpeningHome({archive}: {archive:Parameters<typeof import('../components/compression-space/TunnelCompressionHomeTuned').default>[0]['archive']}){
 const [resuming] = useState(() => !!readTunnelReturn());
 const [loadScene, setLoadScene] = useState(resuming);
 const [opening, setOpening] = useState(!resuming);
 const [ready, setReady] = useState(false);
 useEffect(() => {
   const prepared = () => setReady(true);
   window.addEventListener('tunnel-scene-ready', prepared);
   return () => window.removeEventListener('tunnel-scene-ready', prepared);
 }, []);
 const finish = useCallback(() => setOpening(false), []);
 return <>
   {loadScene && <div ref={node => { if (node) node.inert = opening; }} aria-hidden={opening || undefined}>
     <Suspense fallback={<main className="tunnel-entry-loading" role="status">正在进入隧道…</main>}>
       <Home archive={archive} skipOpening/>
     </Suspense>
   </div>}
   {opening && <OpeningCircles ready={ready} onEnter={() => setLoadScene(true)} onComplete={finish}/>}
 </>;
}
