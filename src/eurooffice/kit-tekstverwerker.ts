import { CollaboraKitTekstverwerker } from "../collabora/kit-tekstverwerker.js";

/**
 * Proef: Euro-Office (Document Server, bijvoorbeeld in Nextcloud) met de
 * Office Assistent als plugin *in* de editor. Dit paneel staat in een iframe
 * van de plugin (eurooffice-plugin/pakket); elke vraag gaat via postMessage
 * naar brug.js, die haar met Asc.plugin.executeCommand in de editor uitvoert
 * (oaKit, oaRtc). Dezelfde berichten als de Collabora-extensie, dus dezelfde
 * klasse met een andere naam.
 */
export class EuroOfficeKitTekstverwerker extends CollaboraKitTekstverwerker {
  override readonly id: string = "euro-office-plugin";
  override readonly naam: string = "Euro-Office (plugin, proef)";
  override readonly versie: string = "Euro-Office Document Server";
  protected override readonly editorNaam: string = "Euro-Office";
}
