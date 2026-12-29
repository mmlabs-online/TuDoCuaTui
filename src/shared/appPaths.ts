/** Client-side app paths (History API, no router library). */
export const ADMIN_PATH = "/admin";

/** Exact path or exactly one trailing `/`, case-sensitive (same rule as `tokenPageOf`). */
export function isAdminPath(pathname: string): boolean {
  const p = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return p === ADMIN_PATH;
}

/** Navigations the cached shell may answer (tested against pathname + search). Everything else goes to the network. */
export const SHELL_NAVIGATIONS = [/^\/(admin\/?)?(\?|$)/];
