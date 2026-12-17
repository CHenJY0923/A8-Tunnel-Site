import React, { lazy, Suspense, type ReactNode } from 'react';
import PageTransition, { markTunnelSceneReady } from '../components/PageTransition';
import ArchiveHeader from '../components/ArchiveHeader';
import archive from '../src/data/archive.json';
import {warmFifthPreviews} from '../components/compression-space/fifth-preview-cache';
import '../globals.css';
import '../app/tunnel-loader-frames.css';
import './preview-loading.css';

// A failing homepage module must not prevent the search route from loading.
const Home = lazy(() => import('./OpeningHome'));
const OriginalHome = lazy(() => import('../components/TunnelExplorer'));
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
if (pathOf(new URL(location.href)) === searchPath) {
  document.documentElement.dataset.pageTransition = 'active';
}

function RouteLoading() {
  return <div className="preview-route-loading" role="status" aria-label="正在加载档案">
    <div className="page-transition-animation">
      <img src="/A8-Tunnel-Site/tunnel-loader-sprite.png" alt="" decoding="async" />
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
  React.useEffect(() => {
    let frame = 0;
    const navigate = (target:URL, push:boolean) => {
      const root = document.documentElement;
      delete root.dataset.tunnelSceneReady;
      root.dataset.pageTransition = 'active';
      if (pathOf(target) === searchPath) void loadSearch().catch(() => {});
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          // The outgoing scene can finish while the first loader frame paints.
          delete root.dataset.tunnelSceneReady;
          root.dataset.pageTransition = 'active';
          if (push) history.pushState(null, '', target);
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
      if (target.origin !== location.origin || current === pathOf(target) ||
          ![base,searchPath].includes(current) || ![base,searchPath].includes(pathOf(target))) return;
      event.preventDefault();
      if (pathOf(target) === searchPath) target.pathname = searchPath;
      navigate(target,true);
    };
    const pop = () => navigate(new URL(location.href),false);
    document.addEventListener('click',onClick,true);
    window.addEventListener('popstate',pop);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('click',onClick,true);
      window.removeEventListener('popstate',pop);
    };
  },[]);
  const params = url.searchParams;
  const values = (key:string) => params.get(key)?.split(',').filter(Boolean) ?? [];
  const pathname = pathOf(url);
  const page = pathname === searchPath
    ? <Search archive={archive} initialQuery={params.get('q') ?? ''}
        initialFilters={{ types: values('type'), functions: values('function'),
          tunnelTypes: values('tunnelType'), tags: values('tags') }} />
    : pathname === base + 'v1/' ? <OriginalHome archive={archive} /> : <Home archive={archive} />;
  return <><PageTransition /><RouteErrorBoundary>
    <Suspense fallback={document.documentElement.dataset.pageTransition==='active'?null:<RouteLoading />}>{page}</Suspense>
  </RouteErrorBoundary></>;
}
