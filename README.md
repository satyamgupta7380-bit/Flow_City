# Indore Urban Mobility Intelligence · FlowCity

A local React and Express urban mobility project. Node 24+ and Python 3.10+ are recommended. The traffic predictor uses the standard library. See [Vehicle Detection](VEHICLE_DETECTION.md) for the authority dashboard’s YOLO dependencies, setup, APIs and tests. Tested on Windows with Node 26 and Python 3.13.

## Start the demo

Open PowerShell in the project folder. Use DEMO_MODE=true for demo data. Keep the configured live .env private. For a fresh checkout run `npm.cmd ci` and `Copy-Item .env.example .env` only if .env does not exist.

Run `npm.cmd run dev` to build and start. Open http://127.0.0.1:3000. Stop with Ctrl+C. After a build you can use `npm.cmd start`. Rebuild after editing the frontend. Restart Node after changing .env.

1. Open Route planner from Home, select two places and compare the recommendations. Refresh simulates a traffic change. Start trip plays a one-minute journey in demo mode.
2. Under My vehicle choose a profile and preferred route. Fuel or electricity, cost and tailpipe emissions use your own efficiency settings. Google toll estimates in INR can be edited per route. History uses the planned toll even if the trip ends early or reroutes.
3. Use Profile menu to switch to the authority demo. Moderate reports, publish temporary notices, review AI suggestions and export PDF or Excel from Analytics & reports. Demo records reset on restart. Keep demo mode local.

## Using the dashboard

- Supabase handles authentication, role grants, contacts and authority reviews. The server creates flowcity.sqlite for profiles, journeys, traffic samples and community events. Set FLOWCITY_DB to a private persistent path before launching to change it. Keep the file and its backups private. Medical notes are optional, stored as plain text and excluded from public links and SOS. Avoid entering sensitive data on a shared device.
- In Safety centre choose up to three consenting contacts, optional authority location sharing and check-in reminders. Authority SOS snapshots expire after 30 minutes or when cleared with I’m safe. Check-ins are on-screen prompts only and require the trip screen to remain active. Stop prompts require a reported zero GPS speed.
- During live navigation choose Share trip and create a link. A viewer needs the full link including its fragment. Anyone holding it can view the latest GPS coordinate. Stop sharing, arrival, session expiry, server restart or 90 seconds without an update invalidate it. The maximum link duration is two hours, subject to the one-hour login session. When disconnected a stop request may not arrive immediately.
- For sharing across devices, serve the app on HTTPS, set APP_URL to the public HTTPS origin in .env and restart. Enable inclusion in SOS texts when creating a link if desired. Localhost links only work on the same machine. Use Chrome's Install option on a supported device. Offline mode only displays connection information.
- Profile & settings offers English or Hindi menus and navigation. Google supplies directions in the requested language. Some pages and fallback providers remain in English. Browser speech support varies.
- The scheduled trip departure comparison uses nearby hours within the 24-hour forecast. Reminders are shown inside the open app. Forecasts use illustrative training data. Historical analytics use observed samples collected while the city view is in use. An unusual congestion flag requires at least five older nearby-hour readings and a rise of 20 percentage points over their mean.

## Live setup

All credentials belong in the root **.env** file read by Express. Leave .env.example empty of credentials. Do not use VITE_ prefixes, publish .env, or serve the project folder. This folder is under OneDrive, so check your sync settings before entering real secrets. For deployment use a private environment or secret store. The browser only needs the Express origin.

1. In [Supabase](https://supabase.com/dashboard) create a project. Run all of [schema.sql](schema.sql) in SQL Editor. Set SUPABASE_URL to the project URL and SUPABASE_SERVICE_ROLE_KEY to the server secret key or legacy service_role key. Never use this key in a browser.
2. Use email/password authentication. Both Customer and Authority signup create a Supabase Auth user and start an app session immediately. Find accounts in Authentication → Users. Each email belongs to one portal. Name and department are optional. The server sets the portal in app metadata. No additional tables or email configuration are needed for new registrations.

   This project auto-confirms new addresses. Anyone can claim an unused email, so the confirmation timestamp does not prove ownership. Verify identity and account control independently before granting official review permissions with [approve-authority.sql](approve-authority.sql). New Authority users get a read-only traffic dashboard without any internal decisions. Existing users retain their password and permissions.

   Password recovery and older unconfirmed accounts still use email. For those links configure SMTP and allow the app URL in Supabase Authentication → URL Configuration. Use APP_URL in .env for a different public origin.

   To bootstrap an existing verified staff account manually, copy its UUID and run this in SQL Editor after substituting the ID.

   ```sql
   insert into public.authorities (user_id)
   values ('REPLACE-WITH-AUTHORITY-UUID') on conflict do nothing;
   ```

   Sign out and back in after a role change. A server restart clears all sessions immediately. Live reviews persist in Supabase. Each corridor keeps the latest decision.
3. Create a [Google Cloud project](https://console.cloud.google.com/), enable billing, enable **Routes API**, **Maps Static API** and **Places API (New)**. Put the server key in GOOGLE_MAPS_KEY. Restrict it to these APIs and the backend's public outbound IP where supported. For local development this is the public IP of your internet connection. Configure quotas and billing alerts. Routes supplies durations, alternatives and traffic intervals. No separate Directions, Distance Matrix, JavaScript Maps or AI key is used. Maps Static provides a server-fetched image with zoom buttons.
4. Optional incident alerts use [TomTom Traffic Incident Details](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-incidents/incident-details). Create an application with Traffic access and put its key in TOMTOM_KEY. The feed covers a box around the fastest route's midpoint, so some incidents along long trips may be missed.
5. Optional speed alerts require [Google Roads Speed Limits access](https://developers.google.com/maps/documentation/roads/speed-limits). Only enter GOOGLE_ROADS_KEY if your account is eligible. Enable Roads API and restrict that server key. Without coverage or a speed reading the app cannot warn you. Always follow posted signs. GPS and sharing require localhost or HTTPS and browser permissions. Live navigation sends location to the backend and relevant map providers for map centering, nearby search, speed checks and off-route recalculation. Keep the tab visible. Start trip follows the selected route using browser GPS. A fix with accuracy within 80 m enables tracking. If the fix is more than 85 m off the route, the app requests directions from that location, retaining the route category when possible. Remaining time is estimated from route progress. Visible active trips with GPS and four or more minutes remaining check every two minutes for a different road that may save at least three minutes. Review the estimate before choosing the alternative. Voice prompts start automatically on supported browsers. Use the speaker button to mute. The arrow follows GPS heading or the route bearing if heading is unavailable. Use Directions for the full list or to switch to Google Maps. End trip stops GPS tracking.
6. Set DEMO_MODE=false and restart. Leave PYTHON=python if it works, otherwise supply the full Python executable path. Enter a full address with city in each box. Test both accounts, directions, map, forecasts, incident availability, hospital lookup and PDF or Excel export. Check the browser network panel for same-origin API requests. No provider credential should appear there.

## Interpretation and limits

When Google Routes or Static Maps is unavailable and TOMTOM_KEY is configured, the planner can use TomTom for live routing, geocoding, map images and incidents. Authorize those services on the TomTom account. Both providers may charge for requests. The server tests Google Static Maps on the first successful Google route when fallback is configured and periodically rechecks availability. It retries denied Google access after two minutes. TomTom receives trip endpoints during fallback. The [location catalogue](OSM_SOURCES.md) uses OpenStreetMap features. Address search uses the configured city bounds. Blue shows the selected route and orange/red lines show reported delays. The incident list prioritizes nearby accidents and closures and displays up to 20 entries. Live predictions still use the experimental daily profile. The fallback does not replace Google hospital search or speed limits.

- The live planner draws the returned routes and speed intervals using [Google Routes](https://developers.google.com/maps/documentation/routes/traffic_on_polylines). Google may return a single route. Several categories may select it. Google Maps opened externally computes its own route between the endpoints.
- Fastest minimises traffic duration. Safer minimises delay percentage plus a penalty per nearby incident. This proxy is not crash-risk prediction. Eco minimises estimated energy use based on distance and your mileage. Bike profiles still use driving directions.
- Congestion is excess travel time divided by traffic duration. The live heatmap and dashboard sample five Indore corridors defined in engine.mjs. Each active five-minute snapshot can trigger five route calls. Planner polling, map zoom, GPS lookups and hospital searches can also incur charges.
- predict.py uses distance-weighted nearest neighbours over a synthetic 24-hour IST profile with a decaying adjustment for current congestion. The AI pick adjusts duration by half the predicted fractional change in congestion over the next hour. Authority suggestions use thresholds on that forecast. Replace the synthetic examples with licensed observations and evaluate on held-out dates before operational use. Day, week and month reports aggregate samples. Escalation only records a decision.
- This is a single-server prototype. Sessions expire after one hour and live in process memory. For public hosting use HTTPS, NODE_ENV=production, a shared session store for multiple instances, appropriate proxy and quota controls, privacy disclosures and provider attribution checks. Never expose the dev project directory.

## Verification

Run `npm.cmd test`. Run `npm.cmd run build` followed by `node smoke.mjs` with Chrome installed to test the interface on a temporary local demo server. The smoke test writes desktop and mobile screenshots in the OS temp directory. These tests do not call paid services.

## Emergency contact and SOS

In live mode open Account → Emergency contact. Save up to three consenting recipients in international format. A ten-digit Indian mobile number gets +91 automatically. The server stores the number in the signed-in user's Supabase app metadata. Remove clears it. No SQL migration is needed.

To enable automatic SMS, fill TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER in the server .env and restart the server. Use a Twilio SMS sender in international format with permission to message your destination. Check [Twilio messaging](https://www.twilio.com/docs/messaging/api/message-resource) and [India guidelines](https://www.twilio.com/en-us/guidelines/in/sms) for sender and destination restrictions. Carrier fees and restrictions may apply. Keep credentials private. Before opening public registration on a paid gateway, set provider spending controls and implement recipient verification.

SOS immediately requests an automated voice call to each saved contact, including when GPS is unavailable. The call plays a fixed alert and does not connect two people. Call acceptance does not establish that anyone answered. SOS also requests a fresh browser location. Keep the dialog open until GPS resolves. With a saved number and configured provider, the server automatically submits one SMS per contact including the location link. Repeat requests for the same user or recipient are suppressed for 60 seconds per server process. Queued means delivery is unconfirmed. Without GPS the app offers manual sharing. If SMS setup is missing, use Open in Messages and send manually. SOS does not dispatch emergency services.

Address suggestions use Google Places Autocomplete (New), with TomTom fallback. After three characters, the server sends the query and optional location bias to the provider. Suggestions may incur provider charges.

## Authority team notifications

1. Each approved officer opens Authority → Team inbox and follows their team. For a custom name, use Follow custom team before the first assignment. All approved officers can view the shared queues and private case details. Following controls alerts and acknowledgement, not access rights.
2. In Incident management choose the team and save. A new assignment appears in Team inbox. Followers see a badge and a brief alert on their next visible dashboard refresh (every 15 seconds). Acknowledgement records the officer and time for everyone. Reassigning replaces the previous active assignment. Closing the case removes it from the active inbox. Existing assignments from before installation do not send retrospective alerts.
3. In Authority → Team inbox → My team alerts, choose Add number or Edit number for the team. For a new team, follow its name first. Enter a consenting duty phone and save. Ten-digit Indian mobiles use +91. Use international format elsewhere. Remove disables SMS even if the old .env file still lists a number. The next assignment uses the saved setting without a restart. Saving does not send a test message.
4. Approved officers can replace the number. Only the last four digits are shown. Team phones are stored in the server SQLite database, so keep the database and backups private. Twilio credentials remain in .env. TEAM_SMS_JSON is an optional initial fallback for teams without dashboard changes.

One number per team. Case and repeated whitespace are ignored when matching names. Check Team inbox for SMS configured. The case ID prefix, priority and incident category go into the SMS. Notes, location and officer names stay out of it. A queued SMS is not proof of delivery. Check provider logs for failed or unknown requests. The app does not retry automatically. Charges and trial restrictions apply. Never use real service numbers for testing. Demo mode only uses in-app alerts.

## Map data and type

Street network and place data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). See [Indore setup and verification](INDORE.md).

Manrope is served locally via Fontsource under the SIL Open Font License.
