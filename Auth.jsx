import { cityName, state } from "./location.mjs";
import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Car,
  ShieldCheck,
  Eye,
  EyeOff,
  MapPin,
} from "lucide-react";

import "./auth.css";

function page() {
  const match = location.hash.match(
    /^#\/(customer|authority)\/(login|signup|verify|recover)$/,
  );
  return match ? match[1] + "/" + match[2] : "customer/login";
}
export default function Auth({
  api,
  onLogin,
  pending,
  error,
  clear,
  brand,
  link,
}) {
  const [path, change] = useState(page);
  const [callback, consume] = useState(link);
  const [email, remember] = useState("");
  useEffect(() => {
    // Supabase confirmation links may return tokens. FlowCity uses its own HttpOnly session.
    if (/(?:access_token|refresh_token|error_description)=/.test(location.hash))
      history.replaceState(null, "", location.pathname + "#/customer/login");
    const update = () => {
      consume(null);
      change(page());
      clear();
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const [role, mode] = path.split("/"),
    authority = role === "authority";
  return (
    <main className={"access " + (authority ? "official" : "")}>
      <section className="identity">
        {brand}
        <div className="intro">
          <span className="photoKicker">
            {authority ? "Traffic operations" : "Urban mobility"}
          </span>
          <h1>
            {authority
              ? "Monitor traffic across " + cityName + "."
              : "Plan a smoother commute."}
          </h1>
          <p>
            {authority
              ? "Compare busy corridors, review forecasts and track traffic decisions."
              : "Compare routes, check live delays and estimate fuel before you leave."}
          </p>
        </div>
        <div className="photoLocation">
          <MapPin size={16} />
          {cityName} · {state}
        </div>
      </section>
      <section className="accessBody">
        <div>
          <div className="portalTabs" aria-label="Account type">
            {[
              ["customer", Car, "Customer"],
              ["authority", ShieldCheck, "Authority"],
            ].map(([value, Icon, label]) => (
              <a
                key={value}
                href={"#/" + value + "/" + mode}
                aria-current={role === value ? "page" : undefined}
              >
                <Icon size={18} />
                {label}
              </a>
            ))}
          </div>
          {callback || mode === "verify" || mode === "recover" ? (
            <EmailHelp key={path} {...{ api, role, mode, callback, email }} />
          ) : (
            <AccessForm
              key={path}
              remember={remember}
              email={email}
              {...{ role, authority, api, onLogin, pending, error, clear }}
              signup={mode === "signup"}
            />
          )}
        </div>
      </section>
    </main>
  );
}
function EmailHelp({ api, role, mode, callback, email }) {
  const [message, report] = useState(""),
    [busy, wait] = useState(false),
    [sent, done] = useState(false);
  const reset = !!callback,
    invalid =
      reset &&
      (!callback.access_token ||
        !callback.refresh_token ||
        !["signup", "recovery"].includes(callback.type));
  const verify = mode === "verify";
  const login = "#/" + role + "/login";
  async function submit(e) {
    e.preventDefault();
    if (busy || sent) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (reset && fields.password !== fields.confirm)
      return report("Passwords do not match.");
    wait(true);
    report("");
    try {
      if (reset)
        await api("new-password", {
          access_token: callback.access_token,
          refresh_token: callback.refresh_token,
          password: fields.password,
        });
      else await api("email-link", { action: mode, email: fields.email });
      done(true);
    } catch (e) {
      report(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section>
      <h2>
        {invalid
          ? "Link expired or invalid"
          : sent
            ? reset
              ? "Password updated"
              : "Check your inbox"
            : reset
              ? "Set a new password"
              : verify
                ? "Resend verification"
                : "Reset password"}
      </h2>
      {invalid ? (
        <p>
          <a href={"#/" + role + "/verify"}>
            Request another verification link
          </a>{" "}
          or <a href={"#/" + role + "/recover"}>reset your password</a>.
        </p>
      ) : sent ? (
        <p role="status">
          {reset
            ? "Sign in with your new password."
            : "If your account is eligible, a link will arrive shortly. Check spam too."}
        </p>
      ) : (
        <>
          <p>
            {reset
              ? callback.type === "signup"
                ? "Email confirmed. You can change your password here or continue to login."
                : "Choose a unique password you do not use anywhere else."
              : verify
                ? "Check your inbox and spam first. Use the latest confirmation email if you already received one."
                : "Enter your account email to request a password reset link."}
          </p>
          <form onSubmit={submit}>
            {reset ? (
              <>
                <label>
                  New password
                  <input
                    type="password"
                    name="password"
                    required
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </label>
                <label>
                  Confirm new password
                  <input
                    type="password"
                    name="confirm"
                    required
                    autoComplete="new-password"
                  />
                </label>
              </>
            ) : (
              <label>
                Email
                <input
                  type="email"
                  name="email"
                  required
                  defaultValue={email}
                  autoComplete="email"
                />
              </label>
            )}
            {message && <p role="alert">{message}</p>}
            <button className="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : reset
                  ? "Update password"
                  : verify
                    ? "Resend confirmation"
                    : "Send reset link"}
            </button>
          </form>
        </>
      )}
      <p className="other">
        <a href={login}>Back to login</a>
      </p>
    </section>
  );
}
function AccessForm({
  remember,
  email,
  role,
  authority,
  api,
  onLogin,
  pending,
  error,
  clear,
  signup,
}) {
  const [visible, reveal] = useState(false),
    [message, report] = useState("");
  const label = authority ? "Authority" : "Customer";
  const other = "#/" + role + "/" + (signup ? "login" : "signup");
  async function submit(e) {
    e.preventDefault();
    if (pending) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    remember(fields.email);
    clear();
    report("");
    if (!signup) return onLogin({ ...fields, role });
    if (fields.password !== fields.confirm)
      return report("Passwords do not match.");
    delete fields.confirm;
    return onLogin({ ...fields, role }, "signup");
  }
  return (
    <>
      <h2>
        {label} {signup ? "sign up" : "login"}
      </h2>
      <p>
        {authority
          ? signup
            ? "View traffic immediately. Saving official reviews requires approval."
            : "Sign in to view the traffic dashboard."
          : signup
            ? "Create your personal commuter account."
            : "Sign in to plan your next trip."}
      </p>
      <form onSubmit={submit}>
        {signup && (
          <>
            <label>
              Full name (optional)
              <input
                name="name"
                minLength={2}
                maxLength={80}
                autoComplete="name"
                placeholder="Your name"
              />
            </label>
            {authority && (
              <label>
                Department (optional)
                <input
                  name="department"
                  minLength={2}
                  maxLength={100}
                  autoComplete="organization"
                  placeholder="Department or agency"
                />
              </label>
            )}
          </>
        )}
        <label>
          {authority ? "Work email" : "Email"}
          <input
            name="email"
            defaultValue={email}
            required
            type="email"
            autoComplete="username"
            maxLength={254}
            placeholder="you@example.com"
          />
        </label>
        <label>
          Password
          <div className="passwordBox">
            <input
              name="password"
              required
              type={visible ? "text" : "password"}
              minLength={signup ? 10 : 1}
              maxLength={signup ? 128 : undefined}
              autoComplete={signup ? "new-password" : "current-password"}
              placeholder={
                signup ? "At least 10 characters" : "Enter your password"
              }
            />
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => reveal(!visible)}
            >
              {visible ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
        </label>
        {signup && (
          <label>
            Confirm password
            <input
              name="confirm"
              required
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Repeat your password"
            />
          </label>
        )}
        {(message || error) && <p role="alert">{message || error}</p>}
        <button className="primary" disabled={pending}>
          {pending ? "Please wait…" : signup ? "Create account" : "Sign in"}{" "}
          <ArrowRight size={18} />
        </button>
      </form>
      {(!signup || message) && (
        <div className="helpLinks">
          {error?.includes("Verify your email") && (
            <a href={"#/" + role + "/verify"}>Resend verification</a>
          )}
          <a href={"#/" + role + "/recover"}>Forgot password?</a>
        </div>
      )}
      <p className="other">
        {signup ? "Already registered?" : "New to FlowCity?"}{" "}
        <a href={other}>{signup ? "Sign in" : "Sign up"}</a>
      </p>
    </>
  );
}
