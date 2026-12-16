// ---------------------------------------------------------------------------
// Care: ideal ranges, sensors of a plant and its state
// ---------------------------------------------------------------------------
import { PlantArt } from "./plants.js";
import { domainOf, norm, num, toNum, valid } from "./helpers.js";

// Ideal soil moisture (%) and pot temperature (°C) by kind of plant; a plant's own min_/max_ options win.
export const CARE = {
  succulent: { moisture: [10, 40], temperature: [8, 35] },
  tropical: { moisture: [30, 60], temperature: [15, 32] },
  humid: { moisture: [40, 70], temperature: [15, 30] },
  mediterranean: { moisture: [15, 45], temperature: [0, 38] },
  edible: { moisture: [35, 65], temperature: [8, 35] },
  garden: { moisture: [30, 60], temperature: [-5, 35] },
  tender: { moisture: [30, 60], temperature: [7, 35] },
};
const KIND_OF = {
  succulent: "cactus aloe echeveria haworthia crassula cactus-boule agave sansevieria zamioculcas yucca",
  humid: "calathea fougere spathiphyllum alocasia dionee begonia anthurium cyclamen bromelia hortensia",
  mediterranean: "olivier citronnier oranger lavande romarin thym sauge laurier-rose palmier figuier",
  edible: "tomate basilic piment poivron courgette laitue persil ciboulette menthe fraisier framboisier myrtille",
  garden: "rosier geranium tournesol petunia tulipe agapanthe dahlia marguerite fuchsia pensee camelia jasmin erable-japon bambou buis graminee",
  tender: "hibiscus bougainvillier",
};
export const careKind = (key) => {
  for (const [kind, keys] of Object.entries(KIND_OF)) if (keys.split(" ").includes(key)) return kind;
  return "tropical";
};

// The plant type named in a free text (an entity's or a device's name): "Monstera du salon" is a monstera.
export const guessType = (text) => {
  const n = norm(text);
  if (!n) return null;
  let best = null;
  for (const p of PlantArt.list)
    for (const label of [p.fr, p.en, p.key.replace(/-/g, " ")]) {
      const l = norm(label);
      if (l.length > 2 && n.includes(l) && (!best || l.length > best.len)) best = { key: p.key, len: l.length };
    }
  return best?.key ?? null;
};

// The entities of each device, indexed once per entity registry (Home Assistant hands a new object when it changes).
const DEVICE_INDEX = new WeakMap();
export const devicesIndex = (hass) => {
  const reg = hass?.entities;
  if (!reg) return new Map();
  let idx = DEVICE_INDEX.get(reg);
  if (!idx) {
    idx = new Map();
    for (const e of Object.values(reg)) if (e.device_id && !e.hidden && !e.disabled_by) (idx.get(e.device_id) || idx.set(e.device_id, []).get(e.device_id)).push(e);
    DEVICE_INDEX.set(reg, idx);
  }
  return idx;
};
const entitiesOfDevice = (hass, deviceId) => (deviceId ? devicesIndex(hass).get(deviceId) || [] : []);
const devClass = (hass, id) => hass?.states?.[id]?.attributes?.device_class;
const pick = (list, test) => list.find(test)?.entity_id;

// The devices behind sensors: each Plant Monitor sensor names its source in its `external_sensor` attribute (a ZHA
// soil sensor, say), whose device may hold the light and battery sensors the plant's own device lacks. A source
// that is no entity of the registry, or has no device, or is on the plant's own device, is skipped.
export const sourceDevices = (hass, ids, own = null) => {
  const out = [];
  for (const id of ids) {
    const src = id ? hass?.states?.[id]?.attributes?.external_sensor : null;
    const dev = typeof src === "string" ? hass?.entities?.[src]?.device_id : null;
    if (dev && dev !== own && !out.includes(dev)) out.push(dev);
  }
  return out;
};

// A light level sensor that is no illuminance one: an enum of levels (ZHA's `light_level` of the Tuya soil sensors:
// Lowest, Low, Normal, High, Highest). Its translation key, else a light level name — never a bare "light" (a
// backlight's mode, a light's effect).
const isLightLevel = (hass, e) =>
  Array.isArray(hass?.states?.[e.entity_id]?.attributes?.options) &&
  (e.translation_key === "light_level" || /light_level|light_intensity|sunlight|sonnenlicht|luminosite|lichtstarke|lichtintensitat/.test(e.entity_id));

// The sensors of a device: soil moisture, temperature, battery, light, and the Plant Monitor's threshold numbers.
// `skip`: entity ids already taken for another role, never picked again.
export const deviceRoles = (hass, deviceId, skip = null) => {
  const ents = entitiesOfDevice(hass, deviceId).filter((e) => !skip?.has(e.entity_id));
  const sensors = ents.filter((e) => domainOf(e.entity_id) === "sensor");
  const numbers = ents.filter((e) => ["number", "input_number"].includes(domainOf(e.entity_id)));
  const threshold = (key, re) => pick(numbers, (e) => e.translation_key === key) || pick(numbers, byId(re));
  const byId = (re) => (e) => re.test(e.entity_id);
  return {
    moisture: pick(sensors, (e) => devClass(hass, e.entity_id) === "moisture") || pick(sensors, byId(/moisture/)),
    temperature: pick(sensors, (e) => devClass(hass, e.entity_id) === "temperature") || pick(sensors, byId(/temperature/)),
    battery: pick(sensors, (e) => devClass(hass, e.entity_id) === "battery") || pick(sensors, byId(/battery/)),
    light: pick(sensors, (e) => devClass(hass, e.entity_id) === "illuminance") || pick(sensors, (e) => isLightLevel(hass, e)),
    min_light: threshold("min_illuminance", /min.*(illuminance|light)/),
    max_light: threshold("max_illuminance", /max.*(illuminance|light)/),
    min_moisture: threshold("min_moisture", /min.*moisture/),
    max_moisture: threshold("max_moisture", /max.*moisture/),
    min_temperature: threshold("min_temperature", /min.*temperature/),
    max_temperature: threshold("max_temperature", /max.*temperature/),
  };
};

// The light reading of a sensor: lux (an illuminance sensor), or a level among the options of an enum one (1 to n).
export const lightReading = (st) => {
  if (!st || !valid(st)) return null;
  const options = st.attributes?.options;
  if (Array.isArray(options) && options.length > 1) {
    const i = options.indexOf(st.state);
    return i < 0 ? null : { level: i + 1, of: options.length, state: st.state };
  }
  const lux = num(st);
  return lux === null ? null : { lux };
};
// A light bound: lux, or for an enum sensor a level (1 to n) or the name of one of its options.
const lightBound = (hass, v, options) => {
  if (typeof v === "string" && !v.includes(".") && Array.isArray(options)) {
    const i = options.indexOf(v);
    return i < 0 ? null : i + 1;
  }
  return readValue(hass, v);
};
// Daylight: the sun at least 15° high (sun.sun). The light is judged then only: dark at night is no problem.
export const DAYLIGHT_ELEVATION = 15;
const daylight = (hass) => {
  const elev = toNum(hass?.states?.["sun.sun"]?.attributes?.elevation);
  return elev !== null && elev >= DAYLIGHT_ELEVATION;
};

// A value that may be a number, an entity id or missing.
const readValue = (hass, v) => (typeof v === "string" && v.includes(".") ? num(hass?.states?.[v]) : toNum(v));

// A plant of the configuration resolved against Home Assistant: its drawing, its sensors, its values and ranges.
export const resolvePlant = (hass, cfg = {}) => {
  const plantId = cfg.entity && domainOf(cfg.entity) === "plant" ? cfg.entity : null;
  const plantState = plantId ? hass?.states?.[plantId] : null;
  const deviceId = cfg.device || (plantId && hass?.entities?.[plantId]?.device_id) || null;
  const dev = deviceRoles(hass, deviceId);
  const deviceName = deviceId ? hass?.devices?.[deviceId]?.name_by_user || hass?.devices?.[deviceId]?.name : "";
  const name = cfg.name || plantState?.attributes?.friendly_name || deviceName || "";
  const key = PlantArt.has(cfg.plant_type) ? cfg.plant_type : guessType(`${cfg.name || ""} ${plantState?.attributes?.species || ""} ${name}`) || "generique";
  const art = PlantArt.list.find((p) => p.key === key);
  const where = cfg.location === "outdoor" || cfg.location === "indoor" ? cfg.location : art?.where || "indoor";
  const moistureId = cfg.moisture || dev.moisture || null;
  const temperatureId = cfg.temperature || dev.temperature || null;
  let batteryId = cfg.battery || dev.battery || null;
  let lightId = cfg.light || dev.light || null;
  // No light or battery on the plant's device (Plant Monitor takes no light level sensor and has no battery): the
  // device of the moisture's source sensor, then the temperature's, holds them. Only a fallback: the options and the
  // plant's own device win.
  if (!batteryId || !lightId) {
    const sources = [moistureId, temperatureId].map((id) => hass?.states?.[id]?.attributes?.external_sensor);
    const used = new Set([moistureId, temperatureId, batteryId, lightId, ...sources].filter((id) => typeof id === "string"));
    for (const d of sourceDevices(hass, [moistureId, temperatureId], deviceId)) {
      const src = deviceRoles(hass, d, used);
      if (!lightId && src.light) used.add((lightId = src.light));
      if (!batteryId && src.battery) used.add((batteryId = src.battery));
    }
  }
  // The Home Assistant Plant integration keeps the readings as attributes of its plant entity.
  const attr = plantState?.attributes || {};
  const moisture = moistureId ? num(hass?.states?.[moistureId]) : toNum(attr.moisture);
  const rawTemp = temperatureId ? num(hass?.states?.[temperatureId]) : toNum(attr.temperature);
  const unit = (temperatureId && hass?.states?.[temperatureId]?.attributes?.unit_of_measurement) || hass?.config?.unit_system?.temperature || "°C";
  const tempC = rawTemp === null ? null : unit === "°F" ? ((rawTemp - 32) * 5) / 9 : rawTemp;
  const battery = batteryId ? num(hass?.states?.[batteryId]) : toNum(attr.battery);
  const minBattery = readValue(hass, cfg.min_battery) ?? 20;
  const lowBattery = battery !== null && battery < minBattery;
  // The light: its sensor, else the Plant integration's brightness (lux); its ideal range only when set (the
  // `min_light` / `max_light` options, the Plant Monitor's illuminance numbers): no default, the light varies by hour.
  const lightSt = lightId ? hass?.states?.[lightId] : null;
  const light = lightId ? lightReading(lightSt) : toNum(attr.brightness) === null ? null : { lux: toNum(attr.brightness) };
  const options = lightSt?.attributes?.options;
  const bound = (k) => lightBound(hass, cfg[k], options) ?? (light?.level ? null : readValue(hass, dev[k]));
  const lightRange = [bound("min_light"), bound("max_light")];
  const care = CARE[careKind(key)];
  const range = (k, i, def) => readValue(hass, cfg[k]) ?? readValue(hass, dev[k]) ?? toNum(attr[k]) ?? def[i];
  const ranges = {
    moisture: [range("min_moisture", 0, care.moisture), range("max_moisture", 1, care.moisture)],
    temperature: [range("min_temperature", 0, care.temperature), range("max_temperature", 1, care.temperature)],
    light: lightRange[0] === null && lightRange[1] === null ? null : lightRange,
  };
  const lightValue = light ? (light.level ?? light.lux) : null;
  // Too dark: under its minimum in daylight.
  const dark = lightValue !== null && ranges.light?.[0] != null && lightValue < ranges.light[0] && daylight(hass);
  const updated = [moistureId, temperatureId, lightId].map((id) => hass?.states?.[id]?.last_updated).filter(Boolean).sort().pop() || plantState?.last_updated || null;
  return {
    id: cfg.id || plantId || moistureId || temperatureId || name || key,
    name: name || (art ? art.en : "Plant"),
    customName: !!(cfg.name || plantState || deviceName),
    key,
    variety: cfg.variety || "",
    pot: cfg.pot || "",
    where,
    room: cfg.room || cfg.area || "",
    plantId,
    moistureId,
    temperatureId,
    batteryId,
    lightId,
    light,
    dark,
    moisture,
    temperature: rawTemp,
    tempC,
    unit,
    battery,
    lowBattery,
    minBattery,
    ranges,
    problem: plantState?.state === "problem",
    available: moisture !== null || rawTemp !== null || light !== null || valid(plantState),
    updated,
  };
};

// The state of a plant, the worst first: very dry, frost, pot too hot, dry, too wet, too cold, a problem the Plant
// integration reports, all good. `art` is the drawing's state, `cls` the color class.
export const STATUS = {
  very_dry: { art: "dry", cls: "crit", rank: 6 },
  frost: { art: "cold", cls: "crit cold", rank: 6 },
  hot: { art: "hot", cls: "crit", rank: 5 },
  dry: { art: "dry", cls: "warn", rank: 4 },
  wet: { art: "wet", cls: "wet", rank: 3 },
  cold: { art: "cold", cls: "cold", rank: 3 },
  dark: { art: "ok", cls: "warn", rank: 2 },
  problem: { art: "ok", cls: "warn", rank: 2 },
  battery: { art: "ok", cls: "warn", rank: 2 },
  ok: { art: "ok", cls: "ok", rank: 0 },
  no_data: { art: "ok", cls: "idle", rank: 1 },
};
export const statusOf = (p) => {
  const [minM, maxM] = p.ranges.moisture;
  const [minT, maxT] = p.ranges.temperature;
  const m = p.moisture;
  const tc = p.tempC;
  if (!p.available) return "no_data";
  if (m !== null && m < minM * 0.6) return "very_dry";
  if (tc !== null && tc <= 2 && tc < minT) return "frost";
  if (tc !== null && tc > maxT) return "hot";
  if (m !== null && m < minM) return "dry";
  if (m !== null && m > maxM) return "wet";
  if (tc !== null && tc < minT) return "cold";
  if (p.dark) return "dark";
  if (p.problem) return "problem";
  if (p.lowBattery) return "battery";
  return "ok";
};

// The plants the card shows: its `plants` list, or every plant entity of Home Assistant when it has none.
export const plantConfigs = (hass, config) => {
  if (Array.isArray(config.plants) && config.plants.length) return config.plants.map((p) => (typeof p === "string" ? { entity: p } : p));
  if (config.moisture || config.temperature || config.entity || config.device) return [config];
  return Object.keys(hass?.states || {})
    .filter((id) => domainOf(id) === "plant")
    .sort()
    .map((entity) => ({ entity }));
};
