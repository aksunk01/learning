import {
  BookOpenIcon,
  ListChecksIcon,
  UploadIcon,
  CalendarPlusIcon,
  CalendarCheck,
  CalendarRange,
  PencilIcon,
  CheckIcon,
  LinkIcon,
  SunMoon,
  UserIcon,
  LogOutIcon,
  HomeIcon,
  CalendarIcon,
  Sparkles,
  CalculatorIcon,
  SparklesIcon,
} from "lucide-react";

// Static metadata for every action the wheel can show. This is the single
// source of truth for id/label/icon/defaultSlot used by both the wheel UI
// and the account settings configuration screen (which must be able to
// list actions for pages that aren't currently mounted). Live execution is
// supplied separately by each page via useWheelActions, keyed by these ids.
export const GLOBAL_PAGE_KEY = "global";

export const WHEEL_PAGE_KEYS = [
  GLOBAL_PAGE_KEY,
  "dashboard",
  "courses",
  "course-detail",
  "calendar",
  "assignment-detail",
];

export const WHEEL_PAGE_LABELS = {
  [GLOBAL_PAGE_KEY]: "Global",
  dashboard: "Dashboard",
  courses: "Courses",
  "course-detail": "Course Detail",
  calendar: "Calendar",
  "assignment-detail": "Assignment Detail",
};

// How many actions a single wheel (global + the active page's actions,
// combined) can show at once.
export const MAX_WHEEL_ACTIONS = 10;

// Entries with a defaultSlot at or below this are included in the
// out-of-the-box wheel for their page; higher ones are available to add via
// Account settings but don't show up unassigned. This mirrors the app's old
// default segment count so existing users see no change in their wheel.
const DEFAULT_CUTOFF = 4;

const CATALOG_LIST = [
  // Global actions - available on every page, same position across pages.
  { id: "global:toggle-theme", pageKey: GLOBAL_PAGE_KEY, label: "Toggle Theme", icon: SunMoon, defaultSlot: 6 },
  { id: "global:account", pageKey: GLOBAL_PAGE_KEY, label: "Account", icon: UserIcon, defaultSlot: 7 },
  { id: "global:logout", pageKey: GLOBAL_PAGE_KEY, label: "Log Out", icon: LogOutIcon, defaultSlot: 8 },
  // Page navigation shortcuts - defaultSlot is deliberately above
  // DEFAULT_CUTOFF so these aren't added by default; reachable via Account
  // settings, same as any other non-default action.
  { id: "global:go-dashboard", pageKey: GLOBAL_PAGE_KEY, label: "Dashboard", icon: HomeIcon, defaultSlot: 9 },
  { id: "global:go-courses", pageKey: GLOBAL_PAGE_KEY, label: "Courses", icon: BookOpenIcon, defaultSlot: 10 },
  { id: "global:go-calendar", pageKey: GLOBAL_PAGE_KEY, label: "Calendar", icon: CalendarIcon, defaultSlot: 11 },
  { id: "global:go-assistant", pageKey: GLOBAL_PAGE_KEY, label: "AI Assistant", icon: Sparkles, defaultSlot: 12 },
  { id: "global:go-grade-calculator", pageKey: GLOBAL_PAGE_KEY, label: "Grade Calculator", icon: CalculatorIcon, defaultSlot: 13 },

  // Dashboard
  { id: "dashboard:add-course", pageKey: "dashboard", label: "Add Course", icon: BookOpenIcon, defaultSlot: 1 },
  { id: "dashboard:add-assignment", pageKey: "dashboard", label: "Add Assignment", icon: ListChecksIcon, defaultSlot: 2 },
  { id: "dashboard:upload-document", pageKey: "dashboard", label: "Upload Document", icon: UploadIcon, defaultSlot: 3 },
  { id: "dashboard:add-event", pageKey: "dashboard", label: "Add Event", icon: CalendarPlusIcon, defaultSlot: 4 },
  { id: "dashboard:view-planner", pageKey: "dashboard", label: "View Planner", icon: ListChecksIcon, defaultSlot: 5 },

  // Courses list
  { id: "courses:add-course", pageKey: "courses", label: "Add Course", icon: BookOpenIcon, defaultSlot: 1 },
  { id: "courses:add-assignment", pageKey: "courses", label: "Add Assignment", icon: ListChecksIcon, defaultSlot: 2 },
  { id: "courses:upload-document", pageKey: "courses", label: "Upload Document", icon: UploadIcon, defaultSlot: 3 },
  { id: "courses:add-event", pageKey: "courses", label: "Add Event", icon: CalendarPlusIcon, defaultSlot: 4 },

  // Calendar
  { id: "calendar:add-event", pageKey: "calendar", label: "Add Event", icon: CalendarPlusIcon, defaultSlot: 1 },
  { id: "calendar:today", pageKey: "calendar", label: "Go to Today", icon: CalendarCheck, defaultSlot: 2 },
  { id: "calendar:add-course", pageKey: "calendar", label: "Add Course", icon: BookOpenIcon, defaultSlot: 3 },
  { id: "calendar:add-assignment", pageKey: "calendar", label: "Add Assignment", icon: ListChecksIcon, defaultSlot: 4 },
  { id: "calendar:upload-document", pageKey: "calendar", label: "Upload Document", icon: UploadIcon, defaultSlot: 5 },
  { id: "calendar:toggle-view", pageKey: "calendar", label: "Toggle Month/Week", icon: CalendarRange, defaultSlot: 6 },

  // Course detail
  { id: "course-detail:edit-course", pageKey: "course-detail", label: "Edit Course", icon: PencilIcon, defaultSlot: 1 },
  { id: "course-detail:add-assignment", pageKey: "course-detail", label: "Add Assignment", icon: ListChecksIcon, defaultSlot: 2 },
  { id: "course-detail:upload-document", pageKey: "course-detail", label: "Upload Document", icon: UploadIcon, defaultSlot: 3 },

  // Assignment detail
  { id: "assignment-detail:toggle-complete", pageKey: "assignment-detail", label: "Mark Complete", icon: CheckIcon, defaultSlot: 1 },
  { id: "assignment-detail:edit-assignment", pageKey: "assignment-detail", label: "Edit Assignment", icon: PencilIcon, defaultSlot: 2 },
  { id: "assignment-detail:link-material", pageKey: "assignment-detail", label: "Link Material", icon: LinkIcon, defaultSlot: 3 },
  { id: "assignment-detail:generate-subtasks", pageKey: "assignment-detail", label: "Generate Subtasks", icon: SparklesIcon, defaultSlot: 4 },
];

export const ACTIONS_CATALOG = Object.fromEntries(CATALOG_LIST.map((entry) => [entry.id, entry]));

export function getCatalogEntriesForPage(pageKey) {
  return CATALOG_LIST.filter((entry) => entry.pageKey === pageKey);
}

export function getCatalogEntry(id) {
  return ACTIONS_CATALOG[id];
}

// Ordered list of action ids a page's wheel shows out of the box, sorted by
// defaultSlot ascending and capped to DEFAULT_CUTOFF entries.
function computeDefaultActionIds(pageKey) {
  return getCatalogEntriesForPage(pageKey)
    .filter((entry) => entry.defaultSlot >= 1 && entry.defaultSlot <= DEFAULT_CUTOFF)
    .sort((a, b) => a.defaultSlot - b.defaultSlot)
    .map((entry) => entry.id);
}

export function computeDefaultGlobalActionIds() {
  return computeDefaultActionIds(GLOBAL_PAGE_KEY);
}

export function computeDefaultPageActionIds(pageKey) {
  return computeDefaultActionIds(pageKey);
}
