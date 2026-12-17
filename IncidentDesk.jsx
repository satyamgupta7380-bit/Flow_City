import { smsText } from "./TeamInbox.jsx";
import { CaseSummary } from "./AuthorityUI.jsx";
import React, { useEffect, useState } from "react";
import { ClipboardList, Plus, Search, Clock3, ShieldCheck } from "lucide-react";
import "./incident.css";

const priorities = ["Urgent", "High", "Normal"];
const open = (r) => ["Pending", "Verified"].includes(r.status);
const date = (t) =>
  new Date(t).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const age = (r) => {
  const m = Math.max(0, Math.floor((Date.now() - r.created) / 60000));
  return m < 60
    ? m + " min"
    : m < 1440
      ? Math.floor(m / 60) + "h " + (m % 60) + "m"
      : Math.floor(m / 1440) + " days";
};
export function sortCases(a, b) {
  return (
    Number(open(b)) - Number(open(a)) ||
    (open(a)
      ? priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
        a.created - b.created
      : b.updated - a.updated)
  );
}
function Case({ r, ctx, decide }) {
  const [history, setHistory] = useState(null),
    [busy, wait] = useState(false),
    [draft, setDraft] = useState(null),
    [retry, tick] = useState(0);
  const values = draft || {
    team: r.team,
    priority: r.priority,
    note: "",
    revision: r.revision,
  };
  const channel = ctx.ops?.channels?.find(
    (t) => t.id === values.team.trim().replace(/\s+/g, " ").toLowerCase(),
  );
  const currentAlert = ctx.ops?.alerts?.find((a) => a.incident === r.id);
  const stale = values.revision !== r.revision;
  useEffect(() => {
    let alive = true;
    ctx
      .api("admin/incidents/" + r.id + "/history")
      .then((v) => {
        if (alive) setHistory(v);
      })
      .catch(() => {
        if (alive) setHistory(false);
      });
    return () => {
      alive = false;
    };
  }, [r.id, r.revision, retry]);
  const edit = (e) => setDraft({ ...values, [e.target.name]: e.target.value });
  async function save(e) {
    e.preventDefault();
    wait(true);
    if (
      await ctx.act("admin/incidents", { ...values, id: r.id }, "Case updated.")
    )
      setDraft(null);
    wait(false);
  }
  return (
    <section className="panel incidentDetail">
      <div className="panelTitle">
        <small>CASE · {r.id.slice(0, 8).toUpperCase()}</small>
        <span className={"caseBadge " + r.priority}>{r.priority}</span>
      </div>
      <h2>{r.area}</h2>
      <p>
        {r.category} · {r.status} · {date(r.created)}
      </p>
      <div className="caseReport">{r.detail}</div>
      <a
        target="_blank"
        rel="noreferrer"
        href={
          "https://www.google.com/maps/search/?api=1&query=" +
          encodeURIComponent(r.area)
        }
      >
        Search area on Google Maps ↗
      </a>
      {open(r) && (
        <>
          <form className="entryForm" onSubmit={save}>
            <div className="caseFields">
              <label>
                Priority
                <select name="priority" value={values.priority} onChange={edit}>
                  {priorities.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label>
                Assigned team
                <input
                  name="team"
                  value={values.team}
                  onChange={edit}
                  maxLength={60}
                  placeholder="Unassigned"
                  list="caseTeams"
                />
              </label>
            </div>
            <datalist id="caseTeams">
              {(ctx.ops?.channels || []).map((t) => (
                <option key={t.id}>{t.label}</option>
              ))}
            </datalist>
            <label>
              Internal note
              <textarea
                name="note"
                rows="3"
                value={values.note}
                onChange={edit}
                maxLength={500}
                placeholder="Record actions taken or the next follow-up"
              />
            </label>
            <small>
              Internal notes stay private to approved authorities. Changing the
              team posts an alert to its inbox.
              {values.team.trim() && (
                <>
                  {" "}
                  {channel?.members || 0} following ·{" "}
                  {channel?.sms ? "Automatic SMS enabled" : "In-app only"}
                </>
              )}
            </small>
            {currentAlert && (
              <div className="caseLog">
                <strong>
                  {currentAlert.team} · {smsText(currentAlert.sms)}
                </strong>
                <small>
                  {currentAlert.ack
                    ? "Acknowledged by " + currentAlert.ack
                    : "Awaiting team acknowledgement"}
                </small>
              </div>
            )}
            {stale && (
              <p role="alert">
                Someone updated this case.{" "}
                <button
                  type="button"
                  className="action"
                  onClick={() => setDraft(null)}
                >
                  Discard draft and reload
                </button>
              </p>
            )}
            <button className="primary" disabled={busy || !draft || stale}>
              Save case update
            </button>
          </form>
          <div className="inline">
            {(r.status === "Pending"
              ? [
                  ["Verified", "Verify"],
                  ["Rejected", "Reject"],
                ]
              : [["Resolved", "Resolve"]]
            ).map(([state, label]) => (
              <button
                key={state}
                className="action"
                disabled={busy || !!draft}
                onClick={async () => {
                  wait(true);
                  await decide(r.id, state);
                  wait(false);
                }}
              >
                {label}
              </button>
            ))}
            {draft && (
              <button className="action" onClick={() => setDraft(null)}>
                Discard edits
              </button>
            )}
          </div>
          <small>
            {draft
              ? "Save or discard edits before changing status."
              : r.status === "Pending"
                ? "Verifying publishes the report to commuters."
                : "Resolving removes the public alert."}
          </small>
        </>
      )}
      <h3>
        <Clock3 size={16} /> Case timeline
      </h3>
      {history === false ? (
        <button className="action" onClick={() => tick(retry + 1)}>
          Retry loading timeline
        </button>
      ) : history === null ? (
        <p>Loading updates…</p>
      ) : (
        history.map((h) => (
          <div className="caseLog" key={h.seq}>
            <strong>
              {h.state} · {h.priority} · {h.team || "Unassigned"}
            </strong>
            {h.note && <p>{h.note}</p>}
            <small>
              {h.actor} · {date(h.stamp)}
            </small>
          </div>
        ))
      )}
      <div className="caseLog">
        Report submitted<small>{date(r.created)}</small>
      </div>
    </section>
  );
}
export function IncidentDesk({ reports, ctx, decide, submission, hotspots }) {
  const [selected, pick] = useState(ctx.focusId || ""),
    [filter, setFilter] = useState("Open"),
    [query, search] = useState(""),
    [creating, create] = useState(false);
  useEffect(() => ctx.clearFocus(), []);
  const filters = {
    Open: open,
    Pending: (r) => r.status === "Pending",
    Verified: (r) => r.status === "Verified",
    Urgent: (r) => open(r) && r.priority === "Urgent",
    Unassigned: (r) => open(r) && !r.team,
    Closed: (r) => !open(r),
    All: () => true,
  };
  const items = reports
    .filter(
      (r) =>
        filters[filter](r) &&
        [r.area, r.category, r.detail, r.team, r.priority, r.id]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(sortCases);
  const current = items.find((r) => r.id === selected) || items[0];
  return (
    <>
      <div className="panelTitle">
        <h1>Incident management</h1>
        <button className="action" onClick={() => create(!creating)}>
          <Plus size={17} />
          {creating ? "Close form" : "New incident"}
        </button>
      </div>
      <CaseSummary reports={reports} />
      {creating && submission}
      <div className="caseDesk">
        <section className="panel">
          <div className="panelTitle">
            <h2>
              <ClipboardList size={18} /> Incident queue
            </h2>
            <small>{items.length} shown</small>
          </div>
          <label className="caseSearch">
            <Search size={18} />
            <input
              type="search"
              aria-label="Search incidents"
              placeholder="Area, team, type or case ID"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="inline">
            {Object.entries(filters).map(([f, fn]) => (
              <button
                key={f}
                aria-pressed={f === filter}
                className={"action" + (f === filter ? " sel" : "")}
                onClick={() => setFilter(f)}
              >
                {f} · {reports.filter(fn).length}
              </button>
            ))}
          </div>
          <small>
            Open cases show highest priority first, then oldest first.
          </small>
          <div className="caseList">
            {items.map((r) => (
              <button
                key={r.id}
                aria-pressed={current.id === r.id}
                onClick={() => {
                  pick(r.id);
                  if (window.matchMedia("(max-width:800px)").matches)
                    requestAnimationFrame(() =>
                      document
                        .querySelector(".incidentDetail")
                        ?.scrollIntoView({ block: "start" }),
                    );
                }}
              >
                <span className={"caseBadge " + r.priority}>{r.priority}</span>
                <small>{open(r) ? age(r) + " open" : date(r.updated)}</small>
                <strong>{r.area}</strong>
                <small>
                  {r.category} · {r.status} · {r.team || "Unassigned"}
                </small>
              </button>
            ))}
          </div>
          {!items.length && (
            <p>
              {ctx.ops
                ? "No incidents match this view."
                : "Waiting for incident data…"}
            </p>
          )}
        </section>
        {current ? (
          <Case key={current.id} r={current} ctx={ctx} decide={decide} />
        ) : (
          <section className="panel">
            <ShieldCheck />
            <h2>No case selected</h2>
            <p>Choose another filter or record a new incident.</p>
          </section>
        )}
      </div>
      {hotspots}
    </>
  );
}
