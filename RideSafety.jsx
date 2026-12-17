import React, { useEffect, useState, useRef } from "react";
export function Watch({ api }) {
  const [state, set] = useState({});
  useEffect(() => {
    let active = true;
    const update = async () => {
      try {
        const v = await api("watch", { token: location.hash.slice(7) });
        if (active) set(v);
      } catch (e) {
        if (active) set({ error: e.message });
      }
    };
    update();
    const t = setInterval(update, 10000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);
  return (
    <main className="tracking">
      <h2>FlowCity · Shared trip</h2>
      {state.point ? (
        <>
          <p>Last update · {new Date(state.time).toLocaleTimeString()}</p>
          <h3>{state.point.map((n) => n.toFixed(5)).join(", ")}</h3>
          <a
            className="primary"
            target="_blank"
            rel="noreferrer"
            href={"https://maps.google.com/?q=" + state.point.join(",")}
          >
            Open location in Google Maps ↗
          </a>
          <p>
            Refreshes every 10 seconds. Link expires by{" "}
            {new Date(state.expires).toLocaleTimeString()}.
          </p>
        </>
      ) : (
        <p>{state.error || "Checking live location…"}</p>
      )}
    </main>
  );
}
export function RideSafety({ fix, limit, arrived, api, data, sos, stats }) {
  const [include, setInclude] = useState(false);
  const [token, setToken] = useState(""),
    [msg, say] = useState(""),
    [open, toggle] = useState(false),
    [prompt, ask] = useState("");
  const last = useRef(fix),
    over = useRef(false),
    since = useRef(0),
    check = useRef(Date.now()),
    on = useRef(true);
  const url = location.origin + "/#watch/" + token;
  useEffect(() => {
    last.current = fix;
    if (fix?.speed != null) {
      stats.current.peak = Math.max(stats.current.peak ?? 0, fix.speed);
      if (limit) {
        if (fix.speed > limit && !over.current) stats.current.overs++;
        over.current = fix.speed > limit;
      }
    }
    since.current = fix?.speed === 0 ? since.current || Date.now() : 0;
  }, [fix, limit]);
  useEffect(() => {
    on.current = true;
    const t = setInterval(() => {
      if (arrived) return;
      if (data.timer && Date.now() - check.current >= data.timer * 60000)
        ask("Safety timer · Everything okay?");
      else if (
        data.stopMinutes &&
        since.current &&
        Date.now() - since.current >= data.stopMinutes * 60000
      )
        ask("Long stop detected. Everything okay?");
    }, 3000);
    return () => {
      on.current = false;
      clearInterval(t);
    };
  }, [arrived]);
  const stop = (token) =>
    fetch("/api/sharing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop", token }),
      keepalive: true,
    }).catch(() => {});
  useEffect(() => {
    if (!token) return;
    if (arrived) {
      setToken("");
      return;
    }
    const leave = () => stop(token);
    window.addEventListener("pagehide", leave);
    const t = setInterval(async () => {
      if (!last.current) {
        setToken("");
        say("Sharing stopped. GPS unavailable.");
        return;
      }
      try {
        await api("sharing", {
          action: "pulse",
          point: last.current.point,
          token,
        });
      } catch (e) {
        setToken("");
        say(e.message);
      }
    }, 12000);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [token, arrived]);
  async function start() {
    try {
      const v = await api("sharing", {
        action: "start",
        sos: include,
        point: fix.point,
      });
      if (on.current) setToken(v.token);
      else stop(v.token);
      say("");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <div className="safetyTray">
      {!arrived && prompt ? (
        <div role="alert">
          <b>{prompt}</b>
          <button
            onClick={() => {
              check.current = Date.now();
              since.current = 0;
              ask("");
            }}
          >
            I’m safe
          </button>
          <button className="sos" onClick={sos}>
            SOS
          </button>
        </div>
      ) : (
        !arrived && (
          <>
            <button
              aria-label={token ? "Sharing" : "Share trip"}
              aria-expanded={open}
              onClick={() => toggle(!open)}
            >
              {token ? "● Sharing" : "Share trip"} {open ? "−" : "+"}
            </button>
            {open && (
              <div>
                <p>
                  Anyone with this link can see your GPS while this screen stays
                  active, for up to 2 hours.
                </p>
                {["localhost", "127.0.0.1"].includes(location.hostname) && (
                  <p>
                    Local preview only. Other devices need a public HTTPS site.
                  </p>
                )}
                {!token && location.protocol === "https:" && (
                  <label>
                    <input
                      style={{ display: "inline", width: "auto" }}
                      type="checkbox"
                      checked={include}
                      onChange={(e) => setInclude(e.target.checked)}
                    />{" "}
                    Include this link in SOS texts while sharing (requires
                    public HTTPS APP_URL)
                  </label>
                )}
                {token ? (
                  <>
                    <input
                      aria-label="Live trip link"
                      readOnly
                      value={url}
                      onFocus={(e) => e.target.select()}
                    />
                    <button
                      onClick={async () => {
                        try {
                          if (navigator.share) await navigator.share({ url });
                          else {
                            await navigator.clipboard.writeText(url);
                            say("Link copied");
                          }
                        } catch {
                          say("Select the link to share manually.");
                        }
                      }}
                    >
                      Share link
                    </button>
                    <button
                      onClick={() => {
                        setToken("");
                        say("Sharing stopped");
                      }}
                    >
                      Stop sharing
                    </button>
                  </>
                ) : (
                  <button disabled={!fix} onClick={start}>
                    {fix ? "Create live link" : "GPS required"}
                  </button>
                )}
                <small>{msg}</small>
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}
