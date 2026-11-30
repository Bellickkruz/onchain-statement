// Writes the tier creatures as standalone SVGs for the page (public/creatures/<tier>.svg).
// Run after editing core/creatures.mjs:  node scripts/build-assets.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { CREATURES } from "../core/creatures.mjs";

const dir = new URL("../public/creatures/", import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [key, draw] of Object.entries(CREATURES)) {
  writeFileSync(new URL(`${key}.svg`, dir), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 340">${draw()}</svg>\n`);
}
console.log(`Wrote ${Object.keys(CREATURES).length} creatures`);
