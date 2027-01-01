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
    # Slice 10: SetupLaunchChecklist was deleted with zero live importers
    # (the anchor-tab home it served was replaced by real pages in Slices
    # 1/7/8), so its guard entry is retired with it. The DeepLinkBridge and
    # layout guards below stay — both are still live.
    "app/layout.js": [
        "DashboardDeepLinkBridge",
        "React.createElement(DashboardDeepLinkBridge, null)",
    ],
}


def main() -> int:
    for rel, snippets in FILES.items():
        path = ROOT / rel
        if not path.exists():
            print(f"missing {rel}", file=sys.stderr)
            return 1
        text = path.read_text(encoding="utf-8")
        for snippet in snippets:
            if snippet not in text:
                print(f"{rel} missing {snippet}", file=sys.stderr)
                return 1
    print("Dashboard deep link audit passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
