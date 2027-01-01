import React from "react"
import "@/app/globals.css"
import "@/app/readability.css"
import "@/app/portal-responsive.css"
import "@/app/appearance.css"
import "@/app/appearance-stability.css"
import "@/app/navigation-stability.css"
import "@/app/setup-cleanup.css"
import "@/app/staff-dashboard-focus.css"
import "@/app/auth-state.css"
import "@/app/command-center-v2.css"
import "@/app/tablet-landscape-fix.css"
import "@/app/landscape-auth-rescue.css"
import "@/app/ds.css"
import DashboardDeepLinkBridge from "@/components/dashboard/DashboardDeepLinkBridge"
import { env } from "@/lib/env"

export const metadata = { title: env.appName, description: "Discord moderation and ticketing dashboard" }

// Slice 10 — the root layout no longer mounts any competing chrome: the
// legacy GlobalDashboardNav bottom bar, the per-user QuickAppearanceDock,
// and the AppearanceHydrator are removed. Every route renders inside the
// revamp AppShell (one nav system per form factor, one designed theme).
// The legacy CSS imports stay for now — page content rebuilt in earlier
// slices still uses their base classes; Slice 10's CSS pass retires the
// files that nothing live needs any more.
export default function RootLayout({ children }) {
  return React.createElement(
    "html",
    { lang: "en", suppressHydrationWarning: true },
    React.createElement(
      "body",
      null,
      React.createElement("link", { rel: "preconnect", href: "https://fonts.googleapis.com" }),
      React.createElement("link", { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" }),
      React.createElement("link", {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700;800&family=IBM+Plex+Mono:wght@500;600&family=Outfit:wght@400;500;600;700&display=swap",
      }),
      React.createElement(DashboardDeepLinkBridge, null),
      children
    )
  )
}
