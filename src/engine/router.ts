/**
 * Tiny hash router: #/ (home), #/open?count=10, #/gallery.
 * Hash routes work on any static host without server rewrites.
 */

export interface Screen {
  mount(params: URLSearchParams): void | Promise<void>;
  unmount(): void;
}

export type RouteTable = Record<string, Screen>;

export function navigate(path: string) {
  location.hash = `#${path}`;
}

export function startRouter(routes: RouteTable, fallback: string) {
  let current: Screen | null = null;

  const go = () => {
    const raw = location.hash.replace(/^#/, '') || fallback;
    const [path, query = ''] = raw.split('?');
    const screen = routes[path];
    if (!screen) {
      navigate(fallback);
      return;
    }
    current?.unmount();
    current = screen;
    document.body.dataset.screen = path.replace(/^\//, '') || 'home';
    void screen.mount(new URLSearchParams(query));
  };

  window.addEventListener('hashchange', go);
  go();
}
