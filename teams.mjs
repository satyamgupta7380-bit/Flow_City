import { phoneNumber, sendAssignment, smsEnabled } from "./emergency.mjs";
export const cleanTeam = (s) => s.trim().replace(/\s+/g, " ");
const key = (s) => cleanTeam(s).toLowerCase();
export function teams(app, db, demo, owner, env = process.env) {
  db.exec(`CREATE TABLE IF NOT EXISTS team_follow(owner TEXT,team TEXT,label TEXT,PRIMARY KEY(owner,team));
CREATE TABLE IF NOT EXISTS team_phones(team TEXT PRIMARY KEY,label TEXT NOT NULL,phone TEXT,revision INTEGER NOT NULL,editor TEXT,updated INTEGER);
CREATE TABLE IF NOT EXISTS assignment_alerts(seq INTEGER PRIMARY KEY,incident TEXT,team TEXT,sms TEXT,ack TEXT,ack_at INTEGER);
CREATE INDEX IF NOT EXISTS assignment_by_case ON assignment_alerts(incident,seq);`);
  const directory = new Map();
  if (!demo && env.TEAM_SMS_JSON) {
    try {
      for (const [label, value] of Object.entries(
        JSON.parse(env.TEAM_SMS_JSON),
      )) {
        const phone = phoneNumber(value);
        if (
          !phone ||
          !key(label) ||
          label.length > 60 ||
          directory.has(key(label))
        )
          throw Error();
        directory.set(key(label), { label: cleanTeam(label), phone });
      }
    } catch {
      directory.clear();
      console.warn("Invalid TEAM_SMS_JSON. Team SMS disabled.");
    }
  }
  const lookup = db.prepare(
    "SELECT phone,revision FROM team_phones WHERE team=?",
  );
  const contact = (t) => lookup.get(t) ?? directory.get(t);
  const ready = (t) => !demo && !!contact(t)?.phone && smsEnabled(env);
  app.post("/api/admin/team-phone", (req, res) => {
    const { team, phone, revision } = req.body || {};
    if (
      typeof team !== "string" ||
      !key(team) ||
      team.length > 60 ||
      !Number.isSafeInteger(revision)
    )
      return res.status(400).json({ error: "Select a valid team." });
    const id = key(team),
      previous = contact(id);
    if ((previous?.revision ?? 0) !== revision)
      return res
        .status(409)
        .json({
          error:
            "Phone changed by another officer. Refresh the inbox and try again.",
        });
    const value = phone === null ? null : phoneNumber(phone);
    if (phone !== null && (!value || value === env.TWILIO_FROM_NUMBER))
      return res
        .status(400)
        .json({ error: "Enter a valid recipient number with country code." });
    if (!value && !previous?.phone)
      return res.status(400).json({ error: "No number to remove." });
    db.prepare("INSERT OR REPLACE INTO team_phones VALUES (?,?,?,?,?,?)").run(
      id,
      cleanTeam(team),
      value,
      revision + 1,
      owner(req.user),
      Date.now(),
    );
    res.json({ ok: true });
  });
  function snapshot(user) {
    const names = new Map();
    const add = (s) => {
      if (!names.has(key(s))) names.set(key(s), cleanTeam(s));
    };
    for (const label of ["Traffic patrol", "Road maintenance", "Control room"])
      add(label);
    for (const { label } of directory.values()) add(label);
    for (const { label } of db
      .prepare("SELECT label FROM team_phones WHERE phone IS NOT NULL")
      .all())
      add(label);
    const counts = new Map();
    for (const row of db
      .prepare(
        "SELECT team,min(label) label,count(*) n FROM team_follow GROUP BY team",
      )
      .all()) {
      add(row.label);
      counts.set(row.team, row.n);
    }
    const mine = new Set(
      db
        .prepare("SELECT team FROM team_follow WHERE owner=?")
        .all(owner(user))
        .map((v) => v.team),
    );
    const alerts = db
      .prepare(
        `SELECT a.seq,a.incident,a.team AS channel,a.sms,a.ack,a.ack_at,l.team,l.stamp,e.area,e.category,e.status
FROM assignment_alerts a JOIN incident_log l ON l.seq=a.seq JOIN events e ON a.incident=e.id
WHERE e.status IN ('Pending','Verified') AND a.seq=(SELECT max(seq) FROM assignment_alerts WHERE incident=e.id)
AND a.team<>'' ORDER BY a.seq DESC`,
      )
      .all();
    for (const a of alerts) {
      add(a.team);
      a.following = mine.has(a.channel);
    }
    return {
      alerts,
      channels: Array.from(names, ([id, label]) => ({
        id,
        label,
        following: mine.has(id),
        members: counts.get(id) || 0,
        sms: ready(id),
        phoneLast4: contact(id)?.phone?.slice(-4) || "",
        phoneRevision: contact(id)?.revision ?? 0,
      })),
    };
  }
  app.post("/api/admin/follow", (req, res) => {
    const { team, follow } = req.body || {};
    if (
      typeof team !== "string" ||
      !key(team) ||
      team.length > 60 ||
      typeof follow !== "boolean"
    )
      return res.sendStatus(400);
    const args = [owner(req.user), key(team)];
    if (follow)
      db.prepare("INSERT OR IGNORE INTO team_follow VALUES (?,?,?)").run(
        ...args,
        cleanTeam(team),
      );
    else
      db.prepare("DELETE FROM team_follow WHERE owner=? AND team=?").run(
        ...args,
      );
    res.json({ ok: true });
  });
  app.post("/api/admin/acknowledge", (req, res) => {
    const seq = req.body?.seq;
    if (!Number.isSafeInteger(seq)) return res.sendStatus(400);
    const active = snapshot(req.user).alerts.find(
      (a) => a.seq === seq && a.following && !a.ack,
    );
    if (!active)
      return res.status(409).json({
        error:
          "Follow the team and check that this assignment is still pending.",
      });
    db.prepare("UPDATE assignment_alerts SET ack=?,ack_at=? WHERE seq=?").run(
      req.user.name,
      Date.now(),
      seq,
    );
    res.json({ ok: true });
  });
  function record(seq, id, previous, team) {
    const channel = key(team);
    if (channel === key(previous)) return;
    const sms = ready(channel) ? "requesting" : "off";
    db.prepare(
      "INSERT INTO assignment_alerts(seq,incident,team,sms) VALUES (?,?,?,?)",
    ).run(seq, id, channel, sms);
    if (!channel) return;
    return {
      seq,
      channel,
      sms,
      members: db
        .prepare("SELECT count(*) n FROM team_follow WHERE team=?")
        .get(channel).n,
    };
  }
  async function notify(alert, details) {
    if (!alert) return;
    if (alert.sms === "requesting") {
      alert.sms = await sendAssignment(
        env,
        contact(alert.channel).phone,
        details,
      ).catch(() => "unknown");
      db.prepare("UPDATE assignment_alerts SET sms=? WHERE seq=?").run(
        alert.sms,
        alert.seq,
      );
    }
    return alert;
  }
  return { snapshot, record, notify };
}
