"use client";

import Link from "next/link";
import type { DashboardSummary } from "@/lib/dashboardSummary";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  NAV_DESTINATIONS,
  NAV_GROUPS,
  activeDestinationKey,
  dashboardBase,
  destinationByKey,
  routeGuildId,
  type NavDestination,
} from "@/components/shell/navModel";
import { PanicBanner, PanicProvider, usePanic } from "@/components/shell/PanicControl";
import {
  AlertTriangleIcon,
  ChevronRightIcon,
  MoreIcon,
  SearchIcon,
  ServersIcon,
  ShieldLeafIcon,
} from "@/components/shell/icons";

// The revamp app shell: one nav model (components/shell/navModel.ts), two
// native presentations. Desktop gets the grouped sidebar + top bar; mobile
// gets its own top bar, a persistent bottom tab bar, and a More sheet.
// Neither is a scaled copy of the other — CSS in app/ds.css switches them
// at the 1024px breakpoint.

type ShellProps = {
  children: ReactNode;
  guildId?: string;
  initialSummary?: DashboardSummary;
};

const MORE_SHEET_ORDER = ["members", "verification", "engagement", "analytics", "backups", "design", "settings"];

function clean(value: unknown): string {
  return String(value || "").trim();
}

function initials(name: string): string {
  const words = clean(name).split(/\s+/).filter(Boolean);
  if (!words.length) return "DS";
  return words.slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("");
}

export default function AppShell({ children, guildId: explicitId, initialSummary }: ShellProps) {
  const pathname = usePathname() || "/";
  const guildId = clean(explicitId) || routeGuildId(pathname);
  const [loaded, setLoaded] = useState<DashboardSummary | null>(null);
  const summary = initialSummary || (loaded?.guildId === guildId ? loaded : null);

  useEffect(() => {
    if (!guildId || initialSummary) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/dashboard/summary?guildId=${encodeURIComponent(guildId)}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && data.guildId === guildId) setLoaded(data);
      } catch {
        // A missing badge must not block a page or report a false zero.
      }
    }
    void load();
    return () => controller.abort();
  }, [guildId, initialSummary]);

  return (
    <PanicProvider key={guildId} guildId={guildId} initialPanic={summary?.panic}>
      <ShellInner guildId={guildId} initialSummary={summary}>{children}</ShellInner>
    </PanicProvider>
  );
}

function ShellInner({ children, guildId, initialSummary: summary }: ShellProps) {
  const { openDialog: openPanicDialog, panic } = usePanic();
  const pathname = usePathname() || "/";
  const base = guildId ? dashboardBase(guildId) : "";

  const [hash, setHash] = useState("");
  const serverName = summary?.server.name || "";
  const serverIcon = summary?.server.icon || "";
  const installedCount = summary?.server.installedCount ?? null;
  const [failedAvatar, setFailedAvatar] = useState("");
  const avatarUrl = summary?.avatarUrl;
  const avatarInitial = summary?.avatarInitial || "DS";
  const counts = {
    openTickets: summary?.openTickets ?? null,
    protectionAlerts: summary ? (summary.raidAlerts ?? 0) + (summary.fraudFlags ?? 0) : null,
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncHash = () => setHash(window.location.hash || "");
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [pathname]);

  useEffect(() => {
    setMoreOpen(false);
    setSearchQuery("");
    setSearchFocus(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        setSearchFocus(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) setSearchFocus(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const activeKey = useMemo(() => activeDestinationKey(pathname, hash, base), [pathname, hash, base]);
  const activeDest = activeKey ? destinationByKey(activeKey) : null;
  const activeTab = activeDest?.tab || (activeDest?.inMoreSheet ? "more" : "");

  const pillFor = (dest: NavDestination): number | null => {
    if (dest.pill === "tickets") return counts.openTickets && counts.openTickets > 0 ? counts.openTickets : null;
    if (dest.pill === "protection") return counts.protectionAlerts && counts.protectionAlerts > 0 ? counts.protectionAlerts : null;
    return null;
  };

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || !base) return [];
    return NAV_DESTINATIONS.filter((dest) => dest.label.toLowerCase().includes(query)).slice(0, 6);
  }, [searchQuery, base]);

  const moreSheetItems = useMemo(
    () =>
      MORE_SHEET_ORDER.map((key) => destinationByKey(key)).filter(
        (dest): dest is NavDestination => Boolean(dest)
      ),
    []
  );

  // The mobile tab order is its own design decision (mockup: Home /
  // Tickets / Shield / Stats / More) — it does NOT follow the sidebar's
  // destination order, which put Stats before Tickets (owner screenshot
  // 2027-01-01). Sort the tabbed destinations by the tab order, always.
  const tabDestinations = useMemo(() => {
    const order = ["home", "tickets", "shield", "stats"];
    return NAV_DESTINATIONS.filter((dest) => dest.tab).sort(
      (a, b) => order.indexOf(String(a.tab)) - order.indexOf(String(b.tab))
    );
  }, []);
  const serverSub = summary?.server.installed ? "Bot installed" : "Change server";

  const avatar = (
    <Link prefetch={false} href="/auth-status" className="ds-avatar" aria-label="Your account">
      {avatarUrl && avatarUrl !== failedAvatar
        ? <img src={avatarUrl} alt="" onError={() => setFailedAvatar(avatarUrl)} />
        : <span>{avatarInitial}</span>}
    </Link>
  );

  return (
    <div className="ds-shell">
      {/* ------------------------------------------------ desktop sidebar */}
      <aside className="ds-sidebar" aria-label="Dashboard">
        <div className="ds-brand">
          <span className="ds-brand-mark">
            <ShieldLeafIcon size={20} />
          </span>
          <span>
            <span className="ds-brand-name">Dank Shield</span>
            <span className="ds-brand-caption" style={{ display: "block" }}>Server dashboard</span>
          </span>
        </div>

        {guildId ? (
          <Link prefetch={false} href="/servers" className="ds-server-card" aria-label="Change server">
            <div
              className="ds-server-banner"
              style={serverIcon ? { backgroundImage: `linear-gradient(90deg, rgba(5,8,5,0.35), rgba(5,8,5,0.1)), url(${serverIcon})` } : undefined}
            />
            <div className="ds-server-meta">
              <div className="ds-server-name">{serverName || "Selected server"}</div>
              <div className="ds-server-sub">{serverSub}</div>
            </div>
          </Link>
        ) : (
          <Link prefetch={false} href="/servers" className="ds-server-card" aria-label="Choose a server">
            <div className="ds-server-banner" />
            <div className="ds-server-meta">
              <div className="ds-server-name">No server selected</div>
              <div className="ds-server-sub">Choose a server to begin</div>
            </div>
          </Link>
        )}

        {guildId ? (
          <nav className="ds-nav" aria-label="Dashboard navigation">
            {NAV_GROUPS.map((group) => {
              const items = NAV_DESTINATIONS.filter((dest) => dest.group === group);
              if (!items.length) return null;
              return (
                <div key={group}>
                  <div className="ds-nav-group-title">{group}</div>
                  {items.map((dest) => {
                    const Icon = dest.icon;
                    const pill = pillFor(dest);
                    return (
                      <Link prefetch={false}
                        key={dest.key}
                        href={dest.href(base)}
                        className={`ds-nav-item ${activeKey === dest.key ? "active" : ""}`}
                        aria-current={activeKey === dest.key ? "page" : undefined}
                      >
                        <Icon size={17} />
                        <span className="ds-nav-label">{dest.label}</span>
                        {pill !== null ? (
                          <span className={`ds-count-pill ${dest.pill === "tickets" ? "hot" : ""}`}>{pill}</span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        ) : (
          <nav className="ds-nav" aria-label="Dashboard navigation">
            <div>
              <div className="ds-nav-group-title">Start</div>
              <Link prefetch={false} href="/servers" className="ds-nav-item">
                <ServersIcon size={17} />
                <span className="ds-nav-label">Servers</span>
              </Link>
              <Link prefetch={false} href="/auth-status" className="ds-nav-item">
                <span className="ds-nav-label" style={{ marginLeft: 27 }}>Account</span>
              </Link>
            </div>
          </nav>
        )}

        <div className="ds-sidebar-foot">
          <Link className="ds-bot-status" href="/servers">
            {summary?.server.installed ? "Dank Shield connected" : "Check server access"}
          </Link>
          {installedCount !== null && (
            <div className="ds-bot-status-sub">{installedCount} ready server{installedCount === 1 ? "" : "s"}</div>
          )}
        </div>
      </aside>

      <div className="ds-main">
        {/* ------------------------------------------------ desktop top bar */}
        <header className="ds-topbar">
          <div className="ds-crumb">
            {serverName || "Dank Shield"} / <strong>{activeDest?.label || "Home"}</strong>
          </div>
          <div className="ds-topbar-right">
            {guildId ? (
              <div className="ds-search" ref={searchRef}>
                <label className="ds-search-box">
                  <SearchIcon size={15} />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onFocus={() => setSearchFocus(true)}
                    placeholder="Search pages…"
                    aria-label="Search dashboard pages"
                  />
                </label>
                {searchFocus && searchQuery.trim() ? (
                  <div className="ds-search-results" role="listbox" aria-label="Matching pages">
                    {searchResults.length ? (
                      searchResults.map((dest) => {
                        const Icon = dest.icon;
                        return (
                          <Link prefetch={false} key={dest.key} href={dest.href(base)} className="ds-search-result" onClick={() => setSearchFocus(false)}>
                            <Icon size={16} />
                            {dest.label}
                          </Link>
                        );
                      })
                    ) : (
                      <div className="ds-search-empty">No page matches “{searchQuery.trim()}”.</div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
            {guildId ? <button type="button" className="ds-panic-btn" onClick={openPanicDialog} disabled={!panic}>
              <AlertTriangleIcon size={15} />
              Panic mode
            </button> : null}
            {avatar}
          </div>
        </header>

        {/* ------------------------------------------------ mobile top bar */}
        <header className="ds-mobilebar">
          {guildId ? (
            <Link prefetch={false} href="/servers" className="ds-server-pill" aria-label="Change server">
              <span className="ds-server-pill-badge">{serverIcon ? <img src={serverIcon} alt="" /> : initials(serverName)}</span>
              <span>{serverName || "Selected server"}</span>
            </Link>
          ) : (
            <Link prefetch={false} href="/servers" className="ds-server-pill" aria-label="Choose a server">
              <span className="ds-server-pill-badge">?</span>
              <span>Choose a server</span>
            </Link>
          )}
          <div className="ds-mobilebar-right">
            {guildId ? <button type="button" className="ds-panic-icon-btn" onClick={openPanicDialog} disabled={!panic} aria-label="Panic mode">
              <AlertTriangleIcon size={18} />
            </button> : null}
            {avatar}
          </div>
        </header>

        <PanicBanner />
        <main className="ds-content">{children}</main>
      </div>

      {/* ------------------------------------------------ mobile tab bar */}
      {guildId ? (
        <nav className="ds-tabbar" aria-label="Dashboard">
          {tabDestinations.map((dest) => {
            const Icon = dest.icon;
            const isActive = activeTab === dest.tab;
            const badge = dest.pill === "tickets" ? counts.openTickets : null;
            return (
              <Link prefetch={false}
                key={dest.key}
                href={dest.href(base)}
                className={`ds-tab ${isActive ? "active" : ""}`}
                aria-current={isActive ? "page" : undefined}
              >
                <Icon size={20} />
                <span>{dest.tabLabel || dest.label}</span>
                {badge && badge > 0 ? <span className="ds-tab-badge">{badge}</span> : null}
              </Link>
            );
          })}
          <button
            type="button"
            className={`ds-tab ${activeTab === "more" || moreOpen ? "active" : ""}`}
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
          >
            <MoreIcon size={20} />
            <span>More</span>
          </button>
        </nav>
      ) : (
        <nav className="ds-tabbar" aria-label="Dashboard">
          {tabDestinations.map((dest) => {
            const Icon = dest.icon;
            const isActive = dest.tab === "home";
            return (
              <Link prefetch={false} key={dest.key} href="/" className={`ds-tab ${isActive ? "active" : ""}`} aria-current={isActive ? "page" : undefined}>
                <Icon size={20} />
                <span>{dest.tabLabel || dest.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className={`ds-tab ${moreOpen ? "active" : ""}`}
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
          >
            <MoreIcon size={20} />
            <span>More</span>
          </button>
        </nav>
      )}

      {/* ------------------------------------------------ more sheet */}
      <div className={`ds-sheet-scrim ${moreOpen ? "open" : ""}`} onClick={() => setMoreOpen(false)} aria-hidden="true" />
      <div className={`ds-sheet ${moreOpen ? "open" : ""}`} role="dialog" aria-modal="true" aria-label="More pages" aria-hidden={!moreOpen}>
        <div className="ds-sheet-handle" />
        {!guildId ? (
          <>
            {moreSheetItems.map((dest) => {
              const Icon = dest.icon;
              return (
                <Link prefetch={false} key={dest.key} href="/" className="ds-sheet-item" onClick={() => setMoreOpen(false)} tabIndex={moreOpen ? 0 : -1}>
                  <Icon size={19} />
                  {dest.label}
                  <span className="ds-sheet-chevron">
                    <ChevronRightIcon size={15} />
                  </span>
                </Link>
              );
            })}
            <Link prefetch={false} href="/servers" className="ds-sheet-item" onClick={() => setMoreOpen(false)} tabIndex={moreOpen ? 0 : -1}>
              <ServersIcon size={19} />
              Servers
              <span className="ds-sheet-chevron">
                <ChevronRightIcon size={15} />
              </span>
            </Link>
            <Link prefetch={false} href="/auth-status" className="ds-sheet-item" onClick={() => setMoreOpen(false)} tabIndex={moreOpen ? 0 : -1}>
              <span style={{ width: 19, textAlign: "center", fontWeight: 700 }}>{avatarInitial}</span>
              Account
              <span className="ds-sheet-chevron">
                <ChevronRightIcon size={15} />
              </span>
            </Link>
          </>
        ) : null}
        {guildId
          ? moreSheetItems.map((dest) => {
              const Icon = dest.icon;
              return (
                <Link prefetch={false} key={dest.key} href={dest.href(base)} className="ds-sheet-item" onClick={() => setMoreOpen(false)} tabIndex={moreOpen ? 0 : -1}>
                  <Icon size={19} />
                  {dest.label}
                  <span className="ds-sheet-chevron">
                    <ChevronRightIcon size={15} />
                  </span>
                </Link>
              );
            })
          : null}
        <button type="button" className="ds-sheet-item close-row" onClick={() => setMoreOpen(false)} tabIndex={moreOpen ? 0 : -1}>
          Close ✕
        </button>
      </div>

    </div>
  );
}
