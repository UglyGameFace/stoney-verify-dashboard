import { redirect } from "next/navigation";

// Slice 10 — the read-only Features board is retired. Its inventory (the
// same featuresFromConfig data, same honesty rules) now lives on Server
// Settings, the consolidation home. This route redirects there so old
// links keep working.

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function FeaturesPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  redirect(guildId ? `/dashboard/${encodeURIComponent(guildId)}/settings` : "/servers");
}
