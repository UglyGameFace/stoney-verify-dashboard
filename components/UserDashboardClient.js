// components/UserDashboardClient.js
"use client";

import { useEffect, useRef, useState } from "react";

import { FALLBACK_CATEGORIES } from "@/lib/memberTickets";
import useDashboardTab from "@/components/dashboard/DashboardDeepLinkBridge";
import { MemberShell, MemberTickets, isCurrent, waitForMemberTicket } from "@/components/tickets/MemberSupport";

const USER_TABS = ["home", "tickets", "account"];

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function safeObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function safeCount(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function safeText(value, fallback = "—") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function formatTime(value) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return "—";
  }
}

function normalizeStatus(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeLabel(value) {
  return String(value || "").trim().toLowerCase();
}

function getVisibleCategories(categories) {
  const rows = safeArray(categories).filter((item) => item && item.name);
  return rows.length ? rows : FALLBACK_CATEGORIES;
}

function getVerificationState(member, verificationFlags = [], viewer = {}) {
  const viewerVerification = String(viewer?.verification_label || "").trim();

  if (member?.has_staff_role) return { label: "Staff", tone: "low" };
  if (member?.has_verified_role) return { label: "Verified", tone: "low" };
  if (member?.has_unverified) return { label: "Pending Verification", tone: "medium" };

  if (viewerVerification) {
    const normalized = normalizeLabel(viewerVerification);

    if (normalized.includes("staff")) return { label: "Staff", tone: "low" };
    if (normalized.includes("unverified")) return { label: "Pending Verification", tone: "medium" };
    if (normalized.includes("verified")) return { label: "Verified", tone: "low" };
    if (normalized.includes("pending")) {
      return { label: "Pending Verification", tone: "medium" };
    }
    if (normalized.includes("review")) return { label: "Needs Review", tone: "danger" };
    if (normalized.includes("not synced")) return { label: "Not Synced Yet", tone: "warn" };

    return { label: viewerVerification, tone: "warn" };
  }

  if (safeArray(verificationFlags).some((f) => Boolean(f?.flagged))) {
    return { label: "Needs Review", tone: "danger" };
  }

  return { label: "Not Synced Yet", tone: "warn" };
}

function getAccessLabel(member, viewer = {}) {
  if (member?.has_staff_role) return "Staff";
  if (member?.has_verified_role) return "Verified";
  if (member?.has_unverified) return "Limited";

  const viewerAccess = String(viewer?.access_label || "").trim();
  if (viewerAccess) {
    const normalized = normalizeLabel(viewerAccess);
    if (normalized.includes("staff")) return "Staff";
    if (normalized.includes("unverified")) return "Limited";
    if (normalized.includes("verified")) return "Verified";
    if (normalized.includes("limited")) return "Limited";
    if (normalized.includes("not synced")) return "Not Synced Yet";
    return viewerAccess;
  }

  return "Not Synced Yet";
}

function getRoleSummary(member, viewer = {}) {
  const names = Array.isArray(member?.role_names)
    ? member.role_names
    : Array.isArray(viewer?.role_names)
      ? viewer.role_names
      : [];
  return names.filter(Boolean).slice(0, 16);
}

function getDisplayName(viewer, member) {
  return (
    member?.display_name ||
    member?.global_name ||
    viewer?.display_name ||
    viewer?.global_name ||
    viewer?.username ||
    "Member"
  );
}

function getUsername(viewer, member) {
  return member?.username || viewer?.username || "Unknown";
}

function getMemberAvatarUrl(viewer, member) {
  const candidates = [
    member?.avatar_url,
    viewer?.avatar_url,
    viewer?.avatar,
    viewer?.image,
    viewer?.picture,
  ];

  for (const candidate of candidates) {
    const value = String(candidate || "").trim();
    if (value) return value;
  }

  return "";
}

function buildDiscordChannelUrl(ticket, initialData) {
  const guildId =
    initialData?.guildId ||
    initialData?.viewer?.guild_id ||
    initialData?.member?.guild_id ||
    initialData?.guild_id ||
    "";

  const channelId = String(ticket?.channel_id || "").trim();

  if (!guildId || !channelId) return "";
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

function buildTicketSummary(ticket) {
  return [
    `Title: ${safeText(ticket?.title)}`,
    `Category: ${safeText(ticket?.matched_category_name || ticket?.category)}`,
    `Status: ${safeText(ticket?.status)}`,
    `Priority: ${safeText(ticket?.priority)}`,
    `Channel: ${safeText(ticket?.channel_name)}`,
    `Channel ID: ${safeText(ticket?.channel_id)}`,
    `Created: ${safeText(ticket?.created_at)}`,
    `Updated: ${safeText(ticket?.updated_at)}`,
    `Claimed By: ${safeText(ticket?.claimed_by)}`,
    `Closed Reason: ${safeText(ticket?.closed_reason)}`,
  ].join("\n");
}

function formatEventTypeLabel(value) {
  const raw = String(value || "").trim();
  if (!raw) return "Activity";
  return raw
    .replace(/[_-]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getActivityTimestamp(event) {
  return event?.created_at || event?.updated_at || null;
}

function buildTicketLookup(tickets) {
  const map = new Map();

  safeArray(tickets).forEach((ticket) => {
    if (ticket?.id) {
      map.set(String(ticket.id), ticket);
    }
  });

  return map;
}

function resolveActivityTicket(event, ticketLookup) {
  const possibleIds = [
    event?.ticket_id,
    event?.source_ticket_id,
    event?.verification_ticket_id,
    event?.metadata?.ticket_id,
    event?.metadata?.source_ticket_id,
    event?.metadata?.verification_ticket_id,
  ]
    .map((item) => String(item || "").trim())
    .filter(Boolean);

  for (const id of possibleIds) {
    if (ticketLookup.has(id)) return ticketLookup.get(id);
  }

  return null;
}

function getActivityTitle(event) {
  const directTitle = String(event?.title || "").trim();
  if (directTitle) return directTitle;
  return formatEventTypeLabel(event?.event_type || event?.type || event?.action);
}

function getActivityReason(event) {
  const candidates = [
    event?.reason,
    event?.message,
    event?.description,
    event?.metadata?.reason,
    event?.metadata?.message,
    event?.metadata?.description,
    event?.metadata?.note_body,
    event?.metadata?.content,
    event?.metadata?.summary,
    event?.metadata?.status_text,
  ];

  for (const candidate of candidates) {
    const text = String(candidate || "").trim();
    if (text) return text;
  }

  return "";
}

function getActivityActor(event) {
  const candidates = [
    event?.actor_name,
    event?.staff_name,
    event?.metadata?.actor_name,
    event?.metadata?.staff_name,
    event?.metadata?.approved_by_name,
    event?.actor_id,
    event?.staff_id,
    event?.metadata?.actor_id,
    event?.metadata?.staff_id,
  ];

  for (const candidate of candidates) {
    const text = String(candidate || "").trim();
    if (text) return text;
  }

  return "System";
}

function getActivityTicketLabel(event, ticketLookup) {
  const matchedTicket = resolveActivityTicket(event, ticketLookup);
  if (matchedTicket) {
    return safeText(
      matchedTicket?.title || matchedTicket?.channel_name || matchedTicket?.channel_id,
      "Linked Ticket"
    );
  }

  const candidates = [
    event?.metadata?.ticket_title,
    event?.metadata?.title,
    event?.metadata?.channel_name,
    event?.metadata?.ticket_channel_name,
    event?.metadata?.ticket_id,
    event?.ticket_id,
  ];

  for (const candidate of candidates) {
    const text = String(candidate || "").trim();
    if (text) return text;
  }

  return "Ticket Activity";
}

function getDashboardEntry(initialData, member) {
  const entry = safeObject(initialData?.entry);

  return {
    joined_at: entry?.joined_at || member?.joined_at || null,
    join_source: entry?.join_source || member?.join_source || null,
    entry_method: entry?.entry_method || entry?.join_source || member?.entry_method || null,
    invite_code: entry?.invite_code || member?.invite_code || null,
    inviter_id: entry?.inviter_id || member?.invited_by || null,
    inviter_name: entry?.inviter_name || member?.invited_by_name || null,
    vanity_used: Boolean(entry?.vanity_used || member?.vanity_used),
  };
}

function getLatestJoinHistoryRow(initialData) {
  return (
    safeArray(initialData?.joinHistory)
      .slice()
      .sort(
        (a, b) =>
          new Date(b?.joined_at || b?.created_at || 0).getTime() -
          new Date(a?.joined_at || a?.created_at || 0).getTime()
      )[0] || null
  );
}

function formatEntryMethodLabel(value) {
  const normalized = String(value || "").trim().toLowerCase();

  if (!normalized) return "Unknown";
  if (normalized === "discord_invite" || normalized === "invite") return "Discord Invite";
  if (normalized === "vanity_invite") return "Vanity Invite";
  if (normalized === "vouched") return "Vouched Entry";
  if (normalized === "manual_verification") return "Manual Verification";
  if (normalized === "ticket_staff_approval") return "Ticket Staff Approval";
  if (normalized === "vc_staff_approval") return "VC Staff Approval";
  if (normalized === "join_observer_unresolved") return "Unresolved Join";
  if (normalized === "invite_tracking_unavailable") return "Invite Tracking Unavailable";
  if (normalized === "invite_cache_warming") return "Invite Cache Warming";
  if (normalized === "invite_unresolved") return "Invite Unresolved";

  return normalized
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function getDashboardRelationships(initialData) {
  const relationships = safeObject(initialData?.relationships);

  return {
    entry_method: relationships?.entry_method || null,
    verification_source: relationships?.verification_source || null,
    entry_reason: relationships?.entry_reason || null,
    approval_reason: relationships?.approval_reason || null,
    invite_code: relationships?.invite_code || null,
    inviter_id: relationships?.inviter_id || null,
    inviter_name: relationships?.inviter_name || null,
    vanity_used: Boolean(relationships?.vanity_used),
    vouched_by: relationships?.vouched_by || null,
    vouched_by_name: relationships?.vouched_by_name || null,
    approved_by: relationships?.approved_by || null,
    approved_by_name: relationships?.approved_by_name || null,
    source_ticket_id: relationships?.source_ticket_id || null,
    verification_ticket_id: relationships?.verification_ticket_id || null,
    vouch_count: safeCount(relationships?.vouch_count, safeArray(initialData?.vouches).length),
    latest_vouch_at: relationships?.latest_vouch_at || null,
  };
}

function getEntryFacts(initialData, member) {
  const entry = getDashboardEntry(initialData, member);
  const relationships = getDashboardRelationships(initialData);
  const latestJoin = getLatestJoinHistoryRow(initialData);

  const joinSource =
    latestJoin?.join_source ||
    latestJoin?.entry_method ||
    entry?.join_source ||
    relationships?.verification_source ||
    relationships?.entry_method ||
    null;

  const entryMethod =
    latestJoin?.entry_method ||
    entry?.entry_method ||
    relationships?.entry_method ||
    joinSource ||
    null;

  const inviteCode =
    latestJoin?.invite_code ||
    relationships?.invite_code ||
    entry?.invite_code ||
    null;

  const inviterId =
    latestJoin?.inviter_id ||
    relationships?.inviter_id ||
    entry?.inviter_id ||
    null;

  const inviterName =
    latestJoin?.inviter_name ||
    relationships?.inviter_name ||
    entry?.inviter_name ||
    null;

  const vouchedBy =
    latestJoin?.vouched_by ||
    relationships?.vouched_by ||
    member?.vouched_by ||
    null;

  const vouchedByName =
    latestJoin?.vouched_by_name ||
    relationships?.vouched_by_name ||
    member?.vouched_by_name ||
    null;

  const approvedBy =
    latestJoin?.approved_by ||
    relationships?.approved_by ||
    member?.approved_by ||
    null;

  const approvedByName =
    latestJoin?.approved_by_name ||
    relationships?.approved_by_name ||
    member?.approved_by_name ||
    null;

  const vanityUsed = Boolean(
    latestJoin?.vanity_used ||
      relationships?.vanity_used ||
      entry?.vanity_used
  );

  let truthStatus = "unknown";
  let truthReason = "The dashboard does not yet have enough reliable join-source detail.";
  let sourceLabel = formatEntryMethodLabel(entryMethod || joinSource);
  let sourceDetail = "";

  if (vouchedBy || vouchedByName) {
    truthStatus = "confirmed";
    truthReason = "A vouch record is attached to this member history.";
    sourceLabel = "Vouched Entry";
    sourceDetail = safeText(vouchedByName || vouchedBy, "Unknown vouched-by source");
  } else if (vanityUsed) {
    truthStatus = "confirmed";
    truthReason = "The join was tied to the server vanity invite.";
    sourceLabel = "Vanity Invite";
    sourceDetail = inviteCode ? `Code: ${inviteCode}` : "Server vanity URL";
  } else if (inviteCode || inviterId || inviterName) {
    truthStatus = "confirmed";
    truthReason = "The join was matched to a tracked Discord invite.";
    sourceLabel = "Discord Invite";
    sourceDetail = inviterName || inviterId ? safeText(inviterName || inviterId) : `Code: ${inviteCode}`;
  } else if (approvedBy || approvedByName) {
    truthStatus = "partial";
    truthReason = "A staff approval trail exists, but the original invite path is incomplete.";
    sourceLabel = formatEntryMethodLabel(joinSource || entryMethod || "ticket_staff_approval");
    sourceDetail = `Approved by ${safeText(approvedByName || approvedBy, "staff")}`;
  } else if (joinSource || entryMethod) {
    truthStatus = "partial";
    truthReason = "The dashboard knows the general entry path, but not all source details.";
    sourceLabel = formatEntryMethodLabel(joinSource || entryMethod);
    sourceDetail = safeText(relationships?.entry_reason || latestJoin?.join_note, "");
  }

  return {
    joinedAt: entry?.joined_at || latestJoin?.joined_at || member?.joined_at || null,
    joinSource,
    entryMethod,
    inviteCode,
    inviterId,
    inviterName,
    vanityUsed,
    vouchedBy,
    vouchedByName,
    approvedBy,
    approvedByName,
    truthStatus,
    truthReason,
    sourceLabel,
    sourceDetail,
  };
}

function getLatestVcSession(initialData) {
  return (
    safeArray(initialData?.vcSessions)
      .slice()
      .sort(
        (a, b) =>
          new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime()
      )[0] || null
  );
}

function getDashboardVerificationSummary(initialData, member, verificationFlags, viewer) {
  const fallback = getVerificationState(member, verificationFlags, viewer);
  const summary = safeObject(initialData?.verification);
  const latestVc = getLatestVcSession(initialData);

  return {
    label: safeText(summary?.status, fallback.label),
    flag_count: safeCount(summary?.flag_count, safeArray(verificationFlags).length),
    flagged_count: safeCount(
      summary?.flagged_count,
      safeArray(verificationFlags).filter((item) => item?.flagged).length
    ),
    latest_flag_at: summary?.latest_flag_at || null,
    vc_latest_status: safeText(summary?.vc_latest_status, latestVc?.status || "—"),
    vc_request_count: safeCount(summary?.vc_request_count, safeArray(initialData?.vcSessions).length),
    vc_completed_count: safeCount(
      summary?.vc_completed_count,
      safeArray(initialData?.vcSessions).filter((item) => item?.completed_at).length
    ),
  };
}

function getHistoricalNameList(initialData, viewer, member) {
  const names = [];

  [
    member?.display_name,
    member?.username,
    member?.nickname,
    viewer?.display_name,
    viewer?.global_name,
    viewer?.username,
    ...safeArray(initialData?.historicalUsernames),
  ].forEach((value) => {
    const clean = String(value || "").trim();
    if (clean) names.push(clean);
  });

  safeArray(initialData?.usernameHistory).forEach((row) => {
    [row?.username, row?.display_name, row?.nickname].forEach((value) => {
      const clean = String(value || "").trim();
      if (clean) names.push(clean);
    });
  });

  return [...new Set(names)].slice(0, 20);
}

function getRecentVouches(initialData) {
  return safeArray(initialData?.vouches).slice(0, 4);
}

function StatusBadge({ label, tone = "default" }) {
  return <span className={`badge ${tone}`}>{label}</span>;
}

function Section({ title, subtitle, children, actions = null, tone = "default" }) {
  return (
    <div className={`ds-card member-section tone-${tone}`}>
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 14,
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {subtitle ? (
            <div className="muted" style={{ marginTop: 6, fontSize: 13 }}>
              {subtitle}
            </div>
          ) : null}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

function TicketActions({
  ticket,
  initialData,
  onRefreshStatus,
  onRequestReopen,
  onNotice,
}) {
  const discordUrl = buildDiscordChannelUrl(ticket, initialData);
  const isClosed = normalizeStatus(ticket?.status) === "closed";
  const isDeleted = normalizeStatus(ticket?.status) === "deleted";

  async function copyText(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
      onNotice(successMessage, "success");
    } catch {
      onNotice("Copy failed on this device.", "error");
    }
  }

  return (
    <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
      <div className="action-grid">
        {discordUrl ? (
          <a
            href={discordUrl}
            target="_blank"
            rel="noreferrer"
            className="ds-btn"
            style={{ width: "auto", minWidth: 150, textAlign: "center", textDecoration: "none" }}
          >
            Open In Discord
          </a>
        ) : null}

        {ticket.channel_id && (
          <button type="button" className="ds-btn" onClick={() => copyText(ticket.channel_id, "Channel ID copied.")}>
            Copy channel ID
          </button>
        )}

        <button
          type="button"
          className="ds-btn"
          style={{ width: "auto", minWidth: 160 }}
          onClick={() => copyText(buildTicketSummary(ticket), "Ticket summary copied.")}
        >
          Copy Ticket Summary
        </button>

        <button
          type="button"
          className="ds-btn"
          style={{ width: "auto", minWidth: 150 }}
          onClick={onRefreshStatus}
        >
          Refresh Status
        </button>

        {isClosed && !isDeleted ? (
          <button
            type="button"
            className="ds-btn"
            style={{ width: "auto", minWidth: 170 }}
            onClick={onRequestReopen}
          >
            Request Reopen Review
          </button>
        ) : null}
      </div>
    </div>
  );
}

function ActivityCard({ event, ticketLookup }) {
  const title = getActivityTitle(event);
  const reason = getActivityReason(event);
  const actor = getActivityActor(event);
  const ticketLabel = getActivityTicketLabel(event, ticketLookup);
  const eventType = formatEventTypeLabel(event?.event_type);
  const sourceLabel = safeText(event?._source, "event");
  const timestamp = getActivityTimestamp(event);

  return (
    <div className="ticket-row-card activity-card">
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="profile-name" style={{ fontSize: 16 }}>
            {title}
          </div>
          <div className="muted" style={{ marginTop: 6, lineHeight: 1.55 }}>
            {ticketLabel}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <StatusBadge label={eventType} tone="medium" />
          <StatusBadge label={sourceLabel} />
        </div>
      </div>

      <div className="info-grid" style={{ marginTop: 12 }}>
        <div className="mini-card">
          <div className="ticket-info-label">Actor</div>
          <div>{actor}</div>
        </div>

        <div className="mini-card">
          <div className="ticket-info-label">When</div>
          <div>{formatTime(timestamp)}</div>
        </div>
      </div>

      {reason ? (
        <div className="mini-card" style={{ marginTop: 12 }}>
          <div className="ticket-info-label">Details</div>
          <div style={{ lineHeight: 1.6, overflowWrap: "anywhere" }}>{reason}</div>
        </div>
      ) : null}
    </div>
  );
}

function RecentActivitySection({ recentActivity, recentTickets }) {
  const ticketLookup = buildTicketLookup(recentTickets);

  return (
    <Section
      title="Recent Ticket Activity"
      subtitle={`${safeArray(recentActivity).length} recent event${safeArray(recentActivity).length === 1 ? "" : "s"} tied to your account`}
      tone="history"
    >
      {!safeArray(recentActivity).length ? (
        <div className="empty-state">No recent ticket activity has shown up yet.</div>
      ) : (
        <div className="space">
          {safeArray(recentActivity).map((event, index) => (
            <ActivityCard
              key={`${event.id || event.event_type}-${index}`}
              event={event}
              ticketLookup={ticketLookup}
            />
          ))}
        </div>
      )}
    </Section>
  );
}

function AccountExtraSections({
  initialData,
  member,
  verificationFlags,
  viewer,
  recentActivity,
}) {
  const entryFacts = getEntryFacts(initialData, member);
  const relationships = getDashboardRelationships(initialData);
  const stats = safeObject(initialData?.stats);
  const verification = getDashboardVerificationSummary(
    initialData,
    member,
    verificationFlags,
    viewer
  );
  const latestVc = getLatestVcSession(initialData);
  const historicalNames = getHistoricalNameList(initialData, viewer, member);
  const vouches = getRecentVouches(initialData);

  return (
    <>
      <Section
        title="Verification & Activity"
        subtitle="Signals tied to your review and support history"
        tone="history"
      >
        <div className="info-grid">
          <div className="mini-card">
            <div className="ticket-info-label">Dashboard Status</div>
            <div>{verification.label}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Flag Count</div>
            <div>{safeCount(verification.flag_count)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Flagged Count</div>
            <div>{safeCount(verification.flagged_count)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Latest Flag</div>
            <div>{formatTime(verification.latest_flag_at)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Latest VC Status</div>
            <div>{safeText(verification.vc_latest_status, safeText(latestVc?.status))}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">VC Requests</div>
            <div>{safeCount(verification.vc_request_count)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">VC Completed</div>
            <div>{safeCount(verification.vc_completed_count)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Recent Activity</div>
            <div>{safeCount(stats?.activity_count, safeArray(recentActivity).length)}</div>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div className="ticket-info-label" style={{ marginBottom: 8 }}>
            Recent Vouches
          </div>

          {vouches.length ? (
            <div className="space">
              {vouches.map((vouch) => (
                <div
                  key={vouch?.id || `${vouch?.actor_id || "vouch"}-${vouch?.created_at || ""}`}
                  className="mini-card"
                >
                  <div className="ticket-info-label">
                    {safeText(vouch?.actor_name || vouch?.actor_id, "Member Vouch")}
                  </div>
                  <div style={{ lineHeight: 1.6 }}>
                    {safeText(vouch?.reason, "No note provided.")}
                  </div>
                  <div className="muted" style={{ marginTop: 8 }}>
                    {formatTime(vouch?.created_at)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state" style={{ padding: 14 }}>
              No vouch history is visible here yet.
            </div>
          )}
        </div>
      </Section>

      <Section
        title="Name & Join History"
        subtitle="What the dashboard currently remembers about you"
        tone="account"
      >
        <div className="info-grid">
          <div className="mini-card">
            <div className="ticket-info-label">Joined Via</div>
            <div>{safeText(entryFacts?.sourceLabel, "Unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Entry Confidence</div>
            <div>{safeText(entryFacts?.truthStatus, "unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Invited By</div>
            <div>{safeText(entryFacts?.inviterName || entryFacts?.inviterId, "Unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Invite Code</div>
            <div>
              {safeText(entryFacts?.inviteCode, entryFacts?.vanityUsed ? "Vanity Link" : "Unknown")}
            </div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Approved By</div>
            <div>{safeText(entryFacts?.approvedByName || entryFacts?.approvedBy, "Unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Latest Vouch</div>
            <div>{formatTime(relationships?.latest_vouch_at)}</div>
          </div>
        </div>

        <div className="mini-card" style={{ marginTop: 14 }}>
          <div className="ticket-info-label">Entry Trail</div>
          <div style={{ lineHeight: 1.65 }}>
            {safeText(entryFacts?.truthReason, "No entry trail is visible yet.")}
          </div>
          {entryFacts?.sourceDetail ? (
            <div className="muted" style={{ marginTop: 8, lineHeight: 1.6 }}>
              {entryFacts.sourceDetail}
            </div>
          ) : null}
        </div>

        <div style={{ marginTop: 14 }}>
          <div className="ticket-info-label" style={{ marginBottom: 8 }}>
            Known Names
          </div>
          {historicalNames.length ? (
            <div className="roles">
              {historicalNames.map((name) => (
                <span key={name} className="badge">
                  {name}
                </span>
              ))}
            </div>
          ) : (
            <div className="empty-state" style={{ padding: 14 }}>
              No historical name data is visible yet.
            </div>
          )}
        </div>
      </Section>
    </>
  );
}

function AccountTab({ viewer, member, verificationFlags, initialData, recentActivity }) {
  const verification = getVerificationState(member, verificationFlags, viewer);
  const roles = getRoleSummary(member, viewer);
  const avatarUrl = getMemberAvatarUrl(viewer, member);
  const displayName = getDisplayName(viewer, member);
  const username = getUsername(viewer, member);
  const accessLabel = getAccessLabel(member, viewer);
  const entryFacts = getEntryFacts(initialData, member);

  return (
    <div className="user-dashboard-grid">
      <Section
        title="My Account"
        subtitle="Basic server identity and access details"
        tone="account"
      >
        <div className="account-header">
          <div className="account-avatar">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={`${displayName} avatar`}
                width="64"
                height="64"
              />
            ) : (
              <div className="account-avatar-fallback">
                <span>{String(displayName || "M").trim().charAt(0).toUpperCase() || "M"}</span>
              </div>
            )}
          </div>

          <div className="account-header-copy">
            <div className="profile-name" style={{ fontSize: 22 }}>
              {displayName}
            </div>
            <div className="muted" style={{ marginTop: 4 }}>
              {username}
            </div>
          </div>
        </div>

        <div className="info-grid" style={{ marginTop: 14 }}>
          <div className="mini-card">
            <div className="ticket-info-label">Discord ID</div>
            <div>{safeText(viewer?.discord_id)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Joined</div>
            <div>{formatTime(entryFacts?.joinedAt || member?.joined_at)}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Verification</div>
            <div>{verification.label}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Access</div>
            <div>{accessLabel}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Joined Via</div>
            <div>{safeText(entryFacts?.sourceLabel, "Unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Entry Confidence</div>
            <div>{safeText(entryFacts?.truthStatus, "unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Invited By</div>
            <div>{safeText(entryFacts?.inviterName || entryFacts?.inviterId, "Unknown")}</div>
          </div>

          <div className="mini-card">
            <div className="ticket-info-label">Approved By</div>
            <div>{safeText(entryFacts?.approvedByName || entryFacts?.approvedBy, "Unknown")}</div>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div className="ticket-info-label" style={{ marginBottom: 8 }}>
            Roles
          </div>

          {roles.length ? (
            <div className="roles">
              {roles.map((role) => (
                <span key={role} className="badge">
                  {role}
                </span>
              ))}
            </div>
          ) : (
            <div className="empty-state" style={{ padding: 14 }}>
              No roles are currently visible here.
            </div>
          )}
        </div>
      </Section>

      <AccountExtraSections
        initialData={initialData}
        member={member}
        verificationFlags={verificationFlags}
        viewer={viewer}
        recentActivity={recentActivity}
      />
    </div>
  );
}

export default function UserDashboardClient({ initialData }) {
  const [activeTab, setActiveTab] = useState("home");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState("info");
  const [isCreating, setIsCreating] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [userTickets, setUserTickets] = useState(safeArray(initialData?.recentTickets));
  const [account, setAccount] = useState(null);
  const [accountError, setAccountError] = useState("");
  const userRecentActivity = safeArray(account?.recentActivity);

  const noticeTimerRef = useRef(null);
  const polling = useRef(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [message, setMessage] = useState("");
  useDashboardTab(setActiveTab);

  const needAccount = activeTab === "account" || (activeTab === "tickets" && activityOpen);
  useEffect(() => {
    if (!needAccount || account || accountError) return;
    const controller = new AbortController();
    async function loadAccount() {
      try {
        const response = await fetch("/api/user/dashboard", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !data.ok || data.selectedGuildId !== initialData.selectedGuildId ||
            data.viewer?.discord_id !== initialData.viewer.discord_id) throw new Error();
        if (!controller.signal.aborted) setAccount(data);
      } catch {
        if (!controller.signal.aborted) setAccountError("Couldn’t load account activity.");
      }
    }
    void loadAccount();
    return () => controller.abort();
  }, [needAccount, account, accountError, initialData.selectedGuildId, initialData.viewer.discord_id]);

  const accountState = accountError
    ? <div role="alert">{accountError} <button type="button" className="ds-btn" onClick={() => setAccountError("")}>Retry</button></div>
    : <p role="status">Loading account…</p>;

  const viewer = initialData?.viewer || {};
  const member = initialData?.member || null;
  const categories = getVisibleCategories(initialData.categories);
  const [categorySlug, setCategorySlug] = useState(() => {
    const preferred = member?.has_unverified && categories.find(item => item.intake_type === "verification");
    return (preferred || categories.find(item => item.is_default) || categories[0]).slug;
  });
  const category = categories.find(item => item.slug === categorySlug) || categories[0];
  const verificationFlags = safeArray(initialData?.verificationFlags);

  useEffect(() => {
    return () => {
      polling.current?.abort();
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  function goToTab(tab) {
    if (USER_TABS.includes(tab)) {
      setActivityOpen(false);
      setActiveTab(tab);
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      url.hash = "";
      window.history.replaceState(null, "", url);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function showTempNotice(text, tone = "info") {
    setNotice(text);
    setNoticeTone(tone);

    if (typeof window !== "undefined") {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }

      noticeTimerRef.current = window.setTimeout(() => {
        setNotice("");
        setNoticeTone("info");
      }, 3600);
    }
  }

  async function refreshTicketsNow() {
    if (isPolling) return;
    setIsPolling(true);

    try {
      const res = await fetch("/api/user/dashboard?view=tickets", {
        method: "GET",
        cache: "no-store",
        headers: {
          "Cache-Control": "no-store, max-age=0",
          Pragma: "no-cache",
        },
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.ok || data.selectedGuildId !== initialData.selectedGuildId) {
        throw new Error(data?.error || "Failed to refresh ticket status.");
      }

      const nextOpenTicket = data?.openTicket || null;
      const nextRecentTickets = Array.isArray(data?.recentTickets)
        ? data.recentTickets
        : [];
      setUserTickets(nextRecentTickets);
      setAccount(null);
      setAccountError("");
      showTempNotice("Ticket status refreshed.", "success");
      return Boolean(nextOpenTicket);
    } catch (error) {
      showTempNotice(
        error instanceof Error ? error.message : "Failed to refresh ticket status.",
        "error"
      );
      return false;
    } finally {
      setIsPolling(false);
    }
  }

  async function pollForCreatedTicket() {
    polling.current?.abort();
    const controller = new AbortController();
    polling.current = controller;
    setIsPolling(true);
    try {
      const data = await waitForMemberTicket(initialData.selectedGuildId, controller.signal);
      if (!data) return false;
      setUserTickets(data.recentTickets);
      showTempNotice("Your ticket is open.", "success");
      return true;
    } finally {
      if (!controller.signal.aborted) setIsPolling(false);
    }
  }

  async function queueTicketForCategory(category, extraMessage = "") {
    if (isCreating || isPolling) return;

    setIsCreating(true);

    try {
      const res = await fetch("/api/user/tickets/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
        body: JSON.stringify({
          category_slug: category?.slug || category?.intake_type || "general",
          intake_type: category?.intake_type || "general",
          message: extraMessage || "",
          priority: "medium",
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        if (res.status === 409 && data?.existing_ticket) {
          const existing = data.existing_ticket;
          setUserTickets((prev) => {
            const existingRows = safeArray(prev).filter((row) => row?.id !== existing.id);
            return [existing, ...existingRows];
          });
          goToTab("tickets");
          showTempNotice(
            "You already have an open ticket, so I took you to it instead.",
            "warn"
          );
          return;
        }

        if (res.status === 409 && data?.existing_command) {
          goToTab("tickets");
          showTempNotice(
            "A ticket request is already being processed. Your Discord ticket should appear shortly.",
            "warn"
          );
          await pollForCreatedTicket();
          return;
        }

        throw new Error(data?.error || "Failed to submit ticket request.");
      }

      goToTab("tickets");
      showTempNotice(
        `${safeText(category?.name, "Support")} request queued. Your Discord ticket should appear shortly.`,
        "success"
      );

      setMessage("");
      const found = await pollForCreatedTicket();

      if (!found) {
        showTempNotice(
          "Your request was queued successfully, but the ticket has not appeared in the dashboard yet. The bot may still be processing it.",
          "warn"
        );
      }
    } catch (error) {
      showTempNotice(
        error instanceof Error ? error.message : "Failed to submit ticket request.",
        "error"
      );
    } finally {
      setIsCreating(false);
    }
  }

  function handleRequestReopen(ticket) {
    const reopenCategory =
      categories.find(
        item => item.intake_type === "appeal" || item.slug === "appeal"
      ) || categories[0];

    queueTicketForCategory(
      reopenCategory,
      `Member requested review or reopen help for prior ticket: ${safeText(
        ticket?.title
      )} (${safeText(ticket?.channel_name || ticket?.channel_id, "no-channel")}).`
    );
  }

  const showTickets = activeTab === "tickets";
  const verification = getVerificationState(member, verificationFlags, viewer);
  const active = userTickets.some(isCurrent);
  return (
    <MemberShell guildId={initialData.selectedGuildId} active={activeTab} onTab={goToTab}>
      {notice && <div role={noticeTone === "error" ? "alert" : "status"}>{notice}</div>}
      {activeTab === "account" ? (
        account ? <AccountTab viewer={account.viewer} member={account.member} verificationFlags={account.verificationFlags}
          initialData={account} recentActivity={userRecentActivity} /> : accountState
      ) : (
        <>
          <div className="ds-support-row">
            <h1>{showTickets ? "My tickets" : `Hi, ${getDisplayName(viewer, member)}`}</h1>
            {showTickets ? (
              <button type="button" className="ds-btn small" disabled={isPolling || isCreating} onClick={refreshTicketsNow}>
                {isPolling ? "Checking…" : "Refresh"}
              </button>
            ) : <span className="ds-tag">{verification.label}</span>}
          </div>
          {initialData.ok === false && !active && <div role="alert">Couldn’t load all your details. Check Tickets to refresh.</div>}
          {!active && (isPolling ? <p role="status">Checking for your ticket…</p> : (
            <form className="ds-card ds-support-form" onSubmit={event => {
              event.preventDefault();
              void queueTicketForCategory(category, message);
            }}>
              <label htmlFor="issue-type">What do you need help with?</label>
              <select id="issue-type" value={categorySlug} onChange={event => setCategorySlug(event.target.value)} disabled={isCreating}>
                {categories.map(item => <option key={item.id || item.slug} value={item.slug}>{item.name}</option>)}
              </select>
              {category.description && <span className="ds-support-muted">{category.description}</span>}
              <textarea rows={2} aria-label="Describe the issue (optional)" placeholder="Add details (optional)"
                maxLength={1600} value={message} disabled={isCreating} onChange={event => setMessage(event.target.value)} />
              <button className="ds-btn primary" disabled={isCreating}>{isCreating ? "Opening…" : "Open ticket"}</button>
            </form>
          ))}
          <MemberTickets tickets={userTickets} history={showTickets} actions={ticket => (
            <TicketActions ticket={ticket} initialData={initialData} onRefreshStatus={refreshTicketsNow}
              onRequestReopen={() => handleRequestReopen(ticket)} onNotice={showTempNotice} />
          )} />
          {showTickets && (
            <details onToggle={event => setActivityOpen(event.currentTarget.open)}>
              <summary>Recent activity</summary>
              {activityOpen && (account
                ? <RecentActivitySection recentActivity={userRecentActivity} recentTickets={userTickets} />
                : accountState)}
            </details>
          )}
        </>
      )}
    </MemberShell>
  );
}
