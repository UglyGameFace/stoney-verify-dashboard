import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { ChevronRightIcon } from "@/components/shell/icons";

// Designed empty state for revamp destinations whose pages are approved in
// the mockup but land in a later build slice. Honest by construction: it
// says what the finished page will hold, and where the working controls
// live today (the bot in Discord), instead of faking a surface.

export type PlannedItem = {
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  title: string;
  copy: string;
};

export type PlannedLink = {
  label: string;
  href: string;
};

export default function PlannedPage({
  eyebrow,
  title,
  intro,
  items,
  todayNote,
  links,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  items: PlannedItem[];
  todayNote: ReactNode;
  links?: PlannedLink[];
}) {
  return (
    <>
      <div className="ds-page-head">
        <div className="ds-mono">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
      <section className="ds-card" aria-label={`${title} status`}>
        <div className="ds-card-head">
          <h3 className="ds-card-title">Designed and approved — wiring lands in a later slice</h3>
          <span className="ds-tag">In this revamp</span>
        </div>
        <ul className="ds-planned-list">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title}>
                <span className="ds-planned-icon">
                  <Icon size={19} />
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <span>{item.copy}</span>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="ds-empty-note">{todayNote}</p>
        {links?.length ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            {links.map((link) => (
              <Link key={link.href} href={link.href} className="ds-btn">
                {link.label}
                <ChevronRightIcon size={14} />
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    </>
  );
}
