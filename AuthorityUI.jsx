import React, { useState, useEffect, useRef } from "react";
import {
  Search,
  ArrowUpRight,
  ChevronRight,
  Radio,
  ShieldCheck,
  Clock3,
  MapPin,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Minus,
  Inbox,
  CheckCircle2,
  AlarmClock,
  Users,
  TriangleAlert,
  Construction,
  Megaphone,
  Activity,
  X,
} from "lucide-react";
import { tr } from "./language.mjs";

export function Jump({ pages, go }) {
  const dialog = useRef(null);
  const [q, set] = useState("");
  const hits = pages.filter(([name]) =>
    (name + " " + tr(name)).toLowerCase().includes(q.trim().toLowerCase()),
  );
  function open() {
    set("");
    dialog.current.showModal();
    dialog.current.querySelector("input").focus();
  }
  function choose(name) {
    dialog.current.close();
    go(name);
  }
  useEffect(() => {
    function key(e) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button className="jumpButton" onClick={open} aria-label="Find a section">
        <Search /> <span>Find a section</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog className="jumpMenu" ref={dialog} aria-label="Find a section">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (hits.length) choose(hits[0][0]);
          }}
        >
          <Search />
          <input
            type="search"
            value={q}
            onChange={(e) => set(e.target.value)}
            placeholder="Search authority sections"
            aria-label="Search authority sections"
          />
          <button
            type="button"
            aria-label="Close search"
            onClick={() => dialog.current.close()}
          >
            <X />
          </button>
        </form>
        {hits.map(([name, Icon]) => (
          <button key={name} onClick={() => choose(name)}>
            <Icon />
            {tr(name)}
            <ChevronRight />
          </button>
        ))}
        {!hits.length && <p>No matching sections</p>}
      </dialog>
    </>
  );
}
export function Summary({ items }) {
  return (
    <div className="opsSummary">
      {items.map(([Icon, name, value, color]) => (
        <div key={name}>
          <span className={"symbol " + (color || "blue")}>
            <Icon />
          </span>
          <div>
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}
export function CaseSummary({ reports }) {
  const open = reports.filter((r) =>
    ["Verified", "Pending"].includes(r.status),
  );
  return (
    <Summary
      items={[
        [Inbox, "Open cases", open.length],
        [
          TriangleAlert,
          "Urgent",
          open.filter((r) => r.priority === "Urgent").length,
          "red",
        ],
        [Users, "Unassigned", open.filter((r) => !r.team).length, "amber"],
        [
          CheckCircle2,
          "Verified",
          open.filter((r) => r.status === "Verified").length,
          "green",
        ],
      ]}
    />
  );
}
export function TeamSummary({ ops }) {
  return (
    <Summary
      items={[
        [Users, "Teams", ops.channels.length],
        [Inbox, "Open assignments", ops.alerts.length],
        [
          Clock3,
          "Awaiting acknowledgement",
          ops.alerts.filter((a) => !a.ack).length,
          "amber",
        ],
        [
          CheckCircle2,
          "SMS enabled",
          ops.channels.filter((c) => c.sms).length,
          "green",
        ],
      ]}
    />
  );
}
export function TrafficList({ rows, selected, choose, heat }) {
  const list = rows.map((r, i) => ({ ...r, i }));
  if (heat) list.sort((a, b) => b.score - a.score);
  return (
    <div className="roadList">
      <div className="panelTitle">
        <h3>{heat ? "Congestion ranking" : "Monitored corridors"}</h3>
        <small>{list.length} roads</small>
      </div>
      {list.map((r) => (
        <button
          key={r.zone}
          aria-pressed={r.i === selected}
          onClick={() => choose(r.i)}
        >
          <strong>{r.zone}</strong>
          <b>{r.score}%</b>
          <span className="roadTrack">
            <i
              className={r.score >= 60 ? "hot" : r.score >= 35 ? "warm" : ""}
              style={{ width: r.score + "%" }}
            />
          </span>
          <small>
            {r.min} min ·{" "}
            {r.next == null ? "No forecast" : r.next + "% next hour"}
          </small>
        </button>
      ))}
    </div>
  );
}
export function Forecast({ row: r }) {
  const diff = r.next - r.score;
  const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus;
  return (
    <div className="forecastReadout">
      <div>
        <small>Current</small>
        <strong>{r.score}%</strong>
      </div>
      <div>
        <small>Next hour</small>
        <strong>{r.next == null ? "—" : r.next + "%"}</strong>
      </div>
      {r.next != null && (
        <span className={diff > 0 ? "red" : diff < 0 ? "green" : "purple"}>
          <Icon size={16} />
          {diff > 0 ? "+" : ""}
          {diff} pp
        </span>
      )}
    </div>
  );
}
export function Preview({ draft, closure }) {
  const Icon = closure
    ? Construction
    : draft.kind === "alert"
      ? TriangleAlert
      : Megaphone;
  return (
    <div className="noticePreview">
      <small>Commuter preview</small>
      <div>
        <span className={"symbol " + (closure ? "amber" : "blue")}>
          <Icon />
        </span>
        <div>
          <strong>
            {closure
              ? "Road closure"
              : draft.kind === "alert"
                ? "Traffic alert"
                : "Announcement"}{" "}
            · {draft.area || "Area or road"}
          </strong>
          <p>{draft.detail || "Your message will appear here."}</p>
          <small>
            Visible for {draft.hours || 1}{" "}
            {Number(draft.hours || 1) === 1 ? "hour" : "hours"} after publishing
          </small>
        </div>
      </div>
    </div>
  );
}
export function ReportSummary({ points }) {
  if (!points.length) return null;
  const total = points.reduce((n, p) => n + p.n, 0);
  const mean = (key) =>
    Math.round(points.reduce((n, p) => n + p[key] * p.n, 0) / total);
  return (
    <Summary
      items={[
        [Radio, "Samples", total],
        [Activity, "Mean congestion", mean("score") + "%"],
        [
          TrendingUp,
          "Peak interval",
          Math.max(...points.map((p) => p.score)) + "%",
          "amber",
        ],
        [Clock3, "Mean travel time", mean("minutes") + " min", "green"],
      ]}
    />
  );
}
export function EmergencyPanel({ calls, children }) {
  return (
    <>
      <Summary
        items={[
          [
            AlarmClock,
            "Needs review",
            calls.filter((c) => c.status === "Active").length,
            "red",
          ],
          [
            ShieldCheck,
            "Acknowledged",
            calls.filter((c) => c.status === "Acknowledged").length,
            "green",
          ],
          [Clock3, "Location expiry", "30 min"],
        ]}
      />
      <div className="split sosDesk">
        {children}
        <section className="panel">
          <h2>Review steps</h2>
          {[
            [
              MapPin,
              "Check the shared location",
              "The pin shows where the alert was raised. It does not track movement.",
            ],
            [
              Radio,
              "Coordinate a response",
              "Use your authorised communication channels to request help.",
            ],
            [
              ShieldCheck,
              "Record your review",
              "Acknowledging an alert records it in FlowCity. It does not dispatch help.",
            ],
          ].map(([Icon, title, copy]) => (
            <div className="entry" key={title}>
              <span className="symbol">
                <Icon />
              </span>
              <div>
                <strong>{title}</strong>
                <p>{copy}</p>
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
