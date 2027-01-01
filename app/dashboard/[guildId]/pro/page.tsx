import { redirect } from "next/navigation";

// Slice 10 — the Pro marketing page is retired. Pro is dormant (no
// subscription products, no prices, gates no-op), so there is no honest
// page to keep: the truthful Pro state — including this server's link, read
// the same way this page read it — now lives in the Pro coverage section of
// Server Settings. This route redirects there so old links keep working.

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function ProPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  redirect(guildId ? `/dashboard/${encodeURIComponent(guildId)}/settings#pro-coverage` : "/servers");
}
