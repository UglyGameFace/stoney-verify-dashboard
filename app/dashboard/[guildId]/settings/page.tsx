import Link from "next/link";
import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import {
  ArchiveIcon,
  BadgeCheckIcon,
  ChartIcon,
  ChevronRightIcon,
  GearIcon,
  PaletteIcon,
  ShieldIcon,
  SparklesIcon,
  TicketIcon,
  UsersIcon,
} from "@/components/shell/icons";
import { resolveStaffPage } from "@/lib/pageGuard";
import ServerBasicsClient from "@/components/dashboard/ServerBasicsClient";
import { readGuildConfig } from "@/lib/guildConfig";
import { featuresFromConfig } from "@/lib/serverState";
import { getGuildProLink } from "@/lib/membership";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Slice 10 — Server Settings is the consolidation home. It does NOT grow
// duplicate editors: every setting keeps exactly one owner page, and this
// page is the map to them, plus the two inventories that used to be their
// own misleading pages — the Features board (now the truthful capability
// list below, same featuresFromConfig data the old page read) and Pro
// (now an honest dormant-state section, no tiers, no prices, no checkout:
// the bot's Pro core has no SKUs and its gates are no-ops).

const SETTING_OWNERS = [
  {
    icon: ShieldIcon,
    title: "Protection",
    copy: "Anti-nuke thresholds, SpamGuard, panic mode, raid mode, honeypot, and the quarantine list.",
    href: (base: string) => `${base}/protection`,
    cta: "Open Protection",
  },
  {
    icon: BadgeCheckIcon,
    title: "Verification",
    copy: "Verification roles and rules, ID review queue, and join-gate state.",
    href: (base: string) => `${base}/verification`,
    cta: "Open Verification",
  },
  {
    icon: TicketIcon,
    title: "Tickets",
    copy: "The staff queue, plus category routing and intake forms — categories and forms are edited inside the Tickets area.",
    href: (base: string) => `${base}/tickets`,
    cta: "Open Tickets",
  },
  {
    icon: UsersIcon,
    title: "Members",
    copy: "Member search and detail, role sync, and moderation actions.",
    href: (base: string) => `${base}/members`,
    cta: "Open Members",
  },
  {
    icon: SparklesIcon,
    title: "Engagement",
    copy: "Leveling and XP, starboard, giveaways, and the economy — wired with real settings. Social alerts is still an honest planned tab until it has live data and keys.",
    href: (base: string) => `${base}/engagement`,
    cta: "Open Engagement",
  },
  {
    icon: PaletteIcon,
    title: "Design & Content",
    copy: "Welcome cards, server design, embeds, custom commands, and reaction roles.",
    href: (base: string) => `${base}/design`,
    cta: "Open Design & Content",
  },
  {
    icon: ArchiveIcon,
    title: "Backups",
    copy: "Backup list and schedule, and plan-first restore (dry run before anything is applied).",
    href: (base: string) => `${base}/backups`,
    cta: "Open Backups",
  },
  {
    icon: ChartIcon,
    title: "Analytics",
    copy: "Activity windows, heatmap, voice minutes, and CSV export — read-only reporting, no settings.",
    href: (base: string) => `${base}/stats`,
    cta: "Open Analytics",
  },
] as const;

const FEATURE_STATE = {
  on: { label: "On", tone: "on" },
  off: { label: "Off", tone: "" },
  unknown: { label: "Not readable here", tone: "warn" },
} as const;

function fmtDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { dateStyle: "medium" });
}

export default async function SettingsPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  const base = `/dashboard/${encodeURIComponent(guildId)}`;

  const [{ config }, pro] = await Promise.all([readGuildConfig(guildId), getGuildProLink(guildId)]);
  const features = featuresFromConfig(config);

  return (
    <StaffShell>
      <div className="ds-page-head">
        <div className="ds-mono">System</div>
        <h1>Server Settings</h1>
        <p>
          One home for this server&apos;s configuration. Each setting is edited on the page that owns
          it — this page is the map, the feature inventory the bot actually reports, and the honest
          state of Pro.
        </p>
      </div>

      <ServerBasicsClient />

      <section className="ds-card" aria-label="Where each setting lives" style={{ marginBottom: 16 }}>
        <div className="ds-card-head">
          <h3 className="ds-card-title">Where each setting lives</h3>
          <span className="ds-tag">One source of truth</span>
        </div>
        <ul className="ds-planned-list">
          {SETTING_OWNERS.map((owner) => {
            const Icon = owner.icon;
            return (
              <li key={owner.title}>
                <span className="ds-planned-icon">
                  <Icon size={19} />
                </span>
                <span>
                  <strong>{owner.title}</strong>
                  <span>{owner.copy}</span>
                </span>
                <Link href={owner.href(base)} className="ds-btn">
                  {owner.cta}
                  <ChevronRightIcon size={14} />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="ds-card" aria-label="Server features" style={{ marginBottom: 16 }}>
        <div className="ds-card-head">
          <h3 className="ds-card-title">Server features</h3>
          <span className="ds-tag">Read from the bot&apos;s config</span>
        </div>
        <ul className="ds-planned-list">
          {features.map((feature) => {
            const state = FEATURE_STATE[feature.state];
            return (
              <li key={feature.key}>
                <span>
                  <strong>{feature.label}</strong>
                  <span>{feature.note}</span>
                </span>
                <span className={`ds-tag ${state.tone}`}>{state.label}</span>
              </li>
            );
          })}
        </ul>
        <p className="ds-empty-note">
          This list replaced the old Features page. Anything marked “Not readable here” is switched
          from the bot&apos;s panels in Discord (<strong>/dank</strong>) — the dashboard shows only
          what it can truly read instead of guessing.
        </p>
      </section>

      <section className="ds-card" id="pro-coverage" aria-label="Pro coverage" style={{ marginBottom: 16 }}>
        <div className="ds-card-head">
          <h3 className="ds-card-title">Pro coverage</h3>
          <span className="ds-tag warn">Pro is dormant</span>
        </div>
        <p className="ds-empty-note" style={{ marginTop: 0 }}>
          {!pro.available
            ? "Coverage could not be checked just now — the membership records could not be reached, so this page will not guess. Coverage is linked and checked in Discord from the bot's Pro screen."
            : pro.linked
              ? `This server is linked to a Pro account (linked by account ${pro.linkedByUserId || "unknown"}${pro.linkedAt ? ` on ${fmtDate(pro.linkedAt)}` : ""}), exactly as the bot has it stored.`
              : "No Pro account has linked this server. Linking lives in Discord: /dank home → Setup & Server Settings → Dank Shield Pro."}
        </p>
        <p className="ds-empty-note">
          The honest state of Pro today: <strong>there are no subscription products, no prices, and
          no checkout</strong> — Pro has not launched, its gates in the bot are switched off, and
          nothing in this dashboard is held back without it. Every page here works the same with or
          without a link. When Pro really launches, this section will show the real terms — until
          then there is nothing to buy and nothing to unlock.
        </p>
      </section>

      <section className="ds-card" aria-label="Your account" style={{ marginBottom: 16 }}>
        <div className="ds-card-head">
          <h3 className="ds-card-title">Your account</h3>
          <span className="ds-tag on">Active</span>
        </div>
        <ul className="ds-planned-list">
          <li>
            <span>
              <strong>
                Signed in with Discord
                {resolution.session.discordUser?.username
                  ? ` — ${resolution.session.discordUser.username}`
                  : ""}
              </strong>
              <span>
                Access level: {resolution.session.isServerManager ? "Server manager" : "Staff"} ·
                session stays alive — no more surprise logouts.
              </span>
            </span>
          </li>
          <li>
            <span>
              <strong>Reset login</strong>
              <span>Clears this device&apos;s session if it ever gets stuck — you&apos;ll sign in again.</span>
            </span>
            <a href="/api/auth/logout" className="ds-btn">
              Reset login
            </a>
          </li>
        </ul>
      </section>

      <section className="ds-card" aria-label="Setup and account">
        <div className="ds-card-head">
          <h3 className="ds-card-title">Setup &amp; account</h3>
          <GearIcon size={18} />
        </div>
        <ul className="ds-planned-list">
          <li>
            <span>
              <strong>Setup state</strong>
              <span>Whether this server finished setup is shown on Home, next to the server&apos;s live state.</span>
            </span>
            <Link href={base} className="ds-btn">
              Open Home
              <ChevronRightIcon size={14} />
            </Link>
          </li>
          <li>
            <span>
              <strong>Your account</strong>
              <span>Your Discord session, access level, and selected server.</span>
            </span>
            <Link href="/auth-status" className="ds-btn">
              Open Account
              <ChevronRightIcon size={14} />
            </Link>
          </li>
          <li>
            <span>
              <strong>Switch server</strong>
              <span>Pick a different server to manage — selection is remembered.</span>
            </span>
            <Link href="/servers" className="ds-btn">
              Choose server
              <ChevronRightIcon size={14} />
            </Link>
          </li>
        </ul>
      </section>
    </StaffShell>
  );
}
