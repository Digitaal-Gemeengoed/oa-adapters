/**
 * Vroeg geladen (Util::addInitScript), vóór Bestanden de lijst ophaalt: de
 * metadata van de assistent komt dan mee met elk bestand (node.attributes),
 * voor de tekentjes in de lijst.
 */
import { registerDavProperty } from "@nextcloud/files/dav";

registerDavProperty("nc:metadata-oa-afdruk");
registerDavProperty("nc:metadata-oa-kenmerken");
