# Office Assistent in Nextcloud: installeren

Voor de beheerder van een Nextcloud. De app zet de Office Assistent in **Bestanden**:

- een tabblad **Assistent** in de zijbalk, met Overzicht, Objecten, Metadateren, Classificeren, Workflow (taken en termijnen, zoals bij een Woo-verzoek) en Zoeken (in het register en in de bestanden van de medewerker in Nextcloud);
- het menu **Office Assistent** bij elk bestand en elke map;
- tekentjes achter de naam (in het platform, vertrouwelijk, legal hold …);
- het menu **Office Assistent** in de desktop- en mobiele clients.

De app zelf is klein. Het werk gebeurt in de pagina van de assistent, die van de server van de Office Assistent komt. Daardoor werkt een verbetering daar meteen ook in jullie Nextcloud.

## Wat je nodig hebt

- **Nextcloud 33 of nieuwer**, met toegang tot de opdrachtregel (`occ`).
- **Het adres van de Office Assistent**, bijvoorbeeld `https://oa.haarlem.dev`. Het zit al in de download van de Office-pagina.
- **Toestemming aan de kant van de assistent.** Geef het adres van je Nextcloud (bijvoorbeeld `https://cloud.gemeente.nl`) door aan de beheerder van de assistent. Die zet het in de instelling `OA_SAMENWERK`. Zonder dat weigert de assistent zich in je Nextcloud te tonen.
- **Optioneel:** de app *Nextcloud Office* (Collabora), om documenten in de browser te openen.

## Installeren

1. Download `officeassistent-<versie>.tar.gz` van de Office-pagina (kaart *Nextcloud*).
2. Pak het uit in de map `apps` of `custom_apps` van Nextcloud, als de gebruiker van de webserver:

   ```
   sudo -u www-data tar xzf officeassistent-*.tar.gz -C /var/www/nextcloud/custom_apps/
   ```

3. Zet de app aan:

   ```
   sudo -u www-data php /var/www/nextcloud/occ app:enable officeassistent
   ```

4. Draait Nextcloud in Docker (het officiële image), dan doe je hetzelfde in de container:

   ```
   docker cp officeassistent <container>:/var/www/html/custom_apps/
   docker exec -u www-data <container> php occ app:enable officeassistent
   ```

5. Open Bestanden en kies bij een document **Office Assistent → Assistent openen**.

Een ander adres van de assistent:

```
occ config:app:set officeassistent basis --value=https://oa.<domein>
```

## Bijwerken

1. Download de nieuwe versie.
2. Pak die uit over de oude heen (eerst verwijderen hoeft niet).
3. Voer `occ upgrade` uit.

De metadata bij de bestanden blijft bewaard.

## Inloggen

- **Hetzelfde domein:** staan Nextcloud en de assistent op hetzelfde domein (bijvoorbeeld `cloud.gemeente.nl` en `oa.gemeente.nl`), dan ben je in het tabblad meteen ingelogd als je al bij de assistent bent ingelogd.
- **Een ander domein:** dan toont het tabblad een knop **Inloggen**, die een eigen venster opent. Sta pop-upvensters toe voor je Nextcloud.
- **Twee aparte inlogs:** het inloggen in Nextcloud zelf en bij de assistent staan los van elkaar.

## Wat de app bijhoudt

- **Bij elk bestand of elke map** twee metadatavelden van Nextcloud: `oa-afdruk` (de identificatie in het platform) en `oa-kenmerken` (wat de tekentjes tonen). Iedereen die het bestand ziet, ziet ze. Alleen wie het bestand mag wijzigen, kan ze zetten.
- **In het bestand zelf:** bij kantoorbestanden (docx, xlsx, pptx, odt, ods, odp) staat de identificatie ook in het bestand. Vastleggen maakt dan één nieuwe versie.
- **Bij een map die als dossier of zaak is vastgelegd:** het bestand `.oa-map` in de map, zodat de verkenner op de eigen computer het via de desktopclient ook herkent.

## De desktop- en mobiele clients

Vanaf Nextcloud Desktop 33, Android 3.36 en iOS 7.3 staat **Office Assistent** in het menu van een bestand. Kies je het, dan opent het bestand in Nextcloud in de browser, met de zijbalk open. Je hoeft daarvoor niets in te stellen.

## Als het niet werkt

| Wat je ziet | Wat het is |
|---|---|
| In het tabblad: *Het adres van de Office Assistent is niet ingesteld* | Zet het adres met `occ config:app:set officeassistent basis …` (zie boven). |
| Het tabblad blijft leeg of de browser meldt dat de pagina geweigerd wordt | Je Nextcloud staat nog niet in `OA_SAMENWERK` bij de assistent. Vraag de beheerder van de assistent. |
| De knop **Inloggen** doet niets | De browser houdt het venster tegen. Sta pop-ups toe voor je Nextcloud. |
| *De metadata kon niet worden opgeslagen* | Je mag het bestand niet wijzigen, of de app is niet goed aangezet. Zet haar opnieuw aan met `occ app:enable officeassistent`. |
| Geen tekentjes in de lijst | Ververs de pagina. Tekentjes staan alleen bij stukken die in het platform staan. |

Logboek: **Instellingen → Beheer → Logboek** in Nextcloud, en in de browser de console bij het tabblad.

## Verwijderen

```
occ app:disable officeassistent
occ app:remove officeassistent
```

De metadata bij de bestanden blijft staan. De identificatie in kantoorbestanden en de `.oa-map`-bestanden blijven ook. Ze doen niets zonder de assistent.

## Meer weten

Het ontwerp, met beveiliging en grenzen, staat in [samenwerken.md](https://gh.ali360.cloudns.ch/Digitaal-Gemeengoed/oa-uitrol/blob/main/docs/ontwerp/samenwerken.md).
