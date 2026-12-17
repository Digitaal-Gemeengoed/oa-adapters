import { plaatsPaneel } from "@digitaalgemeengoed/oa-paneel";
import "@digitaalgemeengoed/oa-paneel/style.css";
import { StructuurAdapter } from "../src/structuur-adapter";
import { extensieHerkomst } from "../src/collabora/kit-tekstverwerker";
import { EuroOfficeKitTekstverwerker } from "../src/eurooffice/kit-tekstverwerker";
import { EuroOfficeSamenwerk } from "../src/eurooffice/samenwerken";
import { statusbalk, toonProbleem, zorgVoorInlog } from "../src/host/statusbalk";
import { Samenwerken } from "../src/samenwerken";
import "../libreoffice/libreoffice.css";

/**
 * Proef: het paneel van de Office Assistent in de plugin voor Euro-Office.
 * Zie eurooffice-plugin/pakket (de plugin zelf) en
 * oa-uitrol/docs/ontwerp/eurooffice.md.
 */
const meld = statusbalk(document.getElementById("status")!, "");

async function start() {
  const herkomst = extensieHerkomst(location.search);
  if (window.parent === window || !herkomst) {
    document.getElementById("uitleg")!.hidden = false;
    return;
  }
  if (!(await zorgVoorInlog())) return;
  const tv = new EuroOfficeKitTekstverwerker(window.parent, herkomst);
  tv.meldKlaar();
  const plek = document.getElementById("paneel")!;
  try {
    const s = await tv.status();
    if (s.soort !== "tekst") {
      toonProbleem(plek, "In deze proef werkt de assistent alleen in tekstdocumenten.");
      return;
    }
    document.title = `${s.naam} — Office Assistent`;
  } catch (e) {
    toonProbleem(plek, `De assistent kan het document niet lezen: ${(e as Error).message}`);
    return;
  }
  // Samen bewerken (RTC 0.1), via pakket/kit-rtc.js.
  const samenwerken = new Samenwerken(new EuroOfficeSamenwerk(tv));
  plaatsPaneel(plek, new StructuurAdapter(tv, meld), { knoppen: "boven", samenwerken });
}

start();
