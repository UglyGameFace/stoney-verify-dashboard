import React from "react"
import "@/app/globals.css"
import "@/app/readability.css"
import "@/app/portal-responsive.css"
import "@/app/navigation-stability.css"
import "@/app/setup-cleanup.css"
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
// CSS state after the Slice 10 pass: ds.css is the design system. Three
// legacy files were deleted with proof (appearance.css +
// appearance-stability.css served only the retired appearance customizer;
// staff-dashboard-focus.css was scoped entirely to dead classes). The
// remaining legacy files still carry rules for live legacy-class content
// (tickets/categories/member surfaces and the auth-state gates) and are
// named, with reasons, in the Slice 10 closing audit — they retire as
// that content is rebuilt into ds classes, not before.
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
