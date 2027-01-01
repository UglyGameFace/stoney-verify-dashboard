import Link from "next/link";
import type { ReactNode } from "react";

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
        {data.stats.map((stat) => (
          <div key={stat.key} className="ds-stat">
            <div className="ds-mono">{stat.key}</div>
            <div className="ds-stat-value">{stat.value}</div>
            <div className="ds-stat-delta">{stat.delta}</div>
          </div>
        ))}
      </section>

      {/* messages this week — no endpoint reports message volume yet */}
      <section className="ds-home-chart ds-card" aria-label="Messages this week">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Messages this week</h3>
            <div className="ds-card-sub">Across all text channels</div>
          </div>
        </div>
        <p className="ds-empty-note">
          <strong>Not connected yet.</strong> Message activity isn&apos;t reported to the dashboard today —
          this chart lights up when the Analytics page lands in this revamp. No numbers are shown rather
          than invented ones.
        </p>
      </section>

      {/* needs you */}
      <section className="ds-home-needs ds-card ds-needs" aria-label="Needs you">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Needs you</h3>
            <div className="ds-card-sub">
              {data.needs.length ? `${data.needs.length} thing${data.needs.length === 1 ? "" : "s"} need attention` : "In the order it started hurting"}
            </div>
          </div>
        </div>
        {data.needs.length ? (
          data.needs.map((need) => (
            <div key={need.id} className="ds-need-row">
              <div className="ds-need-copy">
                <div className="ds-need-title">{need.title}</div>
                <div className="ds-need-meta">{need.meta}</div>
              </div>
              <Link href={need.href} className="ds-btn primary small">
                Open
              </Link>
            </div>
          ))
        ) : (
          <p className="ds-empty-note">
            <strong>All clear.</strong> No unclaimed tickets are waiting right now.
          </p>
        )}
        <Link href={data.needsQueueHref} className="ds-btn primary ds-needs-queue-btn">
          Open the ticket queue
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

      {/* leaderboard — leveling data has no dashboard endpoint yet */}
      <section className="ds-home-lead ds-card" aria-label="Top of the leaderboard">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Top of the leaderboard</h3>
            <div className="ds-card-sub">Leveling — message &amp; voice XP</div>
          </div>
        </div>
        <p className="ds-empty-note">
          <strong>Not connected yet.</strong> Leveling runs in the bot, but its leaderboard isn&apos;t
          reported to the dashboard today — it arrives with the Engagement page in this revamp.
        </p>
        <Link href={data.engagementHref} className="ds-btn small ds-lead-settings">
          Leveling settings
        </Link>
      </section>
    </div>
  );
}
