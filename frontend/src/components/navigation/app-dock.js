"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid,
  BookOpenIcon,
  CalendarIcon,
  Sparkles,
  LogOutIcon,
  UserIcon,
  CalculatorIcon,
  PlusIcon,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { ActionWheel } from "@/components/action-wheel/action-wheel";
import { useWheelActivationShortcut } from "@/components/action-wheel/use-wheel-activation-shortcut";
import { useActionWheelPreferences } from "@/components/providers/action-wheel-preferences-provider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const MAIN_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutGrid, match: (p) => p === "/dashboard" },
  { href: "/courses", label: "Courses", icon: BookOpenIcon, match: (p) => p === "/courses" || p.startsWith("/courses/") },
  { href: "/calendar", label: "Calendar", icon: CalendarIcon, match: (p) => p === "/calendar" },
  { href: "/assistant", label: "AI Assistant", icon: Sparkles, match: (p) => p === "/assistant" },
  { href: "/grade-calculator", label: "Grade Calculator", icon: CalculatorIcon, match: (p) => p === "/grade-calculator" },
];

const ACCOUNT_ITEM = { href: "/account", label: "Account", icon: UserIcon, match: (p) => p === "/account" };

const NAV_ITEMS = [...MAIN_NAV_ITEMS, ACCOUNT_ITEM];

export function BrandMark({ className = "" }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <path
        d="M11.6667 10L14.1667 12.5L18.3333 7.5M3.33333 4.16667H8.33333C9.88043 4.16667 11.3642 4.78125 12.4581 5.87521C13.5521 6.96917 14.1667 8.4529 14.1667 10C14.1667 11.5471 13.5521 13.0308 12.4581 14.1248C11.3642 15.2188 9.88043 15.8333 8.33333 15.8333H3.33333V4.16667Z"
        stroke="currentColor"
        strokeWidth="1.41667"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DockIcon({ href, label, icon: Icon, active, onClick, ariaHasPopup, ariaExpanded, triggerRef, onPointerEnter, onPointerLeave, onPointerDown }) {
  const className = `flex items-center justify-center rounded-[9px] p-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
    active
      ? "bg-secondary text-secondary-foreground"
      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
  }`;
  const inner = <Icon className="size-5 shrink-0" />;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {href ? (
          <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} className={className}>
            {inner}
          </Link>
        ) : (
          <button
            ref={triggerRef}
            type="button"
            aria-label={label}
            aria-haspopup={ariaHasPopup}
            aria-expanded={ariaExpanded}
            onClick={onClick}
            onPointerDown={onPointerDown}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            className={className}
          >
            {inner}
          </button>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

export function AppDock() {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = () => {
    localStorage.removeItem("access_token");
    router.push("/");
  };

  const { preferences } = useActionWheelPreferences();
  const [wheelOpen, setWheelOpen] = useState(false);
  const [openedVia, setOpenedVia] = useState("pointer");
  const desktopTriggerRef = useRef(null);
  const mobileTriggerRef = useRef(null);
  const anchorRef = useRef(null);
  const closeTimeoutRef = useRef(null);

  const openWheel = useCallback((via, anchorEl) => {
    clearTimeout(closeTimeoutRef.current);
    anchorRef.current = anchorEl;
    setOpenedVia(via);
    setWheelOpen(true);
  }, []);

  const scheduleClose = useCallback(() => {
    clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = setTimeout(() => setWheelOpen(false), 200);
  }, []);

  const cancelScheduledClose = useCallback(() => {
    clearTimeout(closeTimeoutRef.current);
  }, []);

  const closeWheel = useCallback(() => {
    clearTimeout(closeTimeoutRef.current);
    setWheelOpen(false);
  }, []);

  const handleTriggerClick = () => {
    if (wheelOpen) {
      closeWheel();
      return;
    }
    const anchorEl = window.innerWidth < 768 ? mobileTriggerRef.current : desktopTriggerRef.current;
    openWheel("click", anchorEl);
  };

  const handleTriggerMouseEnter = (triggerEl) => {
    if (preferences.activation !== "hover") return;
    openWheel("hover", triggerEl);
  };

  const handleTriggerMouseLeave = () => {
    if (preferences.activation !== "hover" || openedVia !== "hover") return;
    scheduleClose();
  };

  const handleWheelPointerEnter = () => {
    if (openedVia === "hover") cancelScheduledClose();
  };

  const handleWheelPointerLeave = () => {
    if (openedVia === "hover") scheduleClose();
  };

  useWheelActivationShortcut(
    preferences.shortcut,
    useCallback(() => {
      if (wheelOpen) {
        closeWheel();
        return;
      }
      const anchorEl = window.innerWidth < 768 ? mobileTriggerRef.current : desktopTriggerRef.current;
      openWheel("keyboard", anchorEl);
    }, [wheelOpen, closeWheel, openWheel])
  );

  const isFullScreenViewer = /^\/courses\/[^/]+\/materials\/[^/]+$/.test(pathname);

  if (pathname === "/" || pathname === "/login" || isFullScreenViewer) {
    return null;
  }

  return (
    <>
      {/* Desktop icon rail - static, full viewport height, visible only at md and larger */}
      <nav
        aria-label="Primary navigation"
        className="sticky top-0 hidden h-screen w-[68px] shrink-0 flex-col items-center gap-[13px] border-r border-sidebar-border bg-sidebar px-3 py-4 md:flex"
      >
        <Link
          href="/dashboard"
          aria-label="Dueboard home"
          className="flex items-center justify-center rounded-[11px] bg-sidebar-primary p-[9px] text-sidebar-primary-foreground"
        >
          <BrandMark className="size-5" />
        </Link>

        <div className="h-[6px] w-px shrink-0 bg-sidebar" aria-hidden="true" />

        <div className="flex flex-col items-center gap-[13px]">
          {MAIN_NAV_ITEMS.map(({ href, label, icon, match }) => (
            <DockIcon key={href} href={href} label={label} icon={icon} active={match(pathname)} />
          ))}
        </div>

        <div className="flex-1" aria-hidden="true" />

        <div className="flex flex-col items-center gap-[13px]">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                ref={desktopTriggerRef}
                type="button"
                aria-label="Quick actions"
                aria-haspopup="true"
                aria-expanded={wheelOpen}
                onClick={handleTriggerClick}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseEnter={() => handleTriggerMouseEnter(desktopTriggerRef.current)}
                onMouseLeave={handleTriggerMouseLeave}
                className="flex items-center justify-center rounded-[11px] bg-sidebar-primary p-[10px] text-sidebar-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <PlusIcon className="size-5 shrink-0" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Quick actions</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Account"
                    className="flex items-center justify-center rounded-[10px] bg-muted p-[10px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <UserIcon className="size-[19px] shrink-0" />
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="right">Account</TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="right" align="end">
              <DropdownMenuItem asChild>
                <Link href={ACCOUNT_ITEM.href}>Account settings</Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={handleLogout}>
                <LogOutIcon /> Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>

      {/* Mobile dock - static bottom bar, visible only below md */}
      <div
        className="fixed left-1/2 z-50 flex -translate-x-1/2 flex-row items-center gap-2 rounded-lg border border-border bg-background p-2 shadow-lg max-w-[calc(100vw-2rem)] md:hidden"
        style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={`rounded-md p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                active
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              }`}
            >
              <Icon className="h-5 w-5" />
            </Link>
          );
        })}

        <button
          ref={mobileTriggerRef}
          type="button"
          aria-label="Quick actions"
          aria-haspopup="true"
          aria-expanded={wheelOpen}
          onClick={handleTriggerClick}
          onPointerDown={(e) => e.stopPropagation()}
          className={`rounded-md p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
            wheelOpen
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          }`}
        >
          <PlusIcon className="h-5 w-5" />
        </button>

        <button
          aria-label="Log out"
          onClick={handleLogout}
          className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <LogOutIcon className="h-5 w-5" />
        </button>
      </div>

      <ActionWheel
        open={wheelOpen}
        openedVia={openedVia === "keyboard" ? "keyboard" : "pointer"}
        anchorRef={anchorRef}
        onClose={closeWheel}
        onActionExecuted={closeWheel}
        onPointerEnter={handleWheelPointerEnter}
        onPointerLeave={handleWheelPointerLeave}
      />
    </>
  );
}
