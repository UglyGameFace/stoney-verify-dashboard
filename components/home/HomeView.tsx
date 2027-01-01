import Link from "next/link";
import type { ReactNode } from "react";
import HomeLeaderboardCard from "./HomeLeaderboardCard";
import HomeMembersStat from "./HomeMembersStat";
import HomeOnlineStat from "./HomeOnlineStat";
import HomeMessagesCard from "./HomeMessagesCard";

// The revamped Home (guild overview), built to the approved mockup.
// Desktop order: hero → stats → messages + needs-you → protection +
// leaderboard. Mobile order (CSS grid areas in app/ds.css): needs-you →
// stats → protection → messages → leaderboard, hero hidden — except
// when the queue is clear, when the calm queue line goes last on
// mobile (see .ds-home-queue-clear in app/ds.css). Every number
// here is real data passed in by the page; anything the dashboard cannot
// read yet renders the designed empty state instead of an invented figure.

export type HomeStat = {
  key: string;
  value: string;
  delta: ReactNode;
  /** When set, the whole stat card links here (Slice 7: Members). */
  href?: string;
};

export type HomeNeed = {
  id: string;
  title: string;
  meta: string;
  href: string;
};

export type HomeProtectionRow = {
  name: string;
  note?: string;
  tagLabel: string;
  tagTone: "on" | "warn" | "bad" | "ghost";
  extraOnMobile?: boolean;
};

export type HomeData = {
  serverName: string;
  headline: string;
  heroTagLabel: string;
  heroTagTone: "on" | "warn" | "ghost";
  heroLine: string;
  stats: HomeStat[];
  /** Members stat is rendered by HomeMembersStat (live bot snapshot). */
  membersHref: string;
  membersDelta: string;
  /** Online-now stat is rendered by HomeOnlineStat (same snapshot). */
  onlineHref: string;
  needs: HomeNeed[];
  ticketTotal: number | null;
  needsQueueHref: string;
  protectionRows: HomeProtectionRow[];
  protectionHref: string;
  engagementHref: string;
};

function Tag({ tone, children }: { tone: "on" | "warn" | "bad" | "ghost"; children: ReactNode }) {
  return <span className={`ds-tag ${tone === "ghost" ? "" : tone}`}>{children}</span>;
}

export default function HomeView({ data }: { data: HomeData }) {
  return (
    <div className="ds-home">
      {/* hero — desktop only (the phone layout leads with Needs you) */}
      <section className="ds-home-hero ds-hero" aria-label="Server status">
        <div className="ds-hero-inner">
          <Tag tone={data.heroTagTone}>{data.heroTagLabel}</Tag>
          <h2>{data.headline}</h2>
          <p>{data.heroLine}</p>
        </div>
      </section>

      {/* stats — Members leads, loaded client-side from the bot's
          members_snapshot (the Members tab's source), never the
          guild_members mirror count */}
      <section className="ds-home-stats ds-stats" aria-label="Server numbers">
        <HomeMembersStat href={data.membersHref} delta={data.membersDelta} />
        <HomeOnlineStat href={data.onlineHref} />
        {data.stats.map((stat) => {
          const body = (
            <>
              <div className="ds-mono">{stat.key}</div>
              <div className="ds-stat-value">{stat.value}</div>
              <div className="ds-stat-delta">{stat.delta}</div>
            </>
          );
          return stat.href ? (
            <Link key={stat.key} href={stat.href} className="ds-stat ds-stat-link">
              {body}
            </Link>
          ) : (
            <div key={stat.key} className="ds-stat">
              {body}
            </div>
          );
        })}
      </section>

      {/* messages this week — wired to the real analytics snapshot in
          Slice 4 (the endpoint landed with Analytics in Slice 3); the
          card loads client-side so Home never waits on the bot */}
      <HomeMessagesCard />

      {/* needs you — the titled box only exists when there is actually
          something waiting. A clear (or unreadable) queue collapses to
          one calm line with a plain link: no card, no primary button,
          and CSS moves it last on mobile instead of leading with it. */}
      {data.ticketTotal !== null && data.ticketTotal > 0 ? (
        <section className="ds-home-needs ds-card ds-needs" aria-label="Needs you">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">Needs you</h3>
              <div className="ds-card-sub">
                {data.ticketTotal > data.needs.length ? `Showing ${data.needs.length} of ` : ""}
                {data.ticketTotal} active ticket{data.ticketTotal === 1 ? "" : "s"}
              </div>
            </div>
          </div>
          {data.needs.map((need) => (
            <div key={need.id} className="ds-need-row">
              <div className="ds-need-copy">
                <div className="ds-need-title">{need.title}</div>
                <div className="ds-need-meta">{need.meta}</div>
              </div>
              <Link prefetch={false} href={need.href} aria-label={`Open ${need.title}`} className="ds-btn primary small">
                Open
              </Link>
            </div>
          ))}
          <Link href={data.needsQueueHref} className="ds-btn primary ds-needs-queue-btn">
            View ticket queue
          </Link>
        </section>
      ) : (
        <section className="ds-home-needs ds-home-queue-clear" aria-label="Ticket queue">
          <p className="ds-empty-note">
            {data.ticketTotal === null
              ? "Couldn’t load tickets just now. "
              : "Queue clear — no open tickets. "}
            <Link href={data.needsQueueHref}>View ticket queue</Link>
          </p>
        </section>
      )}

      {/* protection right now */}
      <section className="ds-home-prot ds-card" aria-label="Protection right now">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Protection right now</h3>
            <div className="ds-card-sub">Full controls live on the Protection page</div>
          </div>
        </div>
        {data.protectionRows.map((row) => (
          <div key={row.name} className={`ds-prot-row ${row.extraOnMobile ? "extra" : ""}`}>
            <div>
              <div className="ds-prot-name">{row.name}</div>
              {row.note ? <div className="ds-prot-note">{row.note}</div> : null}
            </div>
            <Tag tone={row.tagTone}>{row.tagLabel}</Tag>
          </div>
        ))}
        <Link href={data.protectionHref} className="ds-btn ds-needs-queue-btn">
          Open Protection
        </Link>
      </section>

      {/* leaderboard — wired to the real leveling snapshot in Slice 4
          (leveling_snapshot command), loaded client-side like the
          messages card so Home never waits on the bot */}
      <HomeLeaderboardCard engagementHref={data.engagementHref} />
    </div>
  );
}
