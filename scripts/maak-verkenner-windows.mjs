// Pakt het naastvenster voor de Windows Verkenner in als
// dist/web/verkenner/oa-verkenner-windows-basis.zip, in een map
// oa-verkenner-windows/. De gedeelde bestandslaag (oa_verkenner: bestanden,
// brug, pdf) komt uit verkenner-linux; de Linux-onderdelen (Nemo, GTK) niet.
// De integratielaag voegt bij het downloaden instellingen.json toe met haar
// eigen adres (route /verkenner/oa-verkenner-windows.zip).
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { zipSync } from "fflate";

const wortel = new URL("../", import.meta.url).pathname;
const win = join(wortel, "verkenner-windows");
const doel = join(wortel, "dist", "web", "verkenner");
const overslaan = new Set(["test", "__pycache__", ".pytest_cache", "instellingen.json"]);
const GEDEELD = ["__init__.py", "bestanden.py", "brug.py", "pdf.py"];

// .cmd en .ps1 (en de leesmij) met CRLF: cmd.exe en Kladblok verwachten dat.
function windowsRegels(naam, inhoud) {
  if (!/\.(cmd|ps1|txt)$/i.test(naam)) return inhoud;
  return Buffer.from(inhoud.toString("utf8").replace(/\r?\n/g, "\r\n"), "utf8");
}

const bestanden = {};
function voegToe(map) {
  for (const naam of readdirSync(map)) {
    if (overslaan.has(naam)) continue;
    const pad = join(map, naam);
    if (statSync(pad).isDirectory()) voegToe(pad);
    else bestanden[`oa-verkenner-windows/${relative(win, pad).split(sep).join("/")}`] = windowsRegels(naam, readFileSync(pad));
  }
}
voegToe(win);
for (const naam of GEDEELD) bestanden[`oa-verkenner-windows/oa_verkenner/${naam}`] = readFileSync(join(wortel, "verkenner-linux", "oa_verkenner", naam));
mkdirSync(doel, { recursive: true });
writeFileSync(join(doel, "oa-verkenner-windows-basis.zip"), zipSync(bestanden, { level: 9 }));
console.log(`oa-verkenner-windows-basis.zip: ${Object.keys(bestanden).length} bestanden`);
