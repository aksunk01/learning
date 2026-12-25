"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useRegisterGlobalActions } from "@/components/providers/action-wheel-provider";
import { MAIN_NAV_ITEMS } from "@/components/navigation/app-dock";

// Maps each sidebar nav href to its catalog id, so the wheel's page
// shortcuts can never drift from the sidebar's own links - MAIN_NAV_ITEMS
// is the single source of truth for both.
const NAV_SHORTCUT_IDS = {
  "/dashboard": "global:go-dashboard",
  "/courses": "global:go-courses",
  "/calendar": "global:go-calendar",
  "/assistant": "global:go-assistant",
  "/grade-calculator": "global:go-grade-calculator",
};

// Registers the global (page-independent) wheel actions once for the
// lifetime of the app. Reuses the exact same logout/theme logic as
// AppDock/ThemeToggle rather than duplicating it elsewhere.
export function GlobalWheelActions() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  const actions = React.useMemo(
    () => [
      {
        id: "global:toggle-theme",
        execute: () => setTheme(theme === "light" ? "dark" : "light"),
      },
      {
        id: "global:account",
        execute: () => router.push("/account"),
      },
      {
        id: "global:logout",
        execute: () => {
          localStorage.removeItem("access_token");
          router.push("/");
        },
      },
      ...MAIN_NAV_ITEMS.filter((item) => NAV_SHORTCUT_IDS[item.href]).map((item) => ({
        id: NAV_SHORTCUT_IDS[item.href],
        execute: () => router.push(item.href),
      })),
    ],
    [router, theme, setTheme]
  );

  useRegisterGlobalActions(actions);

  return null;
}
