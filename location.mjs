import defaults from "./city.json" with { type: "json" };
const overrides =
  typeof window === "undefined" ? process.env : window.flowCityConfig || {};
export const config = Object.fromEntries(
  Object.entries(defaults).map(([key, value]) => [
    key,
    overrides[key] || value,
  ]),
);
export const {
  CITY_NAME: cityName,
  CITY_STATE: state,
  CITY_COUNTRY: country,
} = config;
export const center = config.MAP_CENTER.split(",").map(Number);
export const zoomLevel = Number(config.MAP_ZOOM);
export const [south, west, north, east] =
  config.MAP_BOUNDS.split(",").map(Number);
export const inside = ([lat, lng]) =>
  lat >= south && lat <= north && lng >= west && lng <= east;
if (
  center.length !== 2 ||
  !inside(center) ||
  !Number.isInteger(zoomLevel) ||
  zoomLevel < 1 ||
  zoomLevel > 20 ||
  south >= north ||
  west >= east ||
  south < -85 ||
  north > 85 ||
  west < -180 ||
  east > 180
)
  throw Error("Invalid city map configuration");
export const forecastNote = "Prototype mode, limited " + cityName + " data";
export const title = cityName + " Urban Mobility Intelligence";
