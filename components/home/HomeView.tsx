import Link from "next/link";
import type { ReactNode } from "react";
import HomeLeaderboardCard from "./HomeLeaderboardCard";
import HomeMessagesCard from "./HomeMessagesCard";

// The revamped Home (guild overview), built to the approved mockup.
// Desktop order: hero → stats → messages + needs-you → protection +
// leaderboard. Mobile order (CSS grid areas in app/ds.css): needs-you →
// stats → protection → messages → leaderboard, hero hidden. Every number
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

      {/* stats */}
      <section className="ds-home-stats ds-stats" aria-label="Server numbers">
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

      {/* needs you */}
      <section className="ds-home-needs ds-card ds-needs" aria-label="Needs you">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Needs you</h3>
            {data.ticketTotal !== null && data.ticketTotal > 0 ? (
              <div className="ds-card-sub">
                {data.ticketTotal > data.needs.length ? `Showing ${data.needs.length} of ` : ""}
                {data.ticketTotal} active ticket{data.ticketTotal === 1 ? "" : "s"}
              </div>
            ) : null}
          </div>
        </div>
        {data.needs.length ? (
          data.needs.map((need) => (
            <div key={need.id} className="ds-need-row">
              <div className="ds-need-copy">
                <div className="ds-need-title">{need.title}</div>
                <div className="ds-need-meta">{need.meta}</div>
              </div>
              <Link prefetch={false} href={need.href} aria-label={`Open ${need.title}`} className="ds-btn primary small">
                Open
              </Link>
            </div>
          ))
        ) : (
          <p className="ds-empty-note">
            {data.ticketTotal === null ? "Couldn’t load tickets. Check the queue." : "No open tickets."}
          </p>
        )}
        <Link href={data.needsQueueHref} className="ds-btn primary ds-needs-queue-btn">
          View ticket queue
        </Link>
      </section>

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
