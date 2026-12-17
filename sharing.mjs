import { randomBytes } from "node:crypto";
export function sharing(app, sessions) {
  const links = new Map();
  function purge() {
    for (const [k, v] of links)
      if (
        !sessions.has(v.owner) ||
        Date.now() > v.expires ||
        Date.now() - v.time > 90000
      )
        links.delete(k);
  }
  setInterval(purge, 30000).unref();
  app.post("/api/watch", (req, res) => {
    purge();
    const v = links.get(req.body?.token);
    if (!v)
      return res
        .status(410)
        .json({ error: "Sharing has stopped or this link has expired." });
    res.json({ point: v.point, time: v.time, expires: v.expires });
  });
  app.post("/api/sharing", (req, res) => {
    if (!req.user) return res.sendStatus(401);
    purge();
    const { action, point, token, sos } = req.body || {};
    const owner = req.sid;
    if (action === "stop") {
      if (links.get(token)?.owner === owner) links.delete(token);
      return res.json({ ok: true });
    }
    if (
      !Array.isArray(point) ||
      point.length !== 2 ||
      !point.every(Number.isFinite) ||
      Math.abs(point[0]) > 90 ||
      Math.abs(point[1]) > 180
    )
      return res.sendStatus(400);
    const time = Date.now();
    if (action === "start") {
      for (const [k, v] of links) if (v.owner === owner) links.delete(k);
      const key = randomBytes(32).toString("hex");
      links.set(key, {
        owner,
        point,
        time,
        sos: sos === true,
        expires: time + 7200000,
      });
      return res.json({ token: key });
    }
    const v = links.get(token);
    if (!v || v.owner !== owner || action !== "pulse")
      return res
        .status(410)
        .json({ error: "Sharing stopped. Create a fresh link." });
    Object.assign(v, { point, time });
    res.json({ ok: true });
  });
  return (sid, base) => {
    purge();
    let url;
    try {
      url = new URL(base);
    } catch {
      return "";
    }
    if (url.protocol !== "https:") return "";
    for (const [token, v] of links)
      if (v.owner === sid && v.sos) return url.origin + "/#watch/" + token;
    return "";
  };
}
