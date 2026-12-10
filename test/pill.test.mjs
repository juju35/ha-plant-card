// The status pill in Chromium (needs `npm run build`; skipped without Chromium), in en, fr, de, hu, el and ru, from
// 190 to 500 px, on the full card, its detail popup and the mini card: on the title row only with the whole title
// beside it; else on its own line under the subtitle, its label whole; or its dot alone (always at 190 px). Nothing
// below the top of the header's ground bar or out of the header.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import { devices, entities, history, indoorConfig, mini, NOW, states } from "../scripts/mock-states.mjs";

const dist = new URL("../dist/", import.meta.url);
const built = existsSync(new URL("plant-card.js", dist));
let browser = null;
if (built) {
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  } catch {}
}
after(() => browser?.close());

const HA_CARD = `customElements.define("ha-card", class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = "<style>:host{display:block;background:#fff;border-radius:12px;overflow:hidden}</style><slot></slot>";
  }
});`;

// The card served from an origin of its own, so that it fetches its translations next to itself.
const openPage = async (width) => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
  await page.clock.setFixedTime(NOW);
  // Offline: only the card's own origin answers.
  await page.route(/^(?!http:\/\/card\.test\/)/, (route) => route.abort());
  await page.route("http://card.test/**", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:16px;font-family:Roboto,"Segoe UI",Helvetica,Arial,sans-serif;color:#212121}
          :root{--card-background-color:#fff;--primary-text-color:#212121;--secondary-text-color:#727272}</style>
          <script>${HA_CARD}</script><script src="/plant-card.js"></script></head><body><div id="root" style="width:${width}px"></div></body></html>`,
      });
    }
    const file = new URL(name, dist);
    return existsSync(file) ? route.fulfill({ contentType: "text/javascript", body: readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://card.test/");
  return page;
};

const LONG = "A very long name for the plants of the living room";
const VARIANTS = [
  ["plant-card", indoorConfig, null],
  ["plant-card", indoorConfig, '[data-plant="sensor.monstera_moisture"]'],
  ["plant-mini-card", mini("monstera"), null],
  ["plant-mini-card", mini("calathea"), "[data-zoom]"],
];

// Draws a card in the page and returns what breaks the rule of the pill (run in the page).
const check = async ({ tag, config, click, hass, width, language, history }) => {
  const frames = (n) =>
    new Promise((r) => {
      const step = () => (n-- > 0 ? requestAnimationFrame(step) : r());
      step();
    });
  const root = document.getElementById("root");
  root.innerHTML = "";
  const el = document.createElement(tag);
  el.setConfig({ type: `custom:${tag}`, ...config });
  el.hass = { ...hass, language, locale: { language }, callService: () => {}, callWS: async () => history };
  root.appendChild(el);
  await frames(2);
  // The first card in a language fetches its translations, then draws again.
  if (!window.__langs?.has(language)) {
    (window.__langs ??= new Set()).add(language);
    await new Promise((r) => setTimeout(r, 300));
    el.hass = { ...el.hass };
    await frames(2);
  }
  if (click) el.shadowRoot.querySelector(click).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
  await frames(4);
  const res = [];
  // Cut, even by less than a pixel: the text's whole width (a range) over its box's.
  const cut = (e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return range.getBoundingClientRect().width > e.getBoundingClientRect().width + 0.05;
  };
  const heads = [...el.shadowRoot.querySelectorAll(".hdr")];
  const head = heads[heads.length - 1];
  const pill = head?.querySelector(".pill");
  if (!pill) return ["no pill"];
  const txt = pill.querySelector(".ink");
  const dotOnly = txt.getBoundingClientRect().width <= 1;
  if (width <= 200 && !dotOnly) res.push("label shown");
  if (!dotOnly && (cut(txt) || !txt.clientWidth)) res.push("label cut");
  const name = head.querySelector(".name");
  const nb = name.getBoundingClientRect();
  const pb = pill.getBoundingClientRect();
  const onRow = pb.top < nb.bottom - 0.5 && pb.bottom > nb.top + 0.5 && pb.left >= nb.right - 0.5;
  if (onRow && !dotOnly && cut(name)) res.push("title cut beside the pill");
  if (!onRow && dotOnly) res.push("dot alone off the title row");
  if (!onRow && pb.top < nb.bottom - 0.5) res.push("pill over the title");
  const titles = name.closest(".titles").getBoundingClientRect();
  if (!onRow && width > 200 && name.scrollWidth + 12 + pb.width <= titles.right - nb.left - 1) res.push("pill under the subtitle although it fits beside the title");
  const hb = head.getBoundingClientRect();
  const floor = head.querySelector(".ground").getBoundingClientRect().top;
  if (pb.right > hb.right + 0.5) res.push("pill out of the header");
  for (const [what, e] of [["title", name], ["pill", pill], ...[...head.querySelectorAll(".sub, .metrics")].map((s) => ["subtitle", s])]) {
    const b = e.getBoundingClientRect();
    if (b.bottom > floor + 0.5 || b.top < hb.top - 0.5) res.push(`${what} out of the header or over its ground bar`);
  }
  return res;
};

const hassOf = () => ({ states, entities, devices, config: { unit_system: { temperature: "°C" } }, themes: { darkMode: false } });

test("status pill: whole title beside it, whole label or dot alone, inside the header", { skip: !browser && "no Chromium or no build" }, async () => {
  const failures = [];
  for (const width of [190, 245, 300, 400, 460, 500]) {
    const page = await openPage(width);
    for (const language of ["en", "fr", "de", "hu", "el", "ru"]) {
      for (const [tag, base, click] of VARIANTS) {
        for (const title of [undefined, LONG]) {
          const config = title ? (tag === "plant-card" ? { ...base, title } : { ...base, name: title }) : base;
          // The detail popup shows the plant's own name: its long name on the plant itself.
          const cfg = title && tag === "plant-card" && click ? { ...config, plants: config.plants.map((p, i) => (i === 0 ? { ...p, name: title } : p)) } : config;
          const out = await page.evaluate(check, { tag, config: cfg, click, hass: hassOf(), width, language, history: history() });
          for (const f of out) failures.push(`${language} ${tag}${click ? " detail" : ""} ${width}px${title ? " long title" : ""}: ${f}`);
        }
      }
    }
    await page.close();
  }
  assert.deepEqual(failures, []);
});

test("status pill: a title cut by less than a pixel sends it under the subtitle", { skip: !browser && "no Chromium or no build" }, async () => {
  const page = await openPage(400);
  const failures = [];
  for (const title of ["Living room", "Kitchen plants"]) {
    // The card's width a quarter of a pixel at a time: the title ends within a pixel of the room the pill leaves it
    // at a few of them.
    const out = await page.evaluate(
      async ({ hass, config }) => {
        const frames = (n) =>
          new Promise((r) => {
            const step = () => (n-- > 0 ? requestAnimationFrame(step) : r());
            step();
          });
        const root = document.getElementById("root");
        root.innerHTML = "";
        const el = document.createElement("plant-card");
        el.setConfig({ type: "custom:plant-card", ...config });
        el.hass = { ...hass, language: "en", locale: { language: "en" }, callService: () => {} };
        root.appendChild(el);
        await frames(4);
        const bad = [];
        const check = async (w) => {
          root.style.width = `${w}px`;
          await frames(3);
          const head = el.shadowRoot.querySelector(".hdr");
          const name = head.querySelector(".name");
          const range = document.createRange();
          range.selectNodeContents(name);
          const cut = range.getBoundingClientRect().width > name.getBoundingClientRect().width + 0.05;
          // Its label shown beside the title (a narrow card shows the dot alone by its CSS).
          const label = head.querySelector(".pill .ink")?.getBoundingClientRect().width > 1;
          const beside = label && !head.hasAttribute("data-wrap") && !head.hasAttribute("data-dot");
          if (cut && beside) bad.push(Math.round(w * 100) / 100);
          return beside;
        };
        // A quarter of a pixel at a time, then a fiftieth over the pixel and a half before the pill first stays
        // beside the title.
        let first = null;
        for (let w = 200; w <= 340; w += 0.25) if ((await check(w)) && first == null) first = w;
        if (first != null) for (let w = first - 1.5; w < first; w += 0.02) await check(w);
        return bad;
      },
      { hass: hassOf(), config: { ...indoorConfig, title } },
    );
    if (out.length) failures.push(`${title}: title cut beside the pill at ${out.join(", ")} px`);
  }
  await page.close();
  assert.deepEqual(failures, []);
});
