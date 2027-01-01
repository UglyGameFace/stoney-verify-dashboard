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
import AppearanceHydrator from "@/components/dashboard/AppearanceHydrator"
import QuickAppearanceDock from "@/components/dashboard/QuickAppearanceDock"
import DashboardDeepLinkBridge from "@/components/dashboard/DashboardDeepLinkBridge"
import GlobalDashboardNav from "@/components/GlobalDashboardNav"
import { env } from "@/lib/env"

export const metadata = { title: env.appName, description: "Discord moderation and ticketing dashboard" }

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
      React.createElement(AppearanceHydrator, null),
      React.createElement(DashboardDeepLinkBridge, null),
      children,
      React.createElement(GlobalDashboardNav, null),
      React.createElement(QuickAppearanceDock, null)
    )
  )
}
