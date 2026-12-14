import { useCallback, useEffect, useState } from "react";

/** Current `location.pathname` plus History API navigation (no router library). */
export function useAppPath(): { pathname: string; navigate: (path: string) => void } {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = useCallback((path: string) => {
    if (window.location.pathname === path) return;
    window.history.pushState(null, "", path);
    setPathname(path);
    window.scrollTo?.(0, 0);
  }, []);
  return { pathname, navigate };
}
