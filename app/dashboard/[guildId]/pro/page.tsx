import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate, PageHeader } from "@/components/dashboard/GuildPageShell";
import { getGuildProLink } from "@/lib/membership";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

const PRO_INCLUDES = [
  "AI Voice Safety + Live Captions",
  "Dank Design per-category styles, zone templates, and Smart Repair",
  "AntiNuke Strict Lockdown",
  "Share Router downloads",
  "Embed Studio scheduling, recurring posts, and campaigns",
];

function fmtDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { dateStyle: "medium" });
}

export default async function ProPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const pro = await getGuildProLink(guildId);

  return (
    <StaffShell>
      <PageHeader
        eyebrow="Dank Shield Pro"
        title="Pro membership"
        copy="One Pro subscription covers up to 3 servers. Coverage is linked in Discord and the bot re-checks the subscription live — this page shows this server's link exactly as the bot has it stored."
      />
      <section className="card" style={{ marginBottom: 18 }}>
        <h2 style={{ marginTop: 0 }}>
          {!pro.available
            ? "Coverage could not be checked"
            : pro.linked
              ? "✅ This server is covered by a Pro link"
              : "This server is not covered yet"}
        </h2>
        {!pro.available ? (
          <p className="muted" style={{ lineHeight: 1.6, margin: 0 }}>
            The membership records could not be reached just now, so this page will not guess. Check coverage in Discord from the bot&apos;s Pro screen.
          </p>
        ) : pro.linked ? (
          <p className="muted" style={{ lineHeight: 1.6, margin: 0 }}>
            Linked by account {pro.linkedByUserId || "unknown"}
            {pro.linkedAt ? ` on ${fmtDate(pro.linkedAt)}` : ""}. The bot verifies that account&apos;s subscription
            is still active whenever a Pro feature is used — a lapsed subscription pauses Pro features without deleting anything.
          </p>
        ) : (
          <p className="muted" style={{ lineHeight: 1.6, margin: 0 }}>
            No Pro account has linked this server. To cover it: open the bot in Discord, go to
            <strong> /dank home → Setup &amp; Server Settings → Dank Shield Pro</strong>, and link this server from a subscribed account.
          </p>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>What Pro includes</h2>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
          {PRO_INCLUDES.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="muted" style={{ marginTop: 12, lineHeight: 1.6 }}>
          Subscriptions are bought and managed through Discord — the dashboard never takes payment details.
        </p>
      </section>
    </StaffShell>
  );
}
