const valid = /^\+[1-9]\d{7,14}$/;
export function phoneNumber(input) {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[ ()-]/g, "");
  const number = /^[6-9]\d{9}$/.test(digits) ? "+91" + digits : digits;
  return valid.test(number) ? number : null;
}
export function smsEnabled(env) {
  return (
    /^AC[a-f0-9]{32}$/i.test(env.TWILIO_ACCOUNT_SID || "") &&
    !!env.TWILIO_AUTH_TOKEN &&
    valid.test(env.TWILIO_FROM_NUMBER || "")
  );
}
export async function sendSOS(env, phone, lat, lng, liveLink = "") {
  if (
    !smsEnabled(env) ||
    !valid.test(phone) ||
    !Number.isFinite(lat) ||
    Math.abs(lat) > 90 ||
    !Number.isFinite(lng) ||
    Math.abs(lng) > 180
  )
    throw Error("Invalid SOS");

  const body =
    "FlowCity SOS! I need help. Please contact me immediately. My location: https://maps.google.com/?q=" +
    lat.toFixed(6) +
    "," +
    lng.toFixed(6) +
    (liveLink ? " Live trip: " + liveLink : "");
  return submit(env, phone, "Messages", { Body: body });
}
export async function callSOS(env, phone) {
  if (
    !smsEnabled(env) ||
    !valid.test(phone) ||
    phone === env.TWILIO_FROM_NUMBER
  )
    throw Error("Invalid SOS call");
  return submit(env, phone, "Calls", {
    Timeout: "25",
    TimeLimit: "60",
    Twiml:
      '<Response><Say voice="Polly.Aditi" language="hi-IN" loop="2">यह फ़्लो सिटी का इमरजेंसी अलर्ट है। आपके किसी परिचित ने मदद माँगी है। वे मुसीबत में हैं। कृपया उन्हें तुरंत फ़ोन करें और उनकी मदद करें। लोकेशन के लिए अपने मैसेज भी देखें।</Say><Hangup/></Response>',
  });
}
export async function sendAssignment(env, phone, { id, category, priority }) {
  if (
    !smsEnabled(env) ||
    !valid.test(phone) ||
    phone === env.TWILIO_FROM_NUMBER
  )
    return "disabled";
  return submit(env, phone, "Messages", {
    Body:
      "FlowCity: " +
      priority +
      " " +
      category +
      " case " +
      id.slice(0, 8).toUpperCase() +
      " assigned to your team. Sign in to Team inbox to review.",
  });
}
async function submit(env, phone, resource, fields) {
  const sid = env.TWILIO_ACCOUNT_SID;
  const response = await fetch(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      sid +
      "/" +
      resource +
      ".json",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization:
          "Basic " +
          Buffer.from(sid + ":" + env.TWILIO_AUTH_TOKEN).toString("base64"),
      },
      body: new URLSearchParams({
        From: env.TWILIO_FROM_NUMBER,
        To: phone,
        ...fields,
      }),
    },
  );
  if (!response.ok) {
    const { code } = await response.json().catch(() => ({}));
    if (code === 21219 || code === 21608) return "unverified";
    return "failed";
  }
  const result = await response.json();
  if (!result.sid) return "unknown";
  if (resource === "Calls")
    return ["queued", "initiated", "ringing", "in-progress"].includes(
      result.status,
    )
      ? "requested"
      : "failed";
  return ["accepted", "queued", "sending", "sent", "delivered"].includes(
    result.status,
  )
    ? result.status
    : "failed";
}
