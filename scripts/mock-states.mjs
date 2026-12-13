// Mock Home Assistant states for the screenshots: neutral plants and rooms, frozen at a fixed day and time.
export const NOW = new Date("2026-06-12T15:30:00");

const plant = (id, name, type, room, moisture, temperature, extra = {}) => ({ id, name, type, room, moisture, temperature, ...extra });
const PLANTS = [
  plant("monstera", "Monstera", "monstera", "Living room", 46, 21.4, { battery: 82, lux: 4200, min_light: 1500 }),
  plant("calathea", "Calathea", "calathea", "Office", 14, 22.1, { battery: 9 }),
  plant("fiddle_leaf", "Fiddle-leaf fig", "ficus-lyrata", "Living room", 82, 20.8),
  plant("rubber", "Rubber plant", "ficus-elastica", "By the radiator", 41, 34.5, { variety: "tineke" }),
  plant("orchid", "Orchid", "orchidee", "Bathroom", 52, 23.0, { variety: "blanche", battery: 12 }),
  // A ZHA light level sensor (Tuya SG502Z) under its minimum in daylight: too dark (#14).
  plant("pilea", "Pilea Mojito", "pilea", "Kitchen", 35, 21.9, { variety: "mojito", level: "Lowest", min_light: "Normal" }),
  plant("olive", "Olive tree", "olivier", "Terrace", 40, -1.5, { location: "outdoor" }),
  plant("lavender", "Lavender", "lavande", "Terrace", 28, 16.8, { location: "outdoor" }),
  plant("lemon", "Lemon tree", "citronnier", "Patio", 44, 18.5, { location: "outdoor" }),
];

const LEVELS = ["Lowest", "Low", "Normal", "High", "Highest"];
const sensor = (state, unit, device_class, name) => ({
  state: String(state),
  last_updated: new Date(NOW.getTime() - 4 * 60000).toISOString(),
  attributes: { unit_of_measurement: unit, device_class, friendly_name: name },
});

export const states = {};
for (const p of PLANTS) {
  states[`sensor.${p.id}_moisture`] = sensor(p.moisture, "%", "moisture", `${p.name} moisture`);
  states[`sensor.${p.id}_temperature`] = sensor(p.temperature, "°C", "temperature", `${p.name} temperature`);
  if (p.battery) states[`sensor.${p.id}_battery`] = sensor(p.battery, "%", "battery", `${p.name} battery`);
  if (p.lux) states[`sensor.${p.id}_illuminance`] = sensor(p.lux, "lx", "illuminance", `${p.name} illuminance`);
  if (p.level) states[`sensor.${p.id}_light`] = { ...sensor(p.level, undefined, "enum", `${p.name} light`), attributes: { device_class: "enum", friendly_name: `${p.name} light`, options: LEVELS } };
}
// The sun high in the sky at 15:30 in June: the light is judged.
states["sun.sun"] = { state: "above_horizon", last_updated: NOW.toISOString(), attributes: { elevation: 48, friendly_name: "Sun" } };
export const entities = {};
export const devices = {};

const conf = (p) => ({
  name: p.name,
  plant_type: p.type,
  ...(p.variety ? { variety: p.variety } : {}),
  ...(p.location ? { location: p.location } : {}),
  room: p.room,
  moisture: `sensor.${p.id}_moisture`,
  temperature: `sensor.${p.id}_temperature`,
  ...(p.battery ? { battery: `sensor.${p.id}_battery` } : {}),
  ...(p.lux ? { light: `sensor.${p.id}_illuminance` } : {}),
  ...(p.level ? { light: `sensor.${p.id}_light` } : {}),
  ...(p.min_light ? { min_light: p.min_light } : {}),
});
const byId = Object.fromEntries(PLANTS.map((p) => [p.id, p]));

export const plantsConfig = { title: "Plants", plants: PLANTS.map(conf) };
export const indoorConfig = { title: "Living room", plants: ["monstera", "fiddle_leaf", "pilea", "orchid"].map((id) => conf(byId[id])) };
export const mini = (id) => conf(byId[id]);

// 24 hours of moisture (slowly drying, watered in the morning) and pot temperature (day/night) for every sensor.
export const history = () => {
  const out = {};
  const end = NOW.getTime();
  for (const p of PLANTS) {
    const m = [];
    const t = [];
    for (let i = 0; i <= 96; i++) {
      const ms = end - (96 - i) * 15 * 60000;
      const h = (i / 4 + 15.5) % 24;
      const wet = i > 62 && p.moisture > 20 ? 0 : 8;
      m.push({ s: String(Math.round((p.moisture + wet - (i / 96) * 6 + Math.sin(i / 7) * 0.8) * 10) / 10), lu: ms / 1000 });
      t.push({ s: String(Math.round((p.temperature + Math.sin(((h - 9) / 24) * 2 * Math.PI) * 1.8) * 10) / 10), lu: ms / 1000 });
    }
    // The light of the day: dark at night, up to its reading in the afternoon.
    const day = (i) => Math.max(0, Math.sin(((((i / 4 + 15.5) % 24) - 5.5) / 16) * Math.PI));
    if (p.lux) out[`sensor.${p.id}_illuminance`] = m.map((x, i) => ({ s: String(Math.round(p.lux * 1.6 * day(i))), lu: x.lu }));
    if (p.level) out[`sensor.${p.id}_light`] = m.map((x, i) => ({ s: LEVELS[Math.min(1, Math.round(day(i)))], lu: x.lu }));
    out[`sensor.${p.id}_moisture`] = m;
    out[`sensor.${p.id}_temperature`] = t;
  }
  return out;
};
