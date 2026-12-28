"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

const BreadcrumbContext = React.createContext({
  segments: null,
  setSegments: () => {},
});

export function BreadcrumbProvider({ children }) {
  const [entry, setEntry] = React.useState(null);
  const pathname = usePathname();

  // A page's custom trail is tagged with the pathname that set it, so a page
  // that hasn't called usePageBreadcrumb yet (including right after a
  // navigation) falls back to the Topbar's default instead of showing stale
  // segments from the previous page.
  const setSegments = React.useCallback((segments, forPathname) => {
    setEntry(segments ? { segments, pathname: forPathname } : null);
  }, []);

  const segments = entry && entry.pathname === pathname ? entry.segments : null;
  const value = React.useMemo(() => ({ segments, setSegments }), [segments, setSegments]);

  return <BreadcrumbContext.Provider value={value}>{children}</BreadcrumbContext.Provider>;
}

export function useBreadcrumb() {
  return React.useContext(BreadcrumbContext);
}

// Pages call this with an array of {label, href?} to replace the Topbar's
// default single-section breadcrumb with a deeper trail, e.g.
// [{ label: "Courses", href: "/courses" }, { label: "CS 3214" }, { label: "Assignments" }].
export function usePageBreadcrumb(segments) {
  const { setSegments } = useBreadcrumb();
  const pathname = usePathname();
  const key = JSON.stringify(segments);

  React.useEffect(() => {
    setSegments(segments, pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pathname]);
}
