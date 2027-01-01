import Link from "next/link";
import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate, PageHeader } from "@/components/dashboard/GuildPageShell";
import { readGuildConfig } from "@/lib/guildConfig";
import { featuresFromConfig } from "@/lib/serverState";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

const STATE_LABEL = { on: "✅ On", off: "⚪ Off", unknown: "❔ Not set here" } as const;

export default async function FeaturesPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const { config } = await readGuildConfig(guildId);
  const features = featuresFromConfig(config);
  const base = `/dashboard/${encodeURIComponent(guildId)}`;

  return (
    <StaffShell>
      <PageHeader
        eyebrow="Features"
        title="Server features"
        copy="The honest state of the extras for this server, read from the bot's own config. Anything the dashboard cannot truly read is marked as such instead of guessed — most extras are switched from the bot's panels in Discord."
      />
      <div style={{ display: "grid", gap: 14 }}>
        {features.map((feature) => (
          <section key={feature.key} className="card">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2 style={{ margin: 0, fontSize: 19 }}>{feature.label}</h2>
                <p className="muted" style={{ marginTop: 8, lineHeight: 1.55 }}>{feature.note}</p>
              </div>
              <div style={{ fontWeight: 800 }}>{STATE_LABEL[feature.state]}</div>
            </div>
          </section>
        ))}
      </div>
      <p className="muted" style={{ marginTop: 16 }}>
        Looking for channel names and fonts? They live in the bot&apos;s Design tools in Discord — see <Link href={`${base}/design`}>Design &amp; Content</Link> for where they are managed.
      </p>
    </StaffShell>
  );
}
