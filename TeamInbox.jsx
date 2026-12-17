import { TeamSummary } from "./AuthorityUI.jsx";
import React, { useState } from "react";
import { Bell, Users } from "lucide-react";
export const smsText = (s) =>
  s === "off"
    ? "SMS off"
    : s === "requesting"
      ? "SMS request in progress"
      : s === "unknown"
        ? "SMS status unknown"
        : "SMS " + s;
function TeamPhone({ t, act, demo }) {
  const [mode, setMode] = useState(""),
    [phone, edit] = useState(""),
    [busy, wait] = useState(false);
  const saved = !!t.phoneLast4;
  function change(next) {
    edit("");
    setMode(next);
  }
  async function save(e) {
    e.preventDefault();
    wait(true);
    const remove = mode === "remove";
    if (
      await act(
        "admin/team-phone",
        {
          team: t.label,
          revision: t.phoneRevision,
          phone: remove ? null : phone.trim(),
        },
        remove ? "Team number removed." : "Team number saved.",
      )
    )
      change("");
    wait(false);
  }
  return (
    <div className="teamPhone">
      <div className="inline">
        {saved && (
          <small>
            •••• {t.phoneLast4} ·{" "}
            {t.sms
              ? "SMS enabled"
              : demo
                ? "Demo SMS off"
                : "Twilio unavailable"}
          </small>
        )}
        {!mode && (
          <>
            <button
              className="action"
              aria-label={
                (saved ? "Edit number for " : "Add number for ") + t.label
              }
              onClick={() => change("edit")}
            >
              {saved ? "Edit number" : "Add number"}
            </button>
            {saved && (
              <button
                className="action"
                aria-label={"Remove number for " + t.label}
                onClick={() => change("remove")}
              >
                Remove
              </button>
            )}
          </>
        )}
      </div>
      {mode && (
        <form className="entryForm" onSubmit={save}>
          {mode === "remove" ? (
            <p>
              Remove the number ending in {t.phoneLast4} for {t.label}? Only
              in-app alerts will continue.
            </p>
          ) : (
            <>
              <label>
                {saved ? "New duty phone" : "Duty phone"}
                <input
                  type="tel"
                  required
                  autoComplete="off"
                  maxLength={24}
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <small>
                Use a consenting team contact. Indian mobile numbers accept 10
                digits. Other numbers need a country code. Saving sends no
                message.
              </small>
            </>
          )}
          <div className="inline">
            <button
              className="primary"
              disabled={busy || (mode === "edit" && !phone.trim())}
            >
              {mode === "remove" ? "Confirm removal" : "Save number"}
            </button>
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() => change("")}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
export function TeamInbox({ ctx }) {
  const { ops, act } = ctx;
  const [filter, set] = useState("all"),
    [team, edit] = useState("");
  if (!ops) return <p>Loading team inbox…</p>;
  const follow = (team, follow) =>
    act(
      "admin/follow",
      { team, follow },
      follow ? "Team alerts enabled." : "Team alerts disabled.",
    );
  const alerts = ops.alerts.filter(
    (a) =>
      filter === "all" ||
      (filter === "mine" ? a.following : filter === "team:" + a.channel),
  );
  return (
    <>
      <div className="panelTitle">
        <h1>Team inbox</h1>
        <small>
          Open assignments · refreshes every 15 seconds while visible
        </small>
      </div>
      <TeamSummary ops={ops} />
      <div className="split inboxDesk">
        <section className="panel">
          <div className="panelTitle">
            <h2>
              <Bell size={18} /> Assignments
            </h2>
            <span>{alerts.length} open</span>
          </div>
          <label className="entryForm">
            View team
            <select value={filter} onChange={(e) => set(e.target.value)}>
              <option value="all">All teams</option>
              <option value="mine">Following</option>
              {ops.channels.map((t) => (
                <option key={t.id} value={"team:" + t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {alerts.length ? (
            alerts.map((a) => (
              <div
                key={a.seq}
                className={"caseLog " + (a.ack ? "handled" : "waiting")}
              >
                <small>
                  {a.team} · {new Date(a.stamp).toLocaleString("en-IN")}
                </small>
                <h3>
                  {a.category} · {a.area}
                </h3>
                <p>
                  {a.status} ·{" "}
                  {ctx.ops.events.find((e) => e.id === a.incident)?.priority} ·{" "}
                  {smsText(a.sms)}
                </p>
                <div className="inline">
                  <button
                    className="action"
                    onClick={() => ctx.openCase(a.incident)}
                  >
                    Open case
                  </button>
                  {a.ack ? (
                    <small>
                      Acknowledged by {a.ack} ·{" "}
                      {new Date(a.ack_at).toLocaleString("en-IN")}
                    </small>
                  ) : a.following ? (
                    <button
                      className="action"
                      onClick={() =>
                        act(
                          "admin/acknowledge",
                          { seq: a.seq },
                          "Team acknowledgement saved.",
                        )
                      }
                    >
                      Acknowledge
                    </button>
                  ) : (
                    <button
                      className="action"
                      onClick={() => follow(a.team, true)}
                    >
                      Follow team
                    </button>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="inboxEmpty">
              <Bell size={30} />
              <strong>No active assignments in this view.</strong>
              <p>New assignments appear here as teams receive them.</p>
            </div>
          )}
        </section>
        <section className="panel">
          <h2>
            <Users size={18} /> My team alerts
          </h2>
          <p>
            Follow your team to get an in-app alert and a badge when new cases
            arrive. One acknowledgement clears the badge for the whole team.
          </p>
          {ops.channels.map((t) => (
            <div className="teamContact" key={t.id}>
              <div className="entry">
                <div>
                  <strong>{t.label}</strong>
                  <small>
                    {t.members} following ·{" "}
                    {t.sms ? "SMS configured" : "In-app only"}
                  </small>
                </div>
                <button
                  className="action"
                  aria-label={(t.following ? "Unfollow " : "Follow ") + t.label}
                  onClick={() => follow(t.label, !t.following)}
                >
                  {t.following ? "Unfollow" : "Follow"}
                </button>
              </div>
              <TeamPhone
                key={t.phoneRevision}
                t={t}
                act={act}
                demo={ctx.demo}
              />
            </div>
          ))}
          <form
            className="entryForm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await follow(team, true)) edit("");
            }}
          >
            <label>
              Custom team
              <input
                required
                maxLength={60}
                placeholder="Enter exact team name"
                value={team}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <button className="primary" disabled={!team.trim()}>
              Follow custom team
            </button>
          </form>
          <small>
            Number changes apply to new assignments immediately. Queued messages
            are awaiting delivery.
          </small>
        </section>
      </div>
    </>
  );
}
