import type { MembersSnapshot } from "@/lib/membersLive";

// One shared members_snapshot fetch for Home's live stat tiles
// (Members + Online now). Both tiles read the same snapshot; without
// this dedupe each tile would queue its own bot command and Home
// would pay the queue round trip twice per load. The promise is
// cached only while in flight / after success within the page's
// lifetime — a failure clears it so a later mount can retry.

let cached: Promise<MembersSnapshot | null> | null = null;

export function loadHomeSnapshot(): Promise<MembersSnapshot | null> {
  if (cached) return cached;
  cached = (async () => {
    try {
      const res = await fetch("/api/dashboard/members?page=1&page_size=1", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        snapshot?: MembersSnapshot;
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot || json.snapshot.status !== "ok") {
        cached = null;
        return null;
      }
      return json.snapshot;
    } catch {
      cached = null;
      return null;
    }
  })();
  return cached;
}
