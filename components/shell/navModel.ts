import type { ComponentType } from "react";
import {
  ArchiveIcon,
  BadgeCheckIcon,
  ChartIcon,
  GearIcon,
  HomeIcon,
  PaletteIcon,
  ShieldIcon,
  SparklesIcon,
  TicketIcon,
  UsersIcon,
} from "@/components/shell/icons";

// One nav model for the revamp shell. The desktop sidebar and the mobile
// tab bar + More sheet are two presentations of THIS list — same
// destinations, same order, same counts; only the shape changes.

export type NavIcon = ComponentType<{ size?: number; strokeWidth?: number }>;

export type NavDestination = {
  key: string;
  label: string;
  group: "Overview" | "Moderation" | "Community" | "System";
  icon: NavIcon;
  href: (base: string) => string;
  /** Which mobile tab represents this destination, if any. */
  tab?: "home" | "tickets" | "shield" | "stats";
  /** Label inside the mobile tab bar (the design shortens two of them). */
  tabLabel?: string;
  /** Listed in the mobile More sheet. */
  inMoreSheet?: boolean;
  /** Live count pill source, when the shell has real data for it. */
  pill?: "tickets" | "protection";
};

export const NAV_GROUPS = ["Overview", "Moderation", "Community", "System"] as const;

export const NAV_DESTINATIONS: NavDestination[] = [
  {
    key: "home",
    label: "Home",
    group: "Overview",
    icon: HomeIcon,
    href: (base) => base,
    tab: "home",
    tabLabel: "Home",
  },
  {
    key: "analytics",
    label: "Analytics",
    group: "Overview",
    icon: ChartIcon,
    href: (base) => `${base}/stats`,
    tab: "stats",
    tabLabel: "Stats",
    inMoreSheet: true,
  },
  {
    key: "protection",
    label: "Protection",
    group: "Moderation",
    icon: ShieldIcon,
    href: (base) => `${base}/protection`,
    tab: "shield",
    tabLabel: "Shield",
    pill: "protection",
  },
  {
    key: "verification",
    label: "Verification",
    group: "Moderation",
    icon: BadgeCheckIcon,
    href: (base) => `${base}/verification`,
    inMoreSheet: true,
  },
  {
    key: "members",
    label: "Members",
    group: "Moderation",
    icon: UsersIcon,
    href: (base) => `${base}/members`,
    inMoreSheet: true,
  },
  {
    key: "tickets",
    label: "Tickets",
    group: "Community",
    icon: TicketIcon,
    href: (base) => `${base}/tickets`,
    tab: "tickets",
    tabLabel: "Tickets",
    pill: "tickets",
  },
  {
    key: "engagement",
    label: "Engagement",
    group: "Community",
    icon: SparklesIcon,
    href: (base) => `${base}/engagement`,
    inMoreSheet: true,
  },
  {
    key: "design",
    label: "Design & Content",
    group: "Community",
    icon: PaletteIcon,
    href: (base) => `${base}/design`,
    inMoreSheet: true,
  },
  {
    key: "backups",
    label: "Backups",
    group: "System",
    icon: ArchiveIcon,
    href: (base) => `${base}/backups`,
    inMoreSheet: true,
  },
  {
    key: "settings",
    label: "Server Settings",
    group: "System",
    icon: GearIcon,
    href: (base) => `${base}/settings`,
    inMoreSheet: true,
  },
];

export function dashboardBase(guildId: string): string {
  return `/dashboard/${encodeURIComponent(guildId)}`;
}

export function routeGuildId(pathname: string): string {
  const match = String(pathname || "").match(/^\/dashboard\/([^/?#]+)/);
  if (!match?.[1]) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** Which destination is active for a pathname. (The hash argument is kept
 *  for call-site compatibility; no destination is hash-routed any more —
 *  Slice 7 gave Members its own page and Slice 8 made Tickets a real
 *  workspace route.) */
export function activeDestinationKey(pathname: string, hash: string, base: string): string {
  const path = String(pathname || "");
  if (!base) return "";
  if (path === base) return "home";
  if (path === `${base}/stats`) return "analytics";
  if (path.startsWith(`${base}/protection`)) return "protection";
  if (path.startsWith(`${base}/verification`)) return "verification";
  if (path.startsWith(`${base}/members`)) return "members";
  if (path === `${base}/tickets` || path.startsWith(`${base}/tickets/`)) return "tickets";
  if (path.startsWith("/tickets/")) return "tickets";
  if (path.startsWith(`${base}/categories`) || path.startsWith(`${base}/forms`)) return "tickets";
  if (path.startsWith(`${base}/engagement`)) return "engagement";
  if (path.startsWith(`${base}/design`)) return "design";
  if (path.startsWith(`${base}/backups`)) return "backups";
  if (path.startsWith(`${base}/settings`)) return "settings";
  return "";
}

export function destinationByKey(key: string): NavDestination | null {
  return NAV_DESTINATIONS.find((item) => item.key === key) || null;
}
