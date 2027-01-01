# Changelog

## 1.4.0 - 2027-01-01

### Features
- **`animations: false`**: stops everything that moves in one card, its animations and its transitions, and keeps its states and its buttons. In YAML and in the visual editor, for the full card and the mini card. Nothing changes without it, and the reduced motion setting of the system still stops them everywhere.

### Performance
- The JavaScript files of the release are minified: they are about a quarter smaller, so dashboards download and read them faster. Nothing else changes.

## 1.3.1 - 2026-12-16

### Fixes
- Plant Monitor moisture, temperature and light thresholds now work with translated entity IDs. English IDs remain a fallback (#21).

## 1.3.0 - 2026-12-13

### Features
- A low sensor battery is flagged (#19): under `min_battery` (20 % by default, a number or an entity id) the plant reads **Battery low** after its own needs, counts in the overview's plants to watch, shows the battery and its level in orange among the tile's measures, and the detail's battery in orange. `min_battery` is in the visual editor with the other thresholds.

### Fixes
- The moisture gauge and the tiles' moisture bar take the status color only for a watering status (dry, too wet): a plant too dark, too cold or with a low battery no longer colors its moisture.

## 1.2.0 - 2026-12-13

### Features
- **Plant Monitor** (#17): when the plant's device has no light or battery sensor, they are found on the source device of its sensors — the device of the `external_sensor` of the moisture sensor, then of the temperature sensor (a ZHA Tuya SG502Z, say), with its illuminance or light level sensor. Only a fallback: the `light` and `battery` options and the plant's own device still come first; a sensor already used for another role is not taken again. The card also redraws when those source sensors change.

## 1.1.1 - 2026-12-13

### Fixes
- **Light**: an enum sensor of the device whose name only contains "light" (a backlight's mode, say) is no longer taken for the light level sensor; a level sensor is recognised by its `light_level` translation key or a light level name (`light_level`, `sunlight`, `sonnenlicht`…). The README now says that *Too dark* needs Home Assistant's Sun integration.

## 1.1.0 - 2026-12-13

### Features
- **Light** (#14): a `light` option per plant, found on the device by itself — an `illuminance` sensor (lux) or an enum sensor of levels such as ZHA's `light_level` of the Tuya SG502Z (Lowest … Highest). Shown next to the temperature and the moisture on the tile and the mini card (lux, klx from 1 000 lx, or the level's translated state), as a tile of its own in the detail (on a log scale, with its ideal range) and as a dotted yellow line in the last 24 hours.
- **Too dark**: `min_light` / `max_light` (lux, or a level or a state of a level sensor; the Plant Monitor's illuminance numbers when found). Below the minimum while the sun is at least 15° high, the plant is *Too dark* (amber). No default range, as the light varies through the day. Both options in the visual editor's ranges (lux).

## 1.0.5 - 2026-12-10

### Fixes
- Translations: a card built before its language had loaded — masonry view, a view kept in cache, a cold start of the mobile app — is now redrawn in that language once it is in, attached to the page or not; a language file that fails to load is fetched again (after 1, 2, 4, 8 then 16 s); the language picked in Home Assistant is fetched at start-up as well as the page's. The visual editor's labels and options follow too.
- Filter buttons follow the ha-* charter: outlined on a see-through face, the active one with an accent outline and no fill, 18 px radius.

## 1.0.4 - 2026-12-10

### Fixes

- Status pill: placed by measurement like on the other ha-* cards — beside the title only when the whole title and the pill's whole label fit there, else on its own line under the subtitle, else its dot alone on the title row; nothing goes out of the illustrated header nor over its ground bar. It used to sit beside the title whatever its length (the title cut) and showed its dot alone below a fixed width of 340 px. Placed again on any change of the card's width, even by a fraction of a pixel, and once the fonts are loaded; a title or a label cut by less than a pixel is seen (their widths measured from their text).

## 1.0.3 - 2026-12-08

### Fixes

- With a height set by the dashboard (rows of a Sections view), the card fills it and a plant's detail scrolls inside it instead of running over the next card; with no height set, the card still grows to the detail

## 1.0.2 - 2026-12-08

### Fixes

- A plant's detail taller than the tiles is no longer cut off: the card grows to show the whole detail (#8)

## 1.0.1 - 2026-11-27

### Fixes

- A long plant name no longer runs under the status pill: the pill sits at the end of the title row
- A device's air humidity sensor is no longer taken for the soil moisture
- "Updated … ago" in the detail moves on with time
- Two plants on the same sensor (or with none) get their own tile and detail
- From the keyboard, opening a plant's detail moves the focus to its close button

### Performance

- The entities of each device are indexed once per entity registry instead of scanned on every update

## 1.0.0 - 2026-11-27

### Features

- First release: the **Plant Card** (`custom:plant-card`) and the **Plant Mini Card** (`custom:plant-mini-card`)
- 79 illustrated plants (37 indoor, 42 outdoor) and 104 varieties (variegated leaves, black, lime, silver or purple foliage, flower and fruit colors)
- The drawing follows the sensors: dry, too wet, too cold or frost, pot too hot, with their animations
- Pot temperature and soil moisture against the ideal range of the species, set by kind of plant, by the Plant Monitor's thresholds or per plant
- Tiles with an indoor / outdoor filter, a detail popup with a moisture gauge, the pot temperature and the last 24 hours
- Works with any soil sensor, the Plant integration and the Plant Monitor custom integration (sensors and thresholds found from the device)
- Illustrated 90 px header (shelf and window, garden outdoors, night with a dark theme), visual editors, 22 languages
