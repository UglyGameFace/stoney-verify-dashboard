import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate, PageHeader } from "@/components/dashboard/GuildPageShell";
import { readGuildConfig } from "@/lib/guildConfig";
import { verificationState } from "@/lib/serverState";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function CountCard({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="card" style={{ minWidth: 170, flex: "1 1 170px" }}>
      <div className="muted" style={{ marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 1 }}>{value === null ? "—" : String(value)}</div>
      {value === null ? <div className="muted" style={{ marginTop: 8 }}>Not available for this server</div> : null}
    </div>
  );
}

export default async function VerificationPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const { config } = await readGuildConfig(guildId);
  const state = await verificationState(guildId, config);

  return (
    <StaffShell>
      <PageHeader
        eyebrow="Verification"
        title="Verification"
        copy="Who is verified, what staff decided lately, and ID verification results. ID checks show the result, the provider, and the date — nothing about anyone's documents is stored or shown here."
      />
      <div className="row" style={{ gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
        <CountCard label="Members tracked" value={state.members.tracked} />
        <CountCard label="Verified members" value={state.members.verified} />
        <CountCard label="Unverified members" value={state.members.unverified} />
      </div>

      <section className="card" style={{ marginBottom: 18 }}>
        <h2 style={{ marginTop: 0 }}>ID verification results</h2>
        {state.idResults.length ? (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 520 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", padding: "8px 6px" }}>Member</th>
                  <th style={{ textAlign: "left", padding: "8px 6px" }}>Result</th>
                  <th style={{ textAlign: "left", padding: "8px 6px" }}>Provider</th>
                  <th style={{ textAlign: "left", padding: "8px 6px" }}>Date</th>
                </tr>
              </thead>
              <tbody>
                {state.idResults.map((row, index) => (
                  <tr key={`${row.userId}-${index}`} style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                    <td style={{ padding: "8px 6px" }}>{row.userId || "Unknown"}</td>
                    <td style={{ padding: "8px 6px" }}>
                      {row.passed === true ? "✅ Passed" : row.passed === false ? "⛔ Did not pass" : `Recorded (${row.result})`}
                    </td>
                    <td style={{ padding: "8px 6px" }}>{row.provider}</td>
                    <td style={{ padding: "8px 6px" }}>{fmtDate(row.decidedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>No ID verification results recorded for this server yet.</p>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Recent staff decisions</h2>
        {state.recentDecisions.length ? (
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
            {state.recentDecisions.map((row, index) => (
              <li key={`${row.userId}-${index}`}>
                <strong>{row.title || row.eventType}</strong> — member {row.userId || "unknown"} · {fmtDate(row.createdAt)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ margin: 0 }}>No verification decisions recorded yet.</p>
        )}
      </section>
    </StaffShell>
  );
}
