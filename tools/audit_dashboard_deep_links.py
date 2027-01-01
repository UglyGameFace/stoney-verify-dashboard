#!/usr/bin/env python3
from __future__ import annotations

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]

FILES = {
    "components/dashboard/DashboardDeepLinkBridge.tsx": [
        "TAB_ALIASES",
        '"test-ticket-flow": "tickets"',
        "URLSearchParams",
        "window.location.hash",
        "activateTab",
        "hashchange",
        "popstate",
    ],
    "components/UserDashboardClient.js": ["useDashboardTab(setActiveTab)"],
    "components/tickets/TicketsWorkspace.tsx": [
        'new URLSearchParams(window.location.search).get("t")',
        'url.searchParams.set("t", id)',
    ],
}


def main() -> int:
    for rel, snippets in FILES.items():
        path = ROOT / rel
        if not path.exists():
            print(f"missing {rel}", file=sys.stderr)
            return 1
        text = path.read_text(encoding="utf-8")
        if "DashboardDeepLinkBridge" in rel and "document.querySelectorAll" in text:
            print("Deep links must not scan the whole page for buttons", file=sys.stderr)
            return 1
        for snippet in snippets:
            if snippet not in text:
                print(f"{rel} missing {snippet}", file=sys.stderr)
                return 1
    print("Dashboard deep link audit passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
