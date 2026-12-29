"use client";

import { usePathname } from "next/navigation";
import { ChevronRight, CalendarIcon, ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAIN_NAV_ITEMS } from "@/components/navigation/app-dock";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFavoriteSemester } from "@/components/providers/favorite-semester-provider";
import { useBreadcrumb } from "@/components/providers/breadcrumb-provider";
import { fetchSemesters } from "@/lib/semesters-api";
import Link from "next/link";

function useSectionLabel(pathname) {
  if (pathname === "/account") return "Account";
  const match = MAIN_NAV_ITEMS.find((item) => item.match(pathname));
  return match?.label ?? null;
}

export function Topbar() {
  const pathname = usePathname();
  const sectionLabel = useSectionLabel(pathname);
  const { segments: customSegments } = useBreadcrumb();
  const { favoriteSemesterId, setFavoriteSemester } = useFavoriteSemester();
  const [semesters, setSemesters] = useState([]);
  const topbarRef = useRef(null);

  useLayoutEffect(() => {
    const node = topbarRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;

    const measure = () => {
      document.documentElement.style.setProperty("--topbar-height", `${node.getBoundingClientRect().height}px`);
    };

    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();

    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--topbar-height");
    };
  });

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    let isCancelled = false;
    fetchSemesters(token)
      .then((data) => {
        if (!isCancelled) setSemesters(data);
      })
      .catch(() => {});
    return () => {
      isCancelled = true;
    };
  }, []);

  const isFullScreenViewer = /^\/courses\/[^/]+\/materials\/[^/]+$/.test(pathname);
  if (pathname === "/" || pathname === "/login" || isFullScreenViewer) {
    return null;
  }

  const favoriteSemester = semesters.find((s) => s.id === favoriteSemesterId);

  return (
    <div
      ref={topbarRef}
      className="sticky top-0 z-40 flex items-center gap-[14px] border-b border-border bg-background px-6 py-2.5 md:px-9"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
        <Link href="/dashboard" className="shrink-0 text-sm font-bold text-foreground">
          Dueboard
        </Link>
        {customSegments
          ? customSegments.map((segment, index) => (
              <span key={`${segment.label}-${index}`} className="flex min-w-0 items-center gap-2.5">
                <ChevronRight className="size-[13px] shrink-0 text-muted-foreground" />
                {segment.href ? (
                  <Link
                    href={segment.href}
                    className="truncate text-[13px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    {segment.label}
                  </Link>
                ) : (
                  <span className="truncate text-[13px] font-medium text-muted-foreground">{segment.label}</span>
                )}
              </span>
            ))
          : sectionLabel && (
              <>
                <ChevronRight className="size-[13px] shrink-0 text-muted-foreground" />
                <span className="truncate text-[13px] font-medium text-muted-foreground">{sectionLabel}</span>
              </>
            )}
      </div>

      {semesters.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
            >
              <CalendarIcon className="size-4" />
              {favoriteSemester?.name ?? "Select semester"}
              <ChevronDown className="size-[13px] text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {semesters.map((semester) => (
              <DropdownMenuItem key={semester.id} onSelect={() => setFavoriteSemester(semester.id)}>
                {semester.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
