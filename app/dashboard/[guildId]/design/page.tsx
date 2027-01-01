import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import PlannedPage from "@/components/shell/PlannedPage";
import { BadgeCheckIcon, PaletteIcon, SparklesIcon, UsersIcon } from "@/components/shell/icons";
import { resolveStaffPage } from "@/lib/pageGuard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function DesignPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;

  return (
    <StaffShell>
      <PlannedPage
        eyebrow="Community"
        title="Design & Content"
        intro="The server's look and self-serve systems — welcome flow, reaction roles, custom commands, and voice tools — designed in one place instead of scattered bot panels."
        items={[
          {
            icon: PaletteIcon,
            title: "Welcome flow",
            copy: "Join messages, welcome cards, and the first-run path new members see.",
          },
          {
            icon: BadgeCheckIcon,
            title: "Reaction roles",
            copy: "Role panels and reaction-to-role mappings members use to self-assign.",
          },
          {
            icon: SparklesIcon,
            title: "Custom commands",
            copy: "Server-defined commands and their responses, editable without touching the bot.",
          },
          {
            icon: UsersIcon,
            title: "Voice & transcripts",
            copy: "Temporary voice channels, ticket transcripts, and voice XP toggles.",
          },
        ]}
        todayNote={
          <>
            <strong>Today:</strong> these are managed from the bot in Discord — run <strong>/dank</strong>{" "}
            and open Server Design / Embed Studio there. The dashboard page is what&apos;s still being built.
          </>
        }
      />
    </StaffShell>
  );
}
