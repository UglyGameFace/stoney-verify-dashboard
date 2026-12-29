import { getDashboardAuthSession, type DashboardAuthSession } from "@/lib/dashboard-auth";

// Shared page guard for the per-server staff surfaces. Mirrors the guard the
// existing guild pages run inline: signed in, the URL's server must be the
// selected server, and the viewer must be staff for it.

export type StaffPageResolution =
  | { kind: "ok"; session: DashboardAuthSession }
  | { kind: "login" }
  | { kind: "mismatch"; selectedGuildId: string }
  | { kind: "forbidden" };

export async function resolveStaffPage(routeGuildId: string): Promise<StaffPageResolution> {
  let session: DashboardAuthSession | null = null;
  try {
    session = await getDashboardAuthSession();
  } catch {
    session = null;
  }
  if (!session) return { kind: "login" };
  const selectedGuildId = String(session.selectedGuildId || "").trim();
  if (!routeGuildId || selectedGuildId !== routeGuildId) return { kind: "mismatch", selectedGuildId };
  if (!session.isStaff) return { kind: "forbidden" };
  return { kind: "ok", session };
}
