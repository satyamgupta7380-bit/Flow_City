import {
  cityName,
  country,
  south,
  west,
  north,
  east,
  inside,
  zoomLevel,
} from "./location.mjs";
import { lookup, localSuggestions, localHospitals } from "./locations.mjs";
import { decode } from "./engine.mjs";
const {
  GOOGLE_MAPS_KEY: key,
  GOOGLE_ROADS_KEY: roads,
  TOMTOM_KEY: tom,
} = process.env;
async function request(url, opts) {
  let res = await fetch(url, { ...opts, signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const reason = data?.error?.details?.find((d) => d.reason)?.reason;
    const code = /^[A-Z_]{3,64}$/.test(reason) ? reason : String(res.status);
    const err = Error("Provider unavailable");
    err.providerCode = code;
    throw err;
  }
  return res;
}
async function google(host, body, mask) {
  return (
    await request("https://" + host, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": mask,
      },
      body: JSON.stringify(body),
    })
  ).json();
}
function googleSteps(legs) {
  let offset = 0;
  const steps = [];
  for (const leg of legs || [])
    for (const step of leg.steps || []) {
      const nav = step.navigationInstruction;
      if (nav?.instructions)
        steps.push({ text: nav.instructions, offset, maneuver: nav.maneuver });
      offset += step.distanceMeters || 0;
    }
  return steps;
}
function estimateToll(advisory) {
  const prices = advisory?.tollInfo?.estimatedPrice;
  if (!prices?.length || prices.some((p) => p.currencyCode !== "INR"))
    return null;
  const total = prices.reduce(
    (v, p) => v + Number(p.units || 0) + Number(p.nanos || 0) / 1e9,
    0,
  );
  return Number.isFinite(total) && total >= 0 ? Math.round(total) : null;
}
async function googleDirections(from, to, languageCode, tolls) {
  const { routes = [] } = await google(
    "routes.googleapis.com/directions/v2:computeRoutes",
    {
      origin: Array.isArray(from)
        ? { location: { latLng: { latitude: from[0], longitude: from[1] } } }
        : { address: from },
      destination: Array.isArray(to)
        ? { location: { latLng: { latitude: to[0], longitude: to[1] } } }
        : { address: to },
      travelMode: "DRIVE",
      languageCode,
      routingPreference: "TRAFFIC_AWARE_OPTIMAL",
      computeAlternativeRoutes: true,
      extraComputations: tolls
        ? ["TRAFFIC_ON_POLYLINE", "TOLLS"]
        : ["TRAFFIC_ON_POLYLINE"],
    },
    "routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.travelAdvisory.speedReadingIntervals,routes.travelAdvisory.tollInfo,routes.description,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters",
  );
  if (!routes.length) throw Error("No routes");
  return routes.map((r, i) => ({
    provider: "Google",
    live: true,
    name: r.description || "Route " + (i + 1),
    pts: decode(r.polyline.encodedPolyline),
    km: r.distanceMeters / 1000,
    min: Math.max(1, Math.ceil(parseFloat(r.duration) / 60)),
    base: Math.ceil(parseFloat(r.staticDuration) / 60),
    segments: r.travelAdvisory?.speedReadingIntervals || [],
    toll: estimateToll(r.travelAdvisory),
    steps: googleSteps(r.legs),
  }));
}
// Avoid repeated denied Google requests across concurrent corridor refreshes.
let retryGoogleAt = 0;
let staticReadyUntil = 0,
  checkingStatic;
async function verifyBaseMap(point) {
  if (Date.now() < staticReadyUntil) return;
  checkingStatic ??= map(...point, zoomLevel, "Google")
    .then(() => {
      staticReadyUntil = Date.now() + 1800000;
    })
    .finally(() => {
      checkingStatic = null;
    });
  await checkingStatic;
}
const rectangle = {
  low: { latitude: south, longitude: west },
  high: { latitude: north, longitude: east },
};
const tomArea = {
  countrySet: country,
  topLeft: north + "," + west,
  btmRight: south + "," + east,
};
async function tomRequest(path, params) {
  return request(
    "https://api.tomtom.com/" +
      path +
      "?" +
      new URLSearchParams({ ...params, key: tom }),
  );
}
async function locate(address) {
  if (Array.isArray(address)) return address;
  const result = await (
    await tomRequest(
      "search/2/geocode/" + encodeURIComponent(address.trim()) + ".json",
      { limit: 1, ...tomArea },
    )
  ).json();
  const point = result.results?.[0]?.position;
  if (!point || !inside([point.lat, point.lon])) throw Error("No routes");
  return [point.lat, point.lon];
}
function waypoint(value) {
  if (
    typeof value !== "string" ||
    !/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(value.trim())
  )
    return value;
  const [lat, lng] = value.split(",").map(Number);
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? [lat, lng] : value;
}
export async function directions(from, to, summary = false, language = "en") {
  const resolve = (v) => lookup(v) || waypoint(v);
  from = resolve(from);
  to = resolve(to);
  if (Array.isArray(to) && !inside(to))
    throw Error("Destination outside service area");
  const qualify = (v) =>
    Array.isArray(v) || v.toLowerCase().includes(cityName.toLowerCase())
      ? v
      : v + ", " + cityName + ", " + country;
  from = qualify(from);
  to = qualify(to);
  if (Date.now() >= retryGoogleAt) {
    try {
      const routes = await googleDirections(from, to, language, !summary);
      if (
        !inside(routes[0].pts.at(-1)) ||
        (typeof from === "string" && !inside(routes[0].pts[0]))
      )
        throw Error("No routes");
      if (tom) await verifyBaseMap(routes[0].pts[0]);
      return routes;
    } catch (e) {
      if (!tom || e.message === "No routes") throw e;
      if (e.providerCode) retryGoogleAt = Date.now() + 120000;
    }
  }
  const [start, end] = await Promise.all([locate(from), locate(to)]);
  if (String(start) === String(end)) throw Error("No routes");
  const params = {
    traffic: true,
    computeTravelTimeFor: "all",
    maxAlternatives: summary ? 0 : 2,
    sectionType: "traffic",
  };
  if (!summary) params.instructionsType = "text";
  const data = await (
    await tomRequest(
      "routing/1/calculateRoute/" + start + ":" + end + "/json",
      params,
    )
  ).json();
  if (!data.routes?.length) throw Error("No routes");
  return data.routes.map((route, i) => {
    const s = route.summary,
      instructions = route.guidance?.instructions || [];
    const road = instructions
      .filter((a) => a.street)
      .sort(
        (a, b) => (b.travelTimeInSeconds || 0) - (a.travelTimeInSeconds || 0),
      )[0]?.street;
    return {
      provider: "TomTom",
      live: true,
      name: "Route " + (i + 1) + (road ? " · " + road : ""),
      pts: route.legs[0].points.map((p) => [p.latitude, p.longitude]),
      km: s.lengthInMeters / 1000,
      min: Math.max(1, Math.ceil(s.travelTimeInSeconds / 60)),
      base: Math.ceil(
        (s.noTrafficTravelTimeInSeconds ?? s.travelTimeInSeconds) / 60,
      ),
      segments: (route.sections || [])
        .filter((q) => q.sectionType === "TRAFFIC")
        .map((q) => ({
          startPolylinePointIndex: q.startPointIndex,
          endPolylinePointIndex: q.endPointIndex,
          speed: q.magnitudeOfDelay >= 3 ? "TRAFFIC_JAM" : "SLOW",
        })),
      steps: instructions
        .filter((a) => a.message)
        .map((a) => ({
          text: a.message,
          offset: a.routeOffsetInMeters || 0,
          maneuver: a.maneuver,
        })),
    };
  });
}
export async function incidents() {
  if (!tom) return null;
  const params = new URLSearchParams({
    key: tom,
    bbox: [west, south, east, north].join(","),
    fields:
      "{incidents{geometry{coordinates},properties{iconCategory,magnitudeOfDelay,from,to,events{description}}}}",
    language: "en-GB",
    categoryFilter: "1,6,8",
    timeValidityFilter: "present",
  });
  const data = await (
    await request(
      "https://api.tomtom.com/traffic/services/5/incidentDetails?" + params,
    )
  ).json();
  return (data.incidents || [])
    .filter((a) => a.geometry?.coordinates?.length)
    .map(({ geometry: g, properties: p }) => ({
      category: p.iconCategory,
      severity: p.magnitudeOfDelay,
      line: g.coordinates.map(([x, y]) => [y, x]),
      name: p.events?.[0]?.description || "Traffic alert",
      detail: [p.from, p.to].filter(Boolean).join(" to "),
      point: [...g.coordinates[0]].reverse(),
    }));
}
export async function hospitals(latitude, longitude, type = "hospital") {
  const point = [latitude, longitude];
  const backup =
    type === "hospital" && inside(point) ? localHospitals(point) : [];
  const data = await google(
    "places.googleapis.com/v1/places:searchNearby",
    {
      includedTypes: [type],
      maxResultCount: 5,
      rankPreference: "DISTANCE",
      locationRestriction: {
        circle: { center: { latitude, longitude }, radius: 10000 },
      },
    },
    "places.displayName,places.formattedAddress,places.googleMapsUri,places.location",
  ).catch((e) => {
    if (backup.length) return {};
    throw e;
  });
  const matches = (data.places || [])
    .filter(
      (p) =>
        !inside(point) || inside([p.location?.latitude, p.location?.longitude]),
    )
    .map((p) => ({
      name: p.displayName.text,
      address: p.formattedAddress,
      url: p.googleMapsUri,
    }));
  if (!backup.length) return matches;
  const names = new Set(matches.map((x) => x.name.toLowerCase()));
  return [
    ...matches.filter((x) => /hospital|medical college/i.test(x.name)),
    ...backup.filter((x) => !names.has(x.name.toLowerCase())),
  ];
}
export async function limit(lat, lng) {
  if (!roads) return null;
  let data = await (
    await request(
      "https://roads.googleapis.com/v1/speedLimits?path=" +
        lat +
        "," +
        lng +
        "&key=" +
        roads,
    )
  ).json();
  let s = data.speedLimits?.[0];
  return s
    ? Math.round(s.speedLimit * (s.units === "MPH" ? 1.609344 : 1))
    : null;
}
export async function map(lat, lng, zoom, provider, width = 640, height = 520) {
  if (provider === "TomTom" && tom) {
    const response = await tomRequest("map/1/staticimage", {
      center: lng + "," + lat,
      zoom,
      width,
      height,
      format: "png",
    });
    return Buffer.from(await response.arrayBuffer());
  }
  let res = await request(
    `https://maps.googleapis.com/maps/api/staticmap?size=${width}x${height}&scale=2&center=` +
      lat +
      "," +
      lng +
      "&zoom=" +
      zoom +
      "&key=" +
      key,
  );
  if (!res.headers.get("content-type")?.startsWith("image/")) throw Error();
  return Buffer.from(await res.arrayBuffer());
}

export async function suggest(input) {
  const local = localSuggestions(input);
  const merge = (items = [], provider) => ({
    items: [...new Set([...local, ...items])].slice(0, 7),
    provider: items.length ? provider : "OpenStreetMap",
  });
  if (lookup(input)) return merge();
  try {
    const data = await google(
      "places.googleapis.com/v1/places:autocomplete",
      {
        input,
        languageCode: "en",
        regionCode: country.toLowerCase(),
        includedRegionCodes: [country.toLowerCase()],
        locationRestriction: { rectangle },
      },
      "suggestions.placePrediction.text.text",
    );
    const items = (data.suggestions || [])
      .map((s) => s.placePrediction?.text?.text)
      .filter(Boolean);
    if (items.length || !tom) return merge(items, "Google Maps");
  } catch (e) {
    if (!tom) {
      if (local.length) return merge();
      throw e;
    }
  }
  try {
    const data = await (
      await tomRequest(
        "search/2/search/" + encodeURIComponent(input) + ".json",
        { typeahead: true, limit: 5, ...tomArea },
      )
    ).json();
    return merge(
      (data.results || [])
        .filter((r) => inside([r.position?.lat, r.position?.lon]))
        .map((r) =>
          [r.poi?.name, r.address?.freeformAddress].filter(Boolean).join(", "),
        )
        .filter(Boolean),
      "TomTom",
    );
  } catch (e) {
    if (local.length) return merge();
    throw e;
  }
}
