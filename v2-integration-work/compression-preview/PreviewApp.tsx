import React, { lazy, Suspense, type ReactNode } from 'react';
import PageTransition, { markTunnelSceneReady } from '../components/PageTransition';
import ArchiveHeader from '../components/ArchiveHeader';
import IntroOverlay from '../components/IntroOverlay';
import { useSiteIntroOpen } from '../components/SiteSidebarNav';
import { useTunnelNight } from '../components/tunnel-theme';
import archive from '../src/data/archive.json';
import {warmFifthPreviews} from '../components/compression-space/fifth-preview-cache';
import '../globals.css';
import '../app/tunnel-loader-frames.css';
import './preview-loading.css';

// A failing homepage module must not prevent the search route from loading.
const loadHome = () => import('./OpeningHome');
const Home = lazy(loadHome);
const loadSearch = () => import('../components/ArchiveSearch');
const Search = lazy(async () => {
  const [module] = await Promise.all([
    loadSearch(),
    warmFifthPreviews(archive.entries),
  ]);
  return module;
});
const base = import.meta.env.BASE_URL;
const pathOf = (url: URL) => url.pathname.replace(/\/+$/, '') + '/';
const searchPath = base + 'search/';
const isSearchPath = (pathname: string) => pathname === searchPath || pathname.endsWith('/search/');
if (isSearchPath(pathOf(new URL(location.href)))) {
  document.documentElement.dataset.pageTransition = 'active';
}

function RouteLoading() {
  return <div className="preview-route-loading" role="status" aria-label="正在加载档案">
    <div className="page-transition-animation">
      <img src="/A8-Tunnel-Site/tunnel-loader-sprite.webp" alt="" decoding="async" />
    </div>
  </div>;
}

class RouteErrorBoundary extends React.Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('Preview route failed to load', error);
    // Do not leave a loader covering a recoverable error message forever.
    markTunnelSceneReady();
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="preview-route-error">
      <ArchiveHeader active={location.pathname.endsWith('/search/') ? '检索' : '首页'} />
      <section role="alert"><p>页面加载失败，请刷新重试。</p>
        <button type="button" onClick={() => window.location.reload()}>重新加载</button>
      </section>
    </main>;
  }
}

export default function PreviewApp() {
  const [url,setUrl] = React.useState(() => new URL(location.href));
  const [enterTunnel] = React.useState(() => isSearchPath(pathOf(url)));
  const [visitedHome,setVisitedHome] = React.useState(() => !isSearchPath(pathOf(url)));
  const pathname = pathOf(url);
  const search = isSearchPath(pathname);
  const showHome = !search;

  React.useEffect(() => {
    if(!search||visitedHome)return;
    let idle = 0;
    const warm=()=>{void loadHome().then(module=>module.warmTunnelHome()).catch(()=>{});};
    const prepare=()=>{idle=window.setTimeout(warm,80);};
    if(document.documentElement.dataset.tunnelSceneReady==='true')prepare();
    else window.addEventListener('tunnel-scene-ready',prepare,{once:true});
    return()=>{clearTimeout(idle);window.removeEventListener('tunnel-scene-ready',prepare);};
  },[pathname,visitedHome]);

  React.useEffect(() => {
    let frame = 0;
    let returnLimit = 0;
    const navigate = (target:URL, push:boolean) => {
      const root = document.documentElement;
      delete root.dataset.tunnelSceneReady;
      root.dataset.pageTransition = 'active';
      const returning=!isSearchPath(pathOf(target));
      if (returning) void loadHome().catch(() => {});
      else void loadSearch().catch(() => {});
      cancelAnimationFrame(frame);
      clearTimeout(returnLimit);
      if (returning) returnLimit=window.setTimeout(()=>delete root.dataset.pageTransition,2450);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          // The outgoing scene can finish while the first loader frame paints.
          delete root.dataset.tunnelSceneReady;
          root.dataset.pageTransition = 'active';
          if (push) history.pushState(null, '', target);
          if(returning)setVisitedHome(true);
          setUrl(target);
        });
      });
    };
    const onClick = (event:MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || link.target || link.hasAttribute('download')) return;
      const target = new URL(link.href);
      const current = pathOf(new URL(location.href));
      const targetIsSearch = isSearchPath(pathOf(target));
      const currentIsSearch = isSearchPath(current);
      if (target.origin !== location.origin || targetIsSearch === currentIsSearch) return;
      event.preventDefault();
      target.pathname = targetIsSearch ? searchPath : base;
      navigate(target,true);
    };
    const pop = () => navigate(new URL(location.href),false);
    document.addEventListener('click',onClick,true);
    window.addEventListener('popstate',pop);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(returnLimit);
      document.removeEventListener('click',onClick,true);
      window.removeEventListener('popstate',pop);
    };
  },[]);
  const introOpen = useSiteIntroOpen();
  const night = useTunnelNight(true);
  const params = url.searchParams;
  const values = (key:string) => params.get(key)?.split(',').filter(Boolean) ?? [];
  const fallback = document.documentElement.dataset.pageTransition==='active'?null:<RouteLoading />;
  return <><PageTransition /><RouteErrorBoundary>
    <div className="preview-route-shell" data-theme={night ? 'night' : 'day'}>
      <div className={`preview-route-stage${introOpen ? ' is-intro-open' : ''}`} inert={introOpen || undefined}>
        {visitedHome&&<div className="preview-home-route" inert={!showHome||undefined} aria-hidden={!showHome||undefined}>
          <Suspense fallback={showHome&&!enterTunnel?fallback:null}>
            <Home archive={archive} enterTunnel={enterTunnel} routeActive={showHome} />
          </Suspense>
        </div>}
        {search&&<Suspense fallback={fallback}>
          <Search archive={archive} initialQuery={params.get('q') ?? ''}
            initialFilters={{ types: values('type'), functions: values('function'),
              tunnelTypes: values('tunnelTypes'), tags: values('tags') }} />
        </Suspense>}
      </div>
    </div>
    <IntroOverlay />
  </RouteErrorBoundary></>;
}
