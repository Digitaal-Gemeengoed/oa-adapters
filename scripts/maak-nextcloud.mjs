// Pakt de Nextcloud-app in als dist/web/nextcloud/officeassistent-basis.zip
// (map officeassistent/). De bundels in officeassistent/js/ worden
// meegeleverd (cd nextcloud-app && npm run build, zoals bij Nextcloud-apps).
// De integratielaag maakt er bij het downloaden officeassistent-<versie>.tar.gz
// van, met het adres van de assistent in instellingen.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { zipSync } from "fflate";

const wortel = new URL("../", import.meta.url).pathname;
const app = join(wortel, "nextcloud-app", "officeassistent");
const doel = join(wortel, "dist", "web", "nextcloud");
if (!existsSync(join(app, "js", "officeassistent-main.mjs"))) throw new Error("De bundels van de Nextcloud-app ontbreken: cd nextcloud-app && npm run build");

const bestanden = {};
(function voegToe(map) {
  for (const naam of readdirSync(map)) {
    if (naam === "instellingen.json") continue;
    const pad = join(map, naam);
    if (statSync(pad).isDirectory()) voegToe(pad);
    else bestanden[`officeassistent/${relative(app, pad).split(sep).join("/")}`] = readFileSync(pad);
  }
})(app);
mkdirSync(doel, { recursive: true });
writeFileSync(join(doel, "officeassistent-basis.zip"), zipSync(bestanden, { level: 9 }));
console.log(`officeassistent-basis.zip: ${Object.keys(bestanden).length} bestanden`);
