// Pakt de Office Assistent voor de verkenner (verkenner-linux) in als
// dist/web/verkenner/oa-verkenner-basis.zip, in een map oa-verkenner/. De
// integratielaag voegt bij het downloaden instellingen.json toe met haar eigen
// adres (route /verkenner/oa-verkenner.zip).
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { zipSync } from "fflate";

const bron = new URL("../verkenner-linux/", import.meta.url).pathname;
const doel = new URL("../dist/web/verkenner/", import.meta.url).pathname;
const overslaan = new Set(["test", "__pycache__", ".pytest_cache", "instellingen.json"]);

const bestanden = {};
function voegToe(map) {
  for (const naam of readdirSync(map)) {
    if (overslaan.has(naam)) continue;
    const pad = join(map, naam);
    const rel = `oa-verkenner/${relative(bron, pad).split(sep).join("/")}`;
    if (statSync(pad).isDirectory()) voegToe(pad);
    else bestanden[rel] = naam.endsWith(".sh") ? [readFileSync(pad), { os: 3, attrs: 0o100755 << 16 }] : readFileSync(pad);
  }
}
voegToe(bron);
mkdirSync(doel, { recursive: true });
writeFileSync(join(doel, "oa-verkenner-basis.zip"), zipSync(bestanden, { level: 9 }));
console.log(`oa-verkenner-basis.zip: ${Object.keys(bestanden).length} bestanden`);
