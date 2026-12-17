import React, { useState, useEffect, useId } from "react";
import { MapPin, Phone } from "lucide-react";

export function Address({ api, value, near, change, label, placeholder }) {
  const [typing, type] = useState(false),
    [result, set] = useState(null),
    [index, pick] = useState(-1);
  const id = useId();
  const query = value.trim();
  const open = typing && query.length >= 3;
  useEffect(() => {
    set(null);
    pick(-1);
    if (!open) return;
    let active = true;
    const timer = setTimeout(
      () =>
        api("suggest", { query, near })
          .then((data) => {
            if (active) set(data);
          })
          .catch(() => {
            if (active) set({ items: [], error: true });
          }),
      300,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query, near]);
  const options = result?.items || [];
  function select(text) {
    change(text);
    type(false);
  }
  return (
    <>
      <input
        required
        aria-label={label}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={index >= 0 ? id + "-" + index : undefined}
        placeholder={placeholder}
        value={value}
        maxLength={159}
        onFocus={(e) => {
          if (value === "Current location") e.target.select();
        }}
        onBlur={() => type(false)}
        onChange={(e) => {
          type(true);
          change(e.target.value);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "Escape") {
            e.preventDefault();
            type(false);
          }
          if (!options.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n =
              e.key === "ArrowDown"
                ? (index + 1) % options.length
                : index <= 0
                  ? options.length - 1
                  : index - 1;
            pick(n);
            document
              .getElementById(id + "-" + n)
              ?.scrollIntoView({ block: "nearest" });
          }
          if (e.key === "Enter" && index >= 0) {
            e.preventDefault();
            select(options[index]);
          }
        }}
      />
      {open && (
        <div
          className="addressMenu"
          id={id}
          role="listbox"
          aria-label={label + " suggestions"}
        >
          {options.map((v, i) => (
            <div
              role="option"
              key={i}
              id={id + "-" + i}
              aria-selected={index === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.preventDefault();
                select(v);
              }}
            >
              <MapPin size={16} />
              {v}
            </div>
          ))}
          <small>
            {!result
              ? "Searching…"
              : result.error
                ? "Suggestions unavailable. Enter a full address."
                : options.length
                  ? result.provider
                  : "No matches. Try adding a city."}
          </small>
        </div>
      )}
    </>
  );
}

export function Contact({ api }) {
  const [saved, set] = useState(null),
    [extra, setExtra] = useState([]),
    [phone, edit] = useState(""),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    api("contact")
      .then((data) => {
        set(data);
        edit(data.phone);
        setExtra(data.extra || []);
      })
      .catch(() =>
        say("Could not load contact. Reopen your account to retry."),
      );
  }, []);
  async function save(value) {
    wait(true);
    say("");
    try {
      const data = await api("contact", {
        phone: value,
        ...(value && extra.some((x) => x?.trim())
          ? { extra: extra.filter((x) => x?.trim()) }
          : {}),
      });
      set(data);
      setExtra(data.extra || []);
      edit(data.phone);
      say(data.phone ? "Emergency contact saved." : "Contact removed.");
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="contactBox"
      onSubmit={(e) => {
        e.preventDefault();
        save(phone);
      }}
    >
      <label>
        <Phone size={16} /> Emergency contact
        <input
          type="tel"
          required
          autoComplete="off"
          maxLength={24}
          placeholder="+91 98765 43210"
          value={phone}
          onChange={(e) => {
            edit(e.target.value);
            say("");
          }}
        />
      </label>
      {[0, 1].map((i) => (
        <label key={i}>
          Additional contact {i + 1} (optional)
          <input
            type="tel"
            maxLength={24}
            value={extra[i] || ""}
            onChange={(e) => {
              const next = [...extra];
              next[i] = e.target.value;
              setExtra(next);
              say("");
            }}
          />
        </label>
      ))}
      <p>
        All saved numbers receive SOS calls and messages. Removing the primary
        clears all contacts. Use a trusted contact who agrees to receive your
        location.{" "}
        {saved
          ? saved.enabled
            ? "SOS requests an automated voice call immediately and a location SMS once GPS is available. Trial recipients must be verified in Twilio."
            : "Automatic calls and SMS require Twilio setup. You can still open Messages with this number."
          : "Loading…"}
      </p>
      <div className="locationRow">
        <button disabled={busy || !saved || !phone.trim()}>
          {busy ? "Saving…" : "Save contact"}
        </button>
        {saved?.phone && (
          <button type="button" onClick={() => save("")} disabled={busy}>
            Remove
          </button>
        )}
      </div>
      <span role="status">{msg}</span>
    </form>
  );
}
