/**
 * Na het inloggen in een eigen venster (de assistent in een iframe van
 * Nextcloud of SharePoint): een sessiesleutel vragen met het cookie van dit
 * venster en die aan het iframe geven dat het venster opende. Alleen aan een
 * pagina op dit adres.
 */
import { koppelSessie } from "../src/host/statusbalk";

const tekst = document.getElementById("tekst")!;
const opener = window.opener as Window | null;
if (!opener) {
  tekst.textContent = "Je bent ingelogd. Sluit dit venster en ga terug naar het paneel.";
} else {
  void koppelSessie().then((sessie) => {
    if (!sessie) {
      tekst.textContent = "Inloggen lukte niet: de server gaf geen sessie. Sluit dit venster en probeer het opnieuw.";
      return;
    }
    opener.postMessage({ oa: "sessie", sessie }, location.origin);
    window.close();
  });
}
