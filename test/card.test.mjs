import assert from "node:assert/strict";
import { test } from "node:test";
import * as csstree from "css-tree";
import { load } from "./load.mjs";

const api = load();
// Values from the sandbox (another realm) compared as plain data.
const plain = (v) => JSON.parse(JSON.stringify(v));
const { PlantArt, STRINGS, guessType, resolvePlant, statusOf, plantConfigs, historyPoints, linePath, careKind } = api;

const sensor = (state, device_class, unit) => ({ state: String(state), attributes: { device_class, unit_of_measurement: unit }, last_updated: "2026-06-12T15:00:00Z" });
// The declarations of a rule of the card's style sheet, by its exact selector ({ property: value }).
const ruleOf = (html, selector) => {
  const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || "";
  const out = {};
  csstree.walk(csstree.parse(css), {
    visit: "Rule",
    enter(rule) {
      if (csstree.generate(rule.prelude) !== selector) return;
      rule.block.children.forEach((d) => {
        out[d.property] = csstree.generate(d.value).trim();
      });
    },
  });
  return out;
};
const hassOf = (states = {}, extra = {}) => ({ states, entities: {}, devices: {}, language: "en", locale: { language: "en" }, themes: { darkMode: false }, ...extra });

test("every plant draws, in every state, and every variety draws", () => {
  assert.ok(PlantArt.list.length >= 79);
  for (const p of PlantArt.list) {
    for (const state of ["ok", "dry", "wet", "cold", "hot"]) {
      const svg = PlantArt.svg(p.key, { state });
      assert.match(svg, /^<svg class="pa pa-/, `${p.key} ${state}`);
      assert.ok(!svg.includes("undefined") && !svg.includes("NaN"), `${p.key} ${state}`);
    }
    for (const v of PlantArt.varieties(p.key)) {
      const svg = PlantArt.svg(p.key, { variety: v.id });
      assert.ok(!svg.includes("undefined") && !svg.includes("NaN"), `${p.key} ${v.id}`);
      assert.ok(v.en && v.fr, `${p.key} ${v.id} has its labels`);
    }
  }
  const total = PlantArt.list.reduce((n, p) => n + PlantArt.varieties(p.key).length, 0);
  assert.ok(total >= 100, `${total} varieties`);
});

test("a variety recolors its plant", () => {
  assert.notEqual(PlantArt.svg("rosier", { variety: "blanc" }), PlantArt.svg("rosier"));
  assert.match(PlantArt.svg("tulipe", { variety: "queen-of-night" }), /#3a1638/);
});

test("the plant type is guessed from a name, in English or French", () => {
  assert.equal(guessType("Monstera du salon"), "monstera");
  assert.equal(guessType("Kitchen basil"), "basilic");
  assert.equal(guessType("Mon olivier"), "olivier");
  assert.equal(guessType("Sensor 12"), null);
});

test("ideal ranges come from the kind of plant, the plant's own options win", () => {
  assert.equal(careKind("cactus"), "succulent");
  assert.equal(careKind("calathea"), "humid");
  assert.equal(careKind("monstera"), "tropical");
  const hass = hassOf({ "sensor.m": sensor(20, "moisture", "%") });
  assert.deepEqual(plain(resolvePlant(hass, { plant_type: "cactus", moisture: "sensor.m" }).ranges.moisture), [10, 40]);
  assert.deepEqual(plain(resolvePlant(hass, { plant_type: "cactus", moisture: "sensor.m", min_moisture: 15, max_moisture: 25 }).ranges.moisture), [15, 25]);
});

test("the state follows the sensors, the worst first", () => {
  const states = { "sensor.m": sensor(46, "moisture", "%"), "sensor.t": sensor(21, "temperature", "°C") };
  const st = (m, t, cfg = {}) => {
    states["sensor.m"] = sensor(m, "moisture", "%");
    states["sensor.t"] = sensor(t, "temperature", "°C");
    return statusOf(resolvePlant(hassOf(states), { plant_type: "monstera", moisture: "sensor.m", temperature: "sensor.t", ...cfg }));
  };
  assert.equal(st(46, 21), "ok");
  assert.equal(st(25, 21), "dry");
  assert.equal(st(12, 21), "very_dry");
  assert.equal(st(75, 21), "wet");
  assert.equal(st(46, 12), "cold");
  assert.equal(st(46, 1), "frost");
  assert.equal(st(46, 36), "hot");
  assert.equal(st("unavailable", "unavailable"), "no_data");
});

test("a pot temperature in °F is compared in °C", () => {
  const hass = hassOf({ "sensor.t": sensor(95, "temperature", "°F") });
  const p = resolvePlant(hass, { plant_type: "monstera", temperature: "sensor.t" });
  assert.equal(statusOf(p), "hot");
  assert.equal(p.unit, "°F");
});

test("a device's sensors and a Plant Monitor's thresholds are found by themselves", () => {
  const states = {
    "plant.ficus": { state: "ok", attributes: { friendly_name: "Ficus" } },
    "sensor.ficus_soil_moisture": sensor(18, "moisture", "%"),
    "sensor.ficus_temperature": sensor(22, "temperature", "°C"),
    "sensor.ficus_battery": sensor(70, "battery", "%"),
    "number.ficus_min_soil_moisture": { state: "20", attributes: {} },
    "number.ficus_max_soil_moisture": { state: "55", attributes: {} },
  };
  const entities = Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, device_id: "dev1" }]));
  const p = resolvePlant(hassOf(states, { entities }), { entity: "plant.ficus" });
  assert.equal(p.moistureId, "sensor.ficus_soil_moisture");
  assert.equal(p.batteryId, "sensor.ficus_battery");
  assert.deepEqual(plain(p.ranges.moisture), [20, 55]);
  assert.equal(p.name, "Ficus");
  assert.equal(statusOf(p), "dry");
});

test("the Plant integration's readings are read from its plant entity", () => {
  const hass = hassOf({ "plant.basil": { state: "problem", attributes: { friendly_name: "Basil", moisture: 50, temperature: 20 } } });
  const p = resolvePlant(hass, { entity: "plant.basil" });
  assert.equal(p.key, "basilic");
  assert.equal(p.moisture, 50);
  assert.equal(statusOf(p), "problem");
});

test("with no plants listed, the card shows every plant entity", () => {
  const hass = hassOf({ "plant.b": { state: "ok", attributes: {} }, "plant.a": { state: "ok", attributes: {} }, "sensor.x": sensor(1) });
  assert.deepEqual(plain(plantConfigs(hass, {}).map((c) => c.entity)), ["plant.a", "plant.b"]);
  assert.equal(plantConfigs(hass, { plants: ["plant.b"] })[0].entity, "plant.b");
});

test("history rows (compressed or not) become points, and a line", () => {
  const pts = historyPoints([{ s: "40", lu: 1000 }, { state: "42", last_updated: "1970-01-01T00:00:02Z" }, { s: "unavailable", lu: 3 }]);
  assert.deepEqual(plain(pts), [[1000000, 40], [2000, 42]]);
  assert.match(linePath([[0, 10], [1000, 20]], 0, 100, 1000), /^M/);
  assert.equal(linePath([[0, 10]], 0, 100, 1000), "");
});

test("every language has every English key", () => {
  const keys = Object.keys(STRINGS.en);
  for (const [l, table] of Object.entries(STRINGS)) {
    const missing = keys.filter((k) => !(k in table));
    assert.deepEqual(missing, [], `${l} misses ${missing}`);
  }
});

test("the full card draws its tiles, its filter and its popup", () => {
  const states = {
    "sensor.a_m": sensor(46, "moisture", "%"),
    "sensor.b_m": sensor(10, "moisture", "%"),
  };
  const card = new api.PlantCard();
  card.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.a_m" }, { name: "B", plant_type: "olivier", location: "outdoor", moisture: "sensor.b_m" }] });
  card.hass = hassOf(states);
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /data-plant="sensor.a_m"/);
  assert.match(html, /data-filter="outdoor"/);
  assert.match(html, /1 alert/);
  card._onClick({ composedPath: () => [{ dataset: { plant: "sensor.b_m" } }] });
  assert.match(card.shadowRoot.innerHTML, /class="popup"/);
  // The popup stays in the card's flow, in the same grid cell as the tiles, so a long detail makes the card taller (#8).
  const open = card.shadowRoot.innerHTML;
  assert.match(open, /<div class="stack"><div class="main">[\s\S]*<\/div><div class="veil" data-close><\/div><div class="popup">/);
  assert.equal(ruleOf(open, ".stack").display, "grid");
  assert.equal(ruleOf(open, ".stack>*")["grid-area"], "1/1");
  for (const sel of [".popup", ".veil"]) assert.notEqual(ruleOf(open, sel).position, "absolute", sel);
  card._onClick({ composedPath: () => [{ dataset: { close: "" } }] });
  assert.doesNotMatch(card.shadowRoot.innerHTML, /class="popup"/);
});

test("with a height set by the dashboard, the full card fills it and the detail scrolls inside it", () => {
  const card = new api.PlantCard();
  card.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.a_m" }] });
  card.hass = hassOf({ "sensor.a_m": sensor(46, "moisture", "%") });
  card._onClick({ composedPath: () => [{ dataset: { plant: "sensor.a_m" } }] });
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /<ha-card class="full">/);
  assert.match(html, /:host\(plant-card\) \{ display: block; height: 100%; \}/);
  assert.match(html, /\.popup \{[^}]*max-height: 100%; overflow-y: auto;/);
});

test("the mini card expands into the detail and folds back when it leaves the page", () => {
  const card = new api.PlantMiniCard();
  card.setConfig({ name: "M", plant_type: "monstera", moisture: "sensor.m" });
  card.hass = hassOf({ "sensor.m": sensor(46, "moisture", "%") });
  assert.match(card.shadowRoot.innerHTML, /data-zoom/);
  card._onClick({ composedPath: () => [{ dataset: { zoom: "" } }] });
  assert.match(card.shadowRoot.innerHTML, /class="detail"/);
  card.disconnectedCallback();
  assert.equal(card._zoomed, false);
});

test("an untrusted name is escaped", () => {
  const card = new api.PlantMiniCard();
  card.setConfig({ name: "<img src=x onerror=alert(1)>", plant_type: "monstera", moisture: "sensor.m" });
  card.hass = hassOf({ "sensor.m": sensor(46, "moisture", "%") });
  assert.doesNotMatch(card.shadowRoot.innerHTML, /<img src=x/);
});

test("an air humidity sensor of the device is not taken for the soil moisture", () => {
  const states = { "sensor.box_humidity": sensor(70, "humidity", "%"), "sensor.box_temperature": sensor(21, "temperature", "°C") };
  const entities = Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, device_id: "box" }]));
  const p = resolvePlant(hassOf(states, { entities }), { device: "box", plant_type: "monstera" });
  assert.equal(p.moistureId, null);
  assert.equal(p.temperatureId, "sensor.box_temperature");
});

test("two plants on one sensor get a tile each", () => {
  const card = new api.PlantCard();
  card.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.m" }, { name: "B", plant_type: "pilea", moisture: "sensor.m" }] });
  card.hass = hassOf({ "sensor.m": sensor(46, "moisture", "%") });
  const ids = [...card.shadowRoot.innerHTML.matchAll(/data-plant="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, 2);
});

test("charter: no filled button, outlined filters, tiles with a 10 px radius", () => {
  const card = new api.PlantCard();
  card.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.a_m" }, { name: "B", plant_type: "olivier", location: "outdoor" }] });
  card.hass = hassOf({ "sensor.a_m": sensor(46, "moisture", "%") });
  const html = card.shadowRoot.innerHTML;
  const filter = ruleOf(html, ".filter");
  assert.equal(filter.background, "transparent");
  assert.match(filter.border, /^1px solid color-mix/);
  assert.equal(filter["border-radius"], "18px");
  assert.equal(filter["font-size"], "13px");
  assert.equal(filter["font-weight"], "500");
  const on = ruleOf(html, ".filter.on");
  assert.equal(on.background, undefined);
  assert.match(on["border-color"], /60%/);
  assert.equal(ruleOf(html, ".tile")["border-radius"], "10px");
});

test("visual editor: schema and labels set again once the language's translations are in", () => {
  // Until its file has loaded, a language reads the English texts (scripts/i18n-split.mjs).
  const fr = { ...STRINGS.fr };
  for (const k of Object.keys(fr)) STRINGS.fr[k] = STRINGS.en[k];
  try {
    const ed = new api.PlantCardEditor();
    const config = { type: "custom:plant-card", language: "fr" };
    ed.setConfig(config);
    ed.hass = hassOf({});
    const form = ed._form;
    const [schema, label] = [form.schema, form.computeLabel];
    assert.equal(label({ name: "entity" }), STRINGS.en.entity);
    Object.assign(STRINGS.fr, fr);
    // The redraw the translations loader asks for once the file is in.
    ed.setConfig(config);
    assert.notEqual(form.schema, schema);
    assert.notEqual(form.computeLabel, label);
    assert.ok(JSON.stringify(form.schema).includes(JSON.stringify(fr.lang_auto)));
    assert.equal(form.computeLabel({ name: "entity" }), fr.entity);
  } finally {
    Object.assign(STRINGS.fr, fr);
  }
});

test("the light (#14): an illuminance or a ZHA light level sensor of the device, too dark in daylight only", () => {
  const level = (state) => ({ state, attributes: { options: ["Lowest", "Low", "Normal", "High", "Highest"] }, last_updated: "2026-06-12T15:00:00Z" });
  const sun = (elevation) => ({ state: elevation > 0 ? "above_horizon" : "below_horizon", attributes: { elevation } });
  const states = {
    "sensor.pachira_moisture": sensor(46, "moisture", "%"),
    "sensor.pachira_temperature": sensor(21, "temperature", "°C"),
    "sensor.wohnzimmer_pflanze_1_sonnenlicht": level("Normal"),
    "sun.sun": sun(40),
  };
  const entities = Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, device_id: id === "sun.sun" ? null : "dev1" }]));
  entities["sensor.wohnzimmer_pflanze_1_sonnenlicht"].translation_key = "light_level";
  const hass = hassOf(states, { entities });
  const p = resolvePlant(hass, { device: "dev1", plant_type: "pachira" });
  assert.equal(p.lightId, "sensor.wohnzimmer_pflanze_1_sonnenlicht");
  assert.deepEqual(plain(p.light), { level: 3, of: 5, state: "Normal" });
  assert.equal(p.ranges.light, null, "no ideal range by default: no Too dark");
  assert.equal(statusOf(p), "ok");
  // A minimum level: too dark under it in daylight, not at night.
  states["sensor.wohnzimmer_pflanze_1_sonnenlicht"] = level("Lowest");
  assert.equal(statusOf(resolvePlant(hass, { device: "dev1", plant_type: "pachira", min_light: "Normal" })), "dark");
  assert.equal(statusOf(resolvePlant(hass, { device: "dev1", plant_type: "pachira", min_light: 2 })), "dark");
  states["sun.sun"] = sun(5);
  assert.equal(statusOf(resolvePlant(hass, { device: "dev1", plant_type: "pachira", min_light: "Normal" })), "ok");
  // An illuminance sensor (lux), and the Plant Monitor's illuminance numbers as its range.
  const lux = {
    "sensor.ficus_moisture": sensor(46, "moisture", "%"),
    "sensor.ficus_illuminance": sensor(180, "illuminance", "lx"),
    "number.ficus_min_illuminance": { state: "1500", attributes: {} },
    "number.ficus_max_illuminance": { state: "10000", attributes: {} },
    "sun.sun": sun(30),
  };
  const luxEntities = Object.fromEntries(Object.keys(lux).map((id) => [id, { entity_id: id, device_id: "dev2" }]));
  const q = resolvePlant(hassOf(lux, { entities: luxEntities }), { device: "dev2" });
  assert.deepEqual(plain(q.light), { lux: 180 });
  assert.deepEqual(plain(q.ranges.light), [1500, 10000]);
  assert.equal(statusOf(q), "dark");
});

test("Plant Monitor (#17): the light and the battery found on the device of its sensors' source", () => {
  const level = (state) => ({ state, attributes: { options: ["Lowest", "Low", "Normal", "High", "Highest"] }, last_updated: "2026-06-12T15:00:00Z" });
  const linked = (state, device_class, unit, external_sensor) => ({ ...sensor(state, device_class, unit), attributes: { device_class, unit_of_measurement: unit, external_sensor } });
  const states = () => ({
    "plant.kastanie": { state: "ok", attributes: { friendly_name: "Kastanie" } },
    "sensor.kastanie_soil_moisture": linked(46, "moisture", "%", "sensor.pflanze_1_bodenfeuchtigkeit"),
    "sensor.kastanie_temperature": linked(21, "temperature", "°C", "sensor.pflanze_1_temperatur"),
    "sensor.pflanze_1_bodenfeuchtigkeit": sensor(46, "moisture", "%"),
    "sensor.pflanze_1_temperatur": sensor(21, "temperature", "°C"),
    "sensor.pflanze_1_sonnenlicht": level("High"),
    "sensor.pflanze_1_batterie": sensor(87, "battery", "%"),
    "sensor.other_battery": sensor(12, "battery", "%"),
    "sensor.other_illuminance": sensor(500, "illuminance", "lx"),
  });
  const entities = () => {
    const dev = { "plant.kastanie": "plant", "sensor.kastanie_soil_moisture": "plant", "sensor.kastanie_temperature": "plant", "sensor.other_battery": "other", "sensor.other_illuminance": "other" };
    const out = Object.fromEntries(Object.keys(states()).map((id) => [id, { entity_id: id, device_id: dev[id] || "zha" }]));
    out["sensor.pflanze_1_sonnenlicht"].translation_key = "light_level";
    return out;
  };
  const build = (s = states(), e = entities()) => hassOf(s, { entities: e });
  const p = resolvePlant(build(), { entity: "plant.kastanie" });
  assert.equal(p.moistureId, "sensor.kastanie_soil_moisture", "the plant's own sensors stay first");
  assert.equal(p.lightId, "sensor.pflanze_1_sonnenlicht");
  assert.deepEqual(plain(p.light), { level: 4, of: 5, state: "High" });
  assert.equal(p.batteryId, "sensor.pflanze_1_batterie");
  assert.equal(p.battery, 87);
  // The options win, and so does a sensor of the plant's own device.
  const manual = resolvePlant(build(), { entity: "plant.kastanie", light: "sensor.other_illuminance", battery: "sensor.other_battery" });
  assert.equal(manual.lightId, "sensor.other_illuminance");
  assert.equal(manual.batteryId, "sensor.other_battery");
  const e = entities();
  e["sensor.other_battery"].device_id = "plant";
  e["sensor.other_illuminance"].device_id = "plant";
  const own = resolvePlant(build(states(), e), { entity: "plant.kastanie" });
  assert.equal(own.lightId, "sensor.other_illuminance");
  assert.equal(own.batteryId, "sensor.other_battery");
  // The temperature's source when the moisture has none.
  const s = states();
  delete s["sensor.kastanie_soil_moisture"].attributes.external_sensor;
  assert.equal(resolvePlant(build(s), { entity: "plant.kastanie" }).lightId, "sensor.pflanze_1_sonnenlicht");
  // A source that does not exist, has no device, or no attribute at all: nothing found, no error.
  for (const src of ["sensor.missing", 42, null]) {
    const t = states();
    t["sensor.kastanie_soil_moisture"].attributes.external_sensor = src;
    t["sensor.kastanie_temperature"].attributes.external_sensor = src;
    const q = resolvePlant(build(t), { entity: "plant.kastanie" });
    assert.equal(q.lightId, null, String(src));
    assert.equal(q.batteryId, null, String(src));
  }
  const nodev = entities();
  nodev["sensor.pflanze_1_bodenfeuchtigkeit"].device_id = null;
  nodev["sensor.pflanze_1_temperatur"].device_id = null;
  assert.equal(resolvePlant(build(states(), nodev), { entity: "plant.kastanie" }).lightId, null);
  // A sensor already taken for another role is not picked again.
  const taken = resolvePlant(build(), { entity: "plant.kastanie", moisture: "sensor.pflanze_1_sonnenlicht" });
  assert.equal(taken.lightId, null);
  // The card redraws when the source device's light changes.
  const card = new api.PlantMiniCard();
  card.setConfig({ entity: "plant.kastanie" });
  const hass = build();
  card.hass = hass;
  const sig = card._signature();
  hass.states["sensor.pflanze_1_sonnenlicht"] = level("Lowest");
  assert.notEqual(card._signature(), sig);
});

test("the light is shown on the tile, in the mini card and in the detail", () => {
  const states = {
    "sensor.m": sensor(46, "moisture", "%"),
    "sensor.l": sensor(12400, "illuminance", "lx"),
    "sun.sun": { state: "above_horizon", attributes: { elevation: 40 } },
  };
  const card = new api.PlantMiniCard();
  card.setConfig({ name: "M", plant_type: "monstera", moisture: "sensor.m", light: "sensor.l", min_light: 1500 });
  card.hass = hassOf(states);
  assert.match(card.shadowRoot.innerHTML, /l-ico[\s\S]*12 klx/);
  card._onClick({ composedPath: () => [{ dataset: { zoom: "" } }] });
  const detail = card.shadowRoot.innerHTML;
  assert.match(detail, /class="stat light ok"/);
  assert.match(detail, /at least 1\.5 klx/);
  const full = new api.PlantCard();
  full.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.m", light: "sensor.l", min_light: 20000 }] });
  full.hass = hassOf(states);
  assert.match(full.shadowRoot.innerHTML, /Too dark/);
  // No light sensor: no light anywhere.
  const none = new api.PlantMiniCard();
  none.setConfig({ name: "M", plant_type: "monstera", moisture: "sensor.m" });
  none.hass = hassOf(states);
  assert.doesNotMatch(none.shadowRoot.innerHTML, /class="icon l-ico"/);
});

test("a device's enum sensor named only 'light' (a backlight's mode) is not taken for the light level", () => {
  const states = {
    "sensor.pot_moisture": sensor(46, "moisture", "%"),
    "sensor.pot_backlight": { state: "auto", attributes: { options: ["off", "auto", "on"] }, last_updated: "2026-06-12T15:00:00Z" },
  };
  const entities = Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, device_id: "dev3" }]));
  assert.equal(resolvePlant(hassOf(states, { entities }), { device: "dev3" }).lightId, null);
});

test("a low sensor battery (#19): its own status after the plant's needs, an orange chip, counted in the overview", () => {
  const states = { "sensor.m": sensor(46, "moisture", "%"), "sensor.dry": sensor(8, "moisture", "%"), "sensor.b": sensor(12, "battery", "%"), "sensor.b2": sensor(64, "battery", "%"), "number.min_b": { state: "70", attributes: {} } };
  const hass = hassOf(states);
  const plant = (extra) => resolvePlant(hass, { plant_type: "monstera", moisture: "sensor.m", battery: "sensor.b", ...extra });
  assert.equal(plant().lowBattery, true, "20 % by default");
  assert.equal(statusOf(plant()), "battery");
  assert.equal(statusOf(plant({ min_battery: 10 })), "ok", "a lower threshold");
  assert.equal(statusOf(resolvePlant(hass, { plant_type: "monstera", moisture: "sensor.m", battery: "sensor.b2", min_battery: "number.min_b" })), "battery", "an entity threshold");
  assert.equal(statusOf(resolvePlant(hass, { plant_type: "monstera", moisture: "sensor.m" })), "ok", "no battery: no warning");
  // A need of the plant comes first; the chip still shows the battery.
  const dry = new api.PlantMiniCard();
  dry.setConfig({ name: "D", plant_type: "monstera", moisture: "sensor.dry", battery: "sensor.b" });
  dry.hass = hass;
  assert.doesNotMatch(dry.shadowRoot.innerHTML, /Battery low/);
  assert.match(dry.shadowRoot.innerHTML, /class="bat"[\s\S]*12 %/);
  // A plant that is fine with a low battery: the status, the chip, a moisture bar left in the ok color.
  const mini = new api.PlantMiniCard();
  mini.setConfig({ name: "M", plant_type: "monstera", moisture: "sensor.m", battery: "sensor.b" });
  mini.hass = hass;
  assert.match(mini.shadowRoot.innerHTML, /Battery low/);
  assert.match(mini.shadowRoot.innerHTML, /class="bat"/);
  mini._onClick({ composedPath: () => [{ dataset: { zoom: "" } }] });
  assert.match(mini.shadowRoot.innerHTML, /class="stat gauge ok"/, "the gauge keeps the ok color");
  assert.match(mini.shadowRoot.innerHTML, /class="fact low"/);
  // Over the threshold: no chip.
  const fine = new api.PlantMiniCard();
  fine.setConfig({ name: "F", plant_type: "monstera", moisture: "sensor.m", battery: "sensor.b2" });
  fine.hass = hass;
  assert.doesNotMatch(fine.shadowRoot.innerHTML, /class="bat"/);
  // The overview counts it among the plants to watch.
  const full = new api.PlantCard();
  full.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.m", battery: "sensor.b" }, { name: "B", plant_type: "monstera", moisture: "sensor.m", battery: "sensor.b2" }] });
  full.hass = hass;
  assert.match(full.shadowRoot.innerHTML, /1 to watch/);
});

test("the moisture gauge takes the status color only for a watering status (#19)", () => {
  const states = { "sensor.m": sensor(46, "moisture", "%"), "sensor.l": sensor(100, "illuminance", "lx"), "sun.sun": { state: "above_horizon", attributes: { elevation: 40 } } };
  const card = new api.PlantMiniCard();
  card.setConfig({ name: "M", plant_type: "monstera", moisture: "sensor.m", light: "sensor.l", min_light: 1500 });
  card.hass = hassOf(states);
  assert.match(card.shadowRoot.innerHTML, /Too dark/);
  card._onClick({ composedPath: () => [{ dataset: { zoom: "" } }] });
  assert.match(card.shadowRoot.innerHTML, /class="stat gauge ok"/);
  // The tiles' moisture bar: ok while too dark, the status color while dry.
  const full = new api.PlantCard();
  full.setConfig({ plants: [{ name: "A", plant_type: "monstera", moisture: "sensor.m", light: "sensor.l", min_light: 1500 }, { name: "B", plant_type: "monstera", moisture: "sensor.m", min_moisture: 60 }] });
  full.hass = hassOf(states);
  const bars = [...full.shadowRoot.innerHTML.matchAll(/class="bar ([a-z ]+)"/g)].map((m) => m[1]);
  assert.ok(bars.includes("ok"), "the too dark plant's bar");
  assert.ok(bars.some((c) => c === "warn" || c === "crit"), "the dry plant's bar");
});

test("Plant Monitor registry keys take priority over English ids on the same device", () => {
  const entities = [
    { entity_id: "number.old_max_soil_moisture", device_id: "a" },
    { entity_id: "number.max_bodenfeuchtigkeit", device_id: "a", translation_key: "max_moisture" },
    { entity_id: "number.min_temperatur", device_id: "a", translation_key: "min_temperature" },
    { entity_id: "number.max_licht", device_id: "a", translation_key: "max_illuminance" },
    { entity_id: "input_number.min_moisture", device_id: "a" },
  ];
  const roles = api.deviceRoles({ entities }, "a");
  assert.equal(roles.max_moisture, entities[1].entity_id);
  assert.equal(roles.min_temperature, entities[2].entity_id);
  assert.equal(roles.max_light, entities[3].entity_id);
  assert.equal(roles.min_moisture, entities[4].entity_id);
});
