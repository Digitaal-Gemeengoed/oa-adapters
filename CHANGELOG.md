# Wijzigingen

## 0.46.0 — 2026-12-17

- **Euro-Office** (proef): de Office Assistent als plugin in de editor (`eurooffice-plugin/pakket`), met het paneel op `oa.<domein>/eurooffice-extensie/` (`EuroOfficeKitTekstverwerker`, `EuroOfficeSamenwerk`). Zelfde opzet en berichten als de Collabora-extensie.
  - `kit.js`: lezen en beoordelen, herstellen op een plek (kopniveau, kopregel, alternatieve tekst, linktekst), tonen, eigenschappen, tekst vervangen (heel woord), selectie — met de Office JavaScript API.
  - `kit-rtc.js`: samen bewerken. Ankers als verborgen bladwijzers `_oa_<id>` (gelijk aan LibreOffice en Word), schrijven per teken met behoud van de opmaak van de bron-run, grendel als vergrendeld inhoudsbesturingselement met label, cursor en *ga naar*, teller uit de geschiedenis van de editor.
  - `test/eurooffice-kit.test.ts` tegen een nagebootste editor. **Niet getoetst in een echte Euro-Office**; zie `eurooffice-plugin/README.md`.
- `CollaboraKitTekstverwerker`: naam van de editor in meldingen instelbaar (voor Euro-Office).

## 0.45.0 — 2026-12-17

- Samen bewerken in **Word** (desktop en web): `src/word/samenwerken.ts` (`WordSamenwerk`), aangesloten in het takenvenster (WordApi 1.4 of nieuwer).
  - Lezen en schrijven via de **OOXML van de alinea** (`src/word/ooxml-rtc.ts`): Office.js kan niet vanaf teken n bewerken, dus voert de adapter de bewerkingen uit op de runs en zet de alinea terug met `insertOoxml`. Elke run houdt zijn eigen opmaak (lettertype, kleur, markering); bladwijzers, velden en afbeeldingen blijven op hun plek. Links als `w:hyperlink` met eigen relaties; `w:rPr` in de volgorde die Word eist.
  - Ankers als verborgen bladwijzers; stijlen via `styleBuiltIn` (taalonafhankelijk) en de gedeelde namen; de grendel als inhoudsbesturingselement dat niet bewerkt mag worden, met de naam als zichtbaar label (*Ans typt hier*).
  - Snel: `onParagraphChanged`/`Added`/`Deleted` (WordApi 1.6) en de selectie; zonder 1.6 een afdruk van de tekst als teller. Alleen het blok van de cursor lezen.
  - Opmaakprofielen: de afdruk (WordApi 1.5); overnemen kan in Word nog niet (dan opnieuw openen).
  - **Niet getoetst in een echte Word.** Het OOXML-deel wel: `test/word-rtc.test.ts` met een docx uit LibreOffice (`test/data/rtc-word-pakket.xml`), en heen en terug via LibreOffice (tekst, opmaak, ankers en het lettertype blijven).
- `.gitignore`: `test/data/` stond (onbedoeld) uitgesloten door de regel `data/`; nu niet meer. Daardoor ontbraken ook de testbestanden van de pdf- en handtekeningtoetsen in git.

## 0.44.0 — 2026-12-17

- Samen bewerken: **snellere adapters**. Van typen bij de een tot de tekst bij de ander: van ±700 ms naar ±20 ms (gemeten in `test/samenwerken.test.ts`, twee deelnemers via de echte samenwerkdienst op dezelfde machine; over het netwerk komt de reistijd erbij).
  - **Meteen tikken bij een gebeurtenis** in plaats van elke 700 ms te kijken: de editor meldt typen en cursorbewegingen (`opWijziging`), en een wijziging van een ander laat de sessie direct schrijven. Daarna een paar seconden snel (150 ms), in rust 1 tot 2 seconden.
  - **Alleen het blok van de cursor lezen** zolang het aantal alinea's gelijk blijft (`snelleStand`, `leesBlok`); het hele document alleen bij een andere structuur, als het blok van de cursor niet veranderde, en als vangnet elke 5 seconden (alleen als er iets veranderde).
  - LibreOffice-extensie 0.23.0: de teller meldt ook cursorbewegingen; `/rtc/wacht` (lang wachten, niet op de hoofdthread, ook via het kanaal van de webweergave), `/rtc/blok`, en `/rtc/stand` met het aantal alinea's. Vragen die elke tik komen, slaan de aparte controle op het document over (één stap op de hoofdthread minder).
  - Collabora-extensie 0.5.0: `snelle-stand` en `blok` in `kit-rtc.js`; meldingen via `onModified` en `onSelectionChanged`.

## 0.43.0 — 2026-12-17

- Samen bewerken: de cursors van anderen en het overnemen van opmaakprofielen (stap 3 en 4).
  - **Cursors**: de plek in de alinea gaat mee in de aanwezigheid als relatieve positie in het model (`Y.RelativePosition`), dus los van hoe een editor tekens telt en blijvend juist als er intussen getypt wordt. De samenwerkmodule geeft het paneel de kaart van het document (`kaart`) en per deelnemer de plek (`kolom`). *Ga naar* gaat naar die plek. In het document zelf tekent de assistent niets (dat zou het document wijzigen).
  - **Opmaakprofielen**: de adapter geeft een afdruk van de profielen (`stijlAfdruk`); verandert die, dan krijgen de anderen een melding via het model. Legt de wijziger daarna een versie vast, dan kunnen de anderen de profielen uit die versie overnemen (`neemStijlenOver`, in LibreOffice met `loadStylesFromURL`; paginaprofielen niet, want die dragen kop- en voetteksten). De tekst blijft staan.
  - LibreOffice-extensie 0.22.0 (`/rtc/stijl-afdruk`, `/rtc/stijlen-overnemen`, *Ga naar* met plek). Collabora-extensie 0.4.0: de afdruk wel, overnemen nog niet (dan opnieuw openen).
- oa-paneel 0.30.0.

## 0.42.0 — 2026-12-17

- Samen bewerken: opmaak in de tekst en alineastijlen gaan mee (stap 1 en 2 na RTC 0.1).
  - **Opmaak in de tekst:** vet, cursief, onderstreept, doorgehaald, superscript, subscript en links, als kenmerken in het gedeelde model (`src/samenwerken/opmaak.ts`). Alleen directe opmaak telt; wat de alineastijl geeft (een kop is vet) niet.
  - **Schrijven als bewerkingen** (`pasToe`): weg, erbij en opmaak op een plek in de alinea, in plaats van de hele alinea te vervangen. Wat het model niet kent (lettertype, markering, tekenopmaakprofiel) blijft daardoor staan. Voorheen verdween opmaak in een alinea die een ander had gewijzigd.
  - **Alineastijlen** in een gedeelde naam (`kop2`, `standaard`, `platte-tekst`, `citaat`, `eigen:<naam>` …), met een vertaaltabel per editor; elke stijl gaat mee, niet alleen kop, lijst of alinea. Een stijl die de ontvanger niet heeft, valt terug op kop/lijst/alinea.
  - LibreOffice-extensie 0.21.0 (`oa_rtc.py`, route `/rtc/pas-toe`); met 0.20.0 werkt samen bewerken zoals voorheen, zonder opmaak. Collabora-extensie 0.3.0 (`kit-rtc.js`, dezelfde toetsen als de Python-kant).
  - Toetsen: bewerkingen tussen twee standen, de binding met opmaak en stijl, en in LibreOffice: directe opmaak lezen, bewerkingen toepassen met een lettertype dat blijft staan, schrijven en invoegen met opmaak, gedeelde stijlnamen en een eigen stijl uit het sjabloon.

## 0.41.0 — 2026-12-17

- Samen bewerken (RTC 0.1, W3 met de adapters voor LibreOffice en Collabora). Zie `claude/OA-ontwerp-samen-bewerken.md`.
  - `src/samenwerken/`: de samenwerkmodule. `Samenwerken` verbindt met de samenwerkdienst (oa-samenwerken; meldingen via SSE, de kamer via WebSocket met het protocol van Yjs en de eigen berichten 100–112), houdt het lokale model bij, zet de aanwezigheid en de zachte grendels, en geeft het paneel de toestand (`SamenwerkStand`). `Modelbinding` houdt model en document gelijk met een drieweg-vergelijking (basis, document, model): eigen wijzigingen gaan als bewerking naar `Y.Text`, die van anderen schrijft de adapter in het document; een blok met de eigen cursor wacht. Lezers sturen niets; na een geweigerde wijziging laadt het model opnieuw; na een onderbreking voegt Yjs samen wat intussen aan beide kanten gebeurde.
  - `SamenwerkAdapter`: ankers, blokken, wijzigingsteller, schrijven, invoegen, verwijderen, cursor, grendels, *Ga naar*.
  - LibreOffice (extensie 0.20.0): `oa_rtc.py` en de routes `/rtc/…` van de brug; `LibreOfficeSamenwerk`. Een wijzigingsteller (XModifyListener) zorgt dat het paneel het document alleen leest als het veranderde; stand en cursor komen in één vraag per tik. Grendels gaan weg als het paneel sluit.
  - Collabora (extensie 0.2.0): `pakket/kit-rtc.js` (dezelfde werking als `oa_rtc.py`, en dezelfde toetsen: `test/test_kit_rtc.py` draait `test_rtc.py` op de kit), `brug.js` geeft alleen de vaste opdrachten van `oaRtc` door; `CollaboraSamenwerk`.
  - Beide: schrijven in een vergrendelde alinea (de tekst van de ander) zet de beveiliging even uit; stijlen die de editor niet kent, worden de eigen stijl voor die soort (Word *Kop 2* → *Heading 2*).
  - Aangesloten in `libreoffice/main.ts` (Writer, extensie 0.20.0 of nieuwer) en `collabora-extensie/main.ts`; nog niet in Word.
  - Toetsen: `test/samenwerken.test.ts` (binding zonder netwerk, en twee of drie deelnemers tegen de echte samenwerkdienst: aansluiten, schrijven, invoegen en wissen, grendel, alleen lezen, exclusief met toegang vragen, verbinding weg en terug), `libreoffice-extensie/test/test_rtc.py` en de brug in `test_brug.py`.
- Afhankelijkheden: `yjs`, `y-protocols`, `lib0`; oa-paneel 0.29.0.

## 0.40.1 — 2026-12-17

- Spike W1 samen bewerken (RTC 0.1), in `spikes/rtc/`; los van het paneel en de Collabora-extensie.
  - `collabora/kit-rtc.js`: ankers (verborgen bladwijzers `_oa_<id>` om elke alinea), blok vervangen, cursor, grendel (beveiligde sectie) en vingerafdrukken via UNO; 15 tests tegen een echte LibreOffice.
  - `word/rtc-word.ts` en de spikepagina `/spikes/rtc/word/` voor het takenvenster van Word: draait S1–S4 en S6 en toont per stap de uitkomst en de tijd.
  - Bevindingen in `spikes/rtc/README.md`.

## 0.40.0 — 2026-12-15

- Pdf: de metadata in het bestand, zoals bij kantoorbestanden. Titel, omschrijving, auteur en trefwoorden in het Info-woordenboek én de XMP-metadata (zodat ze overeenkomen, PDF/A), de taal in /Lang, de overige velden als eigen Info-velden, de afdruk als /OaAfdruk. Alles als incrementele update: de bestaande bytes blijven gelijk. Lezen ook: wat al in de pdf stond, wordt een voorstel. In de verkenner (`oa_verkenner/pdf.py`, verkenner 0.11.0) en in Nextcloud (`samenwerk/pdfbestand.ts`), met dezelfde testbestanden in `test/data`.
- Digitale handtekeningen in pdf, Word/Excel/PowerPoint en OpenDocument: herkennen (met de naam van de ondertekenaar), en vóór de eerste schrijfactie de medewerker vragen wat er moet gebeuren (venster in de verkennerpagina; de keuze blijft per bestand bewaard).
  - Pdf: *Toevoegen, handtekening laten staan* (getoetst met pyHanko: de handtekening blijft intact en geldig, de wijziging telt als de lichtste soort; de taal zet de assistent dan niet, want die wijzigt de catalogus), *Handtekening verwijderen* of *Niets in het bestand zetten*.
  - Word en OpenDocument (de handtekening vervalt bij elke wijziging): *Handtekening verwijderen en toevoegen* of *Niets in het bestand zetten*.
  - Niets in het bestand: de afdruk staat dan naast het bestand (`alleenErnaast`), de metadata alleen in het platform.
- Brug: `GET/DELETE …/ondertekening`; de beschrijving van een bestand meldt `eigenschappen` en `ondertekening`, zodat een oudere verkenner op de computer van de medewerker blijft werken zoals hij werkte.

## 0.39.0 — 2026-12-07

- Verkenner 0.10.0: ook voor **Nautilus** (Bestanden van GNOME en Ubuntu) en **Dolphin** (KDE Plasma).
  - Nautilus (nautilus-python 4, Nautilus 43 en later): het menu Office Assistent (Assistent openen, Metadateren, Classificeren, Workflow), dezelfde kolommen en emblemen als in Nemo, en een blok *Office Assistent* in Eigenschappen. De assistent opent in het eigen venster: Nautilus laat geen paneel of balk in het venster toe.
  - Dolphin: een servicemenu met dezelfde vier acties, in `~/.local/share/kio/servicemenus/` (uitvoerbaar, voor Plasma 6). Geen kolommen; emblemen vragen een C++-plugin en volgen alleen als daar vraag naar is.
  - `installeer.sh` installeert voor elke verkenner die op de computer staat; `OA_VERKENNERS` beperkt dat. Nemo is niet meer verplicht.
  - *Toon in de verkenner* opent de verkenner van het bureaublad (Dolphin, Nautilus of Nemo) met het bestand geselecteerd; de registratie noemt die verkenner.
  - Het assistentvenster kent ook de modules Workflow en Zoeken (`--module flow`, `--module zoek`); in Nemo staat Workflow nu ook in het menu.
  - Wat de uitbreidingen tonen staat in `oa_verkenner/weergave.py`, gedeeld door Nemo en Nautilus.

## 0.38.1 — 2026-12-07

- Nextcloud-app 0.1.3: voorbeeld óf assistent. Boven de tabbladen toont Nextcloud een voorbeeld van het bestand (tot 250 px hoog); samen met de assistent paste dat niet in beeld.
  - Op het tabblad Assistent is het voorbeeld nu verborgen. De knop *Voorbeeld tonen* wisselt naar het voorbeeld; *Assistent tonen* wisselt terug. De keuze blijft bewaard in de browser.
  - Op de andere tabbladen (Delen, Activiteit, Versies) staat het voorbeeld er gewoon.
  - De knop staat er alleen als het bestand een voorbeeld heeft.
  - De assistent is nu precies zo hoog als de ruimte tot onder in de zijbalk, ook bij een ander venster of bestand.

## 0.38.0 — 2026-12-02

- Verkenner (Nemo 0.9.0, Windows 0.2.0): de brug zoekt op naam in de eigen map en op de gekoppelde schijven (`GET /zoek`), begrensd in tijd en aantal. De module Zoeken staat erbij.
- Nextcloud-app 0.1.2: zoeken in de bestanden van de medewerker via WebDAV SEARCH. De module Zoeken staat erbij.

## 0.37.0 — 2026-12-02

- Verkenner en Nextcloud: de stukken van een Woo-dossier lakken en beoordelen in de module Workflow (oa-paneel 0.27.0).

## 0.36.0 — 2026-12-02

- Verkenner en Nextcloud: de module *Workflow* staat erbij (oa-paneel 0.26.0).
- Nextcloud-app 0.1.1: menu-item *Office Assistent → Workflow*.

## 0.35.2 — 2026-12-02

- Nextcloud-app: installatiehandleiding voor de beheerder van een Nextcloud (`nextcloud-app/officeassistent/INSTALLEREN.md`, ook in het archief).

## 0.35.1 — 2026-12-02

- Met oa-paneel 0.25.1: Classificeren noemt de attributen al voor er een klasse gekozen is.

## 0.35.0 — 2026-12-01

- **Nextcloud-app Office Assistent 0.1.0 (`nextcloud-app/`, Nextcloud 33 en nieuwer).**
  - Een tabblad *Assistent* in de zijbalk van Bestanden: de pagina `/verkenner` in een iframe, met Overzicht, Objecten, Metadateren en Classificeren.
  - Een menu *Office Assistent* (Assistent openen, Metadateren, Classificeren; ook voor meer bestanden).
  - Tekentjes achter de naam, zoals in Nemo, plus *in het platform*.
  - Het menu in de desktop- en mobiele clients (Client Integration API).
  - De afdruk staat in de metadata van het bestand (`oa-afdruk`, `oa-kenmerken`) en bij kantoorbestanden ook in het bestand: één versie per vastlegging.
  - Een map, dossier of zaak krijgt de afdruk in de metadata en `.oa-map`.
  - De bundels in `nextcloud-app/officeassistent/js/` worden meegeleverd; `scripts/maak-nextcloud.mjs` pakt de app in als `dist/web/nextcloud/officeassistent-basis.zip`.
  - Ontwerp: `oa-uitrol/docs/ontwerp/samenwerken.md`.
- **De bestandslaag op bytes (`src/samenwerk/`)**, overgezet uit `bestanden.py`, voor Nextcloud en straks SharePoint:
  - tekst als html (pdf met pdf.js, pas geladen als er een pdf is);
  - eigenschappen en de afdruk in OOXML en ODF;
  - een werkkopie die alle wijzigingen van één handeling in één keer terugschrijft.

  Kruislings getoetst met de Python-kant en LibreOffice. Nieuwe afhankelijkheid: `pdfjs-dist`; voor de toetsen `@xmldom/xmldom`.
- **De verkennerpagina in een iframe** (`#brug=bericht&ouder=…`): berichten alleen met het venster erboven. Inloggen gaat via een eigen venster als het cookie niet meekomt (`verkenner/koppel.html`; een sessiesleutel als `Authorization`). De werkomgeving heet *Nextcloud*.
- **Verkenner 0.8.2:** op Windows leest de verkenner een placeholder van de Nextcloud-client of OneDrive (bestanden op aanvraag) niet voor een lijst of map, alleen als het het enige gekozen bestand is.

## 0.34.0 — 2026-12-01

- **Verkenner: de lijst met gekozen bestanden en mappen staat in een eigen module, Objecten**, in plaats van boven het paneel. Bovenaan blijft een smalle kop: het gekozen stuk, in welke map het staat (of bij de map: hoeveel erin zit), *Toon in de verkenner* en *Openen*. In Objecten staan de lijst en *Naar het platform (n)*; het getal op de knop is het aantal dat nog niet in het platform staat. Een stuk kiezen in de lijst opent het Overzicht ervan. Bij één bestand is er geen Objecten. Bij een nieuwe selectie blijft de module open die open was. Geldt voor Nemo en het venster naast de Windows Verkenner (dezelfde pagina; niets opnieuw installeren).
- De werkbalken van de editors tonen alleen de modules die daar horen (niet Objecten).

## 0.33.0 — 2026-12-01

- **Verkenner voor Windows 0.1.0 (nieuw, nog niet op Windows getest): de assistent in een eigen venster naast de Windows Verkenner.** Het venster (pywebview met WebView2) laadt dezelfde pagina `/verkenner` als in Nemo en volgt wat je in het actieve tabblad van de Verkenner selecteert. Rechtermuismenu *Office Assistent* (Assistent openen, Metadateren, Classificeren) op bestanden, mappen en de achtergrond van een map; in Windows 11 onder *Meer opties weergeven*. Meerdere gekozen bestanden komen samen in één venster. Een map die een dossier of zaak is, krijgt een pictogram via `desktop.ini`. Installeren zonder beheerdersrechten met `installeer.cmd` (eigen Python in `%LOCALAPPDATA%\OfficeAssistent`). De zip `oa-verkenner-windows-basis.zip` wordt meegebouwd (`scripts/maak-verkenner-windows.mjs`). Ontwerp: `oa-uitrol/docs/ontwerp/verkenner-windows.md`.
- Verkenner 0.8.1: de bestandslaag werkt ook op Windows (alternatieve gegevensstromen voor de afdruk bij platte tekst, `desktop.ini`, pypdf als pdftotext ontbreekt, `explorer /select`). De pagina `/verkenner` kent naast de lokale brug ook de brug in een pywebview-venster en noemt de werkomgeving *Windows Verkenner* als de brug dat zegt.

## 0.32.0 — 2026-12-01

- **Verkenner 0.8.0: tekentjes achter de naam, zoals in de demo (alleen Nemo).** In de lijstweergave staan in de naamkolom kleine tekentjes in de kleuren van de demo: vertrouwelijk, in gebruik, wijzigingsvoorstel, legal hold, onder bewaartermijn, vergrendeld, persoonlijk, nog metadateren. Boven een tekentje zegt een tooltip wat het betekent. De uitbreiding voegt ze toe aan de GtkTreeView van Nemo; bij het tekenen wordt niets gelezen (de kenmerken komen van het lezen per bestand).
- Op het pictogram blijven alleen de belangrijkste emblemen (in het platform, legal hold, vergrendeld, persoonlijk, in gebruik, vernietigd), ook voor de pictogramweergave, waar tekentjes niet kunnen.

## 0.31.0 — 2026-12-01

- **Verkenner 0.7.0: kolommen en pictogrammen zoals in de demo.** Nieuwe kolom **Lock**: wat het object vastzet (*in gebruik door …* als een kantoorprogramma het open heeft, *vergrendeld*, *legal hold*, *bewaartermijn*). Kolom **Status (OA)**: de status als het object die heeft (in bewerking, definitief, lopend, afgesloten), anders zakelijk, persoonlijk of nog metadateren. Verder **Kenmerk** (zaaknummer, dossierkenmerk) en **Gewijzigd door (OA)**; *Bewaren tot* heet nu **Bewaring**; de classificatie kort (*11.1.6 Verleend*).
- Emblemen zoals in de demo: legal hold, onder bewaartermijn, nog metadateren, vertrouwelijk, wijzigingsvoorstel, in gebruik. Een map die een zaak of dossier is, krijgt het pictogram van de demo (zaak, projectdossier, objectdossier, personeelsdossier, Woo-dossier, dossier).
- *In gebruik* komt uit het vergrendelbestand naast het document (LibreOffice `.~lock.<naam>#`, Word en Excel `~$<naam>`).
- Bij een map staan geregistreerde submappen (map, dossier, zaak) ook in de lijst van het paneel, zodat hun kenmerken en pictogram bijblijven.
- `installeer.sh` zet de kolommen Status, Lock, Classificatie en Bewaring aan in Nemo, vooraan na naam en grootte.
- oa-contract 0.16.3.

## 0.30.1 — 2026-12-01

- Verkenner: een handje boven de knoppen in de lijst; oa-paneel 0.24.5.

## 0.30.0 — 2026-12-01

- **Verkenner 0.6.0: mappen als map, dossier of zaak.** Een map selecteren (of geen selectie) toont de map zelf bovenaan, dan de bestanden erin. De identificatie van een geregistreerde map staat in `.oa-map` in de map (werkt ook op SMB en WebDAV). Nemo toont embleem en kolommen ook bij mappen, en de balk zegt *deze map is een dossier in het platform*.
- *Naar het platform (n)* in een geregistreerde map: met *Ook bij dossier … voegen* (standaard aan). Mappen, dossiers en zaken staan niet in de keuze van objecttypen voor bestanden.
- Bewaren tot zonder datum: *5 jaar (nog niet ingegaan)* in plaats van `P5Y`.
- oa-contract 0.16.2, oa-kern 0.16.3, oa-paneel 0.24.4. Ontwerp: `oa-uitrol/docs/ontwerp/aggregaties.md`.

## 0.29.0 — 2026-12-01

- **Verkenner 0.5.0: vernietigde stukken.** Een kopie van een stuk dat in het platform is vernietigd of overgebracht, krijgt het embleem *vernietigd* en de status *vernietigd* of *overgebracht* in de kolom. In het paneel: *Deze kopie verwijderen…* (de brug: `DELETE /bestand/<id>`). De assistent verwijdert nooit uit zichzelf.
- Verkenner: getest op SMB-shares via gvfs (`smb://`): werkkopie, afdruk, eigenschappen en verwijderen werken; een geweigerde schrijfactie (geen schrijfrechten) heeft nu een eigen melding.
- oa-contract 0.16.1, oa-kern 0.16.2, oa-paneel 0.24.3. Ontwerp: `oa-uitrol/docs/ontwerp/vernietigen.md`.

## 0.28.1 — 2026-12-01

- **Verkenner 0.4.1: werkkopieën blijven niet staan.** Een werkkopie is een kopie van een document (mogelijk met persoonsgegevens). Na terugzetten op de netwerkschijf wordt ze verwijderd (echt, niet naar de prullenbak); een kopie om alleen te lezen tien minuten na het laatste gebruik; en bij het starten en afsluiten alle kopieën zonder wachtende wijzigingen. Eerder bleven ze als leescache staan tot de map groter werd dan 500 MB.

## 0.28.0 — 2026-12-01

- **Verkenner 0.4.0: werkkopie op een netwerkschijf.** Een bestand op een WebDAV-schijf haalt de assistent één keer op naar een werkkopie op de eigen computer; alle wijzigingen van één handeling (de afdruk en de documenteigenschappen) gaan daarin, en kort na de laatste wijziging gaat het bestand in één upload terug. Eerder was elke eigenschap een aparte upload (bij een MDTO-stuk tientallen); bij de documentendienst werd elke upload een (samengevoegde) versie, en een tweede upload terwijl gvfs de vorige nog verstuurde gaf "Operation not supported".
- **Een geweigerde upload wordt opgemerkt.** gvfs meldt het niet als de server een upload weigert: schrijven en sluiten "lukken", de server houdt het oude bestand. De assistent controleert na de upload of het bestand er echt zo staat (grootte en tijd; bij twijfel de inhoud). Lukt het niet, dan blijft de werkkopie bewaard (ook na herstarten), toont het paneel een blijvende melding met de reden en de knop **Opnieuw opslaan**, en probeert de assistent het opnieuw bij de volgende wijziging, bij het starten en bij het afsluiten van Nemo.
- **Niet overschrijven:** is het bestand op de schijf intussen door iemand anders gewijzigd, dan zet de assistent haar werkkopie niet terug en meldt ze dat.
- Nieuw: `POST /bestand/<id>/opslaan` in de brug; tests `test/test_werkkopie.py`.

## 0.27.0 — 2026-12-01

- **Verkenner 0.3.0: gewone WebDAV-schijven.** De assistent werkt ook op een gekoppelde schijf in Nemo (Nextcloud en dergelijke, via gvfs; ook smb en sftp): kolommen, emblemen, de balk en het paneel, en vastleggen. Op zo'n schijf opent Nemo geen bestanden voor kolommen en emblemen; die komen uit een lijst op de eigen computer, zolang grootte en tijd van het bestand gelijk zijn. Schrijven gaat in één keer naar de schijf.
- **De afdruk in de pdf zelf** (`/OaAfdruk` in het Info-woordenboek), als incrementele update: de bestaande bytes blijven gelijk, een digitale handtekening blijft geldig. Een pdf wordt zo overal herkend, ook als kopie of op een schijf zonder uitgebreide attributen. Versleutelde pdf's: zoals voorheen het attribuut. Nieuw: `oa_verkenner/pdf.py`, `test/test_pdf.py`.
- In Nemo draait de koppeling met de bestanden in een eigen hulpproces (`oa_verkenner/hulp.py`): Python-threads kregen in Nemo maar af en toe de beurt (één `/status` op een netwerkschijf duurde ruim 20 seconden), en een trage schijf houdt Nemo nu niet op.
- Hersteld: een andere selectie tijdens het laden van het paneel ging verloren; daarna vroeg het paneel naar een bestand dat niet meer bij de selectie hoorde. De verkennerpagina luistert nu meteen en laadt na afloop opnieuw.
- Hersteld: na een update van de server kon de webweergave een oude pagina uit haar cache tonen; ze cachet nu zo min mogelijk.

## 0.26.0 — 2026-12-01

- **Verkenner 0.2.0: het paneel in Nemo zelf.** Het paneel staat rechts in het Nemo-venster, zoals in de demo, en volgt de selectie: één bestand, meerdere, of geen (dan de documenten in de map). Blijft het gekozen bestand in de selectie, dan blijft het paneel staan. Openen en sluiten met de knop **Paneel** in de balk of Ctrl+Alt+A; open of dicht en de breedte worden onthouden. Het menu **Office Assistent** opent het paneel op Metadateren of Classificeren. Na vastleggen werkt Nemo emblemen, kolommen en de telling in de balk meteen bij. Lukt het plaatsen niet, of staat `"paneelInNemo": false` in `instellingen.json`, dan opent het eigen venster zoals in 0.1.0.
  - Nieuw: `oa_verkenner/web.py` (webweergave en brug, gedeeld door het eigen venster en Nemo) en `oa_verkenner/zijpaneel.py`.
  - De verkennerpagina toont **Toon in de verkenner** alleen in het eigen venster, en een eigen tekst als er niets te tonen is.
- Hersteld: een tekstbestand (txt, md, csv) kon niet naar het platform; de verkenner gaf het formaat `txt` door, het platform kent `tekst`. Ook docm, xlsm en pptx-varianten krijgen nu het formaat van het platform.
- Hersteld: `oa-verkenner` gestart vanuit een map met een eigen map `oa_verkenner` (zoals de uitgepakte download) gebruikte die en vond het adres niet. De opdracht zet het programmapad nu voorop.

## 0.25.0 — 2026-12-01

- **Verkenner op Linux (Nemo), fase A**: de Office Assistent voor bestanden die niet in een editor open staan. Nieuw in `verkenner-linux/` (versie 0.1.0):
  - **Nemo-uitbreiding** (nemo-python): menu **Office Assistent** bij bestanden en mappen (Assistent openen, Metadateren, Classificeren); de kolommen Objecttype, Status (OA), Classificatie en Bewaren tot; emblemen voor in het platform, vergrendeld, geanonimiseerd en persoonlijk; een tabblad **Office Assistent** in Eigenschappen; en een balk boven de bestandenlijst met hoeveel documenten in de map in het platform staan.
  - **Assistentvenster** `oa-verkenner` (GTK 3 en WebKitGTK 4.1): één venster per gebruiker naast de verkenner, met het webpaneel van de server. Een nieuwe keuze in Nemo gaat naar het venster dat al open is. Het paneel bereikt de bestanden via een brug in het venster (sleutel per start; alleen de gekozen bestanden).
  - **Afdruk** in het bestand zelf als documenteigenschap `oa-afdruk` (docx, xlsx, pptx in `docProps/custom.xml`; odt, ods, odp in `meta.xml`), zoals de editors die schrijven; bij andere bestanden in het uitgebreide attribuut `user.oa.afdruk`. De kenmerken voor Nemo staan in `user.oa.kenmerken`, met een cache als het bestandssysteem geen attributen kent.
  - `installeer.sh` en `verwijder.sh` (per gebruiker, zonder root; ontbrekende pakketten biedt het script aan via `apt-get`), en `oa-verkenner --versie`.
  - Tests: `test/test_bestanden.py` (met LibreOffice: afdruk en eigenschappen worden door de editor herkend) en `test/test_brug.py`.
- **Verkennerpagina** (`/verkenner`): de gekozen bestanden met hun stand, **Toon in de verkenner** en **Openen**, en bij meerdere bestanden **Naar het platform (n)**: één objecttype voor alle nieuwe bestanden, titel uit de documenteigenschappen of de bestandsnaam. Daaronder het paneel met Overzicht, Metadateren, Classificeren en Hulp. De kenmerken in Nemo worden op de achtergrond bijgewerkt.
- `BestandAdapter` (`src/verkenner/`), werkomgeving `verkenner-nemo`: inhoud, bestand en afdruk via de brug; de inhoud vervangen kan niet (dat doet een editor).
- De build maakt `dist/web/verkenner/oa-verkenner-basis.zip`; de integratielaag zet daar het adres van de omgeving in.
- Afhankelijkheid oa-kern ^0.16.0 (registreren vanuit de verkennerpagina); oa-paneel 0.24.2.

## 0.24.1 — 2026-11-25

- **LibreOffice-extensie 0.19.1**: plaatshouders worden ook herkend in een document dat als .docx is opgeslagen. LibreOffice bewaart de bladwijzer `oa-pii p2 [PERSOON 11]` in een .docx als `oa-pii_p2_%5BPERSOON_11%5D`; na heropenen vond de extensie daardoor geen plaatshouders. Een geanonimiseerd .docx werd niet herkend, de lijst bleef (vrijwel) leeg, en originelen tonen, terugzetten en bevestigen werkten er niet.
- Tests: `test_opmerkingen` draaide nooit (een `if __name__ == "__main__"` stond midden in de klasse) en had een verkeerde verwachting over de volgorde; beide hersteld. Nieuwe test voor een .docx die wordt opgeslagen en heropend.

## 0.24.0 — 2026-11-25

- **LibreOffice-extensie 0.19.0**: de originelen tijdelijk in de tekst (Writer). Ontwerp: `oa-uitrol/docs/ontwerp/anonimiseren-in-het-document.md`.
  - Nieuwe routes in de brug: `POST /pii/inzien`, `POST /pii/verbergen`, `GET /pii/inzage`.
  - Alleen voor een opgeslagen, ongewijzigd document. Het document gaat op alleen-lezen (zoals *Document bewerken* uit), wordt niet als gewijzigd gemarkeerd (dus geen herstelkopie en geen vraag om op te slaan) en de opdrachten Opslaan, Opslaan als, Exporteren (ook als PDF), Afdrukken, Mailen, Ondertekenen, Opnieuw laden en *Document bewerken* zijn grijs en doen niets.
  - Vangnet: wordt het document toch opgeslagen of gekopieerd (bijvoorbeeld door een macro), dan gaan eerst de plaatshouders terug en daarna weer de originelen.
  - De wissel staat niet in Ongedaan maken. Opmerkingen in het document houden hun plaatshouders.
  - Zolang de originelen in de tekst staan, weigert de brug het lezen en wijzigen van het document. Bij het sluiten van het paneel gaan de plaatshouders terug.
- `LibreOfficeTekstverwerker` en `StructuurAdapter`: `toonPiiOriginelen`, `verbergPiiOriginelen`, `piiOriginelenZichtbaar`.
- oa-contract 0.16.0, oa-paneel 0.24.0.

## 0.23.0 — 2026-11-24

- **Proef: de assistent als extensie in Collabora Online** (`collabora-extensie/`), naast de bestaande pagina met het paneel ernaast. Ontwerp: `oa-uitrol/docs/ontwerp/collabora-extensie.md`.
  - Het pakket voor Collabora (`collabora-extensie/pakket`): manifest 0.1, `brug.js` (vaste opdrachten via `cool.callRemote`, alleen van het eigen paneel; gebeurtenissen selectie en gewijzigd) en `kit.js` (`oaKit`: de documentlogica van `oa_document.py` en het Writer-deel van `oa_tekst.py`, voor QuickJS met JS-UNO).
  - Nieuwe pagina's `/collabora-proef` (werkbestand openen, zonder paneel ernaast) en `/collabora-extensie/` (het paneel in de extensie, met `CollaboraKitTekstverwerker` onder de gewone `StructuurAdapter`).
  - Writer: lezen, beoordelen, herstellen op een plek, tonen, selectie, tekst vervangen en documenteigenschappen. Nog niet: anonimiseren in het document, rekenbladen en presentaties.
  - Getest: `kit.js` in QuickJS tegen een echte LibreOffice (gelijk aan de Python-extensie), en de keten paneel → brug → kit in een browser met een nagebootste `cool.js`. Collabora zelf nog niet: zie het proefplan.

## 0.22.1 — 2026-11-24

- LibreOffice-extensie 0.18.1: bij een nieuw, leeg document toonde het zijpaneel de uitleg over installeren in plaats van de assistent. Oorzaak: het paneel vroeg sinds 0.18.0 twee keer tegelijk `/status`, en de brug raakte het document ook buiten de hoofdthread aan; PyUNO vond daarbij de eigenschap `Title` van een nog onbekend object niet (`AttributeError: Title`).
  - De brug controleert het bestaan van het document nu op de hoofdthread; `naam_van` valt bij een fout terug op de bestandsnaam of "Naamloos document".
  - Het paneel vraagt `/status` één keer (met één nieuwe poging) en haalt daar ook programma en besturingssysteem uit; `laadOmgeving()` is vervallen.
  - Antwoordt de extensie toch niet, dan een blijvende melding met *Opnieuw proberen*, niet meer de uitleg over installeren (die verdween al na 8 seconden achter een verdwenen foutmelding).
- Nagespeeld en getest met LibreOffice 24.2 (GTK, WebKitGTK 2.52) op een virtueel scherm: leeg document en geopend .docx.

## 0.22.0 — 2026-11-23

- Werkomgeving met versie en platform (Archiefregeling 2026, art. 2.8): Word, Excel en PowerPoint uit `Office.context.diagnostics`; LibreOffice uit de brug (`/status`: productversie en besturingssysteem).
- LibreOffice-extensie 0.18.0: `/status` geeft `office` en `os`; de Python-kern kent de voorwaardelijke velden (openbaarheid) en het eigen paneel toont alleen wat geldt.
- oa-paneel 0.23.0, oa-contract 0.15.0.

## 0.21.1 — 2026-11-23

- oa-paneel 0.22.0, oa-contract 0.14.0. De LibreOffice-extensie blijft 0.17.0.

## 0.21.0 — 2026-11-20

**Documenteigenschappen en het opmaakprofiel Titel.** Ontwerp: `oa-uitrol/docs/ontwerp/documenteigenschappen.md`.
- Word en LibreOffice Writer: een regel met het opmaakprofiel Titel gaat naar `<h1 data-oa-stijl="titel">` en bij herstel terug naar Titel.
- Word, Excel (ExcelApi 1.7), PowerPoint (PowerPointApi 1.7) en LibreOffice: `leesEigenschappen` en `schrijfStandaardeigenschap`. Wat de werkomgeving niet als standaardeigenschap kent, gaat als eigen eigenschap mee: in Office taal en status, in LibreOffice categorie en status.
- LibreOffice-extensie 0.17.0: routes `GET /eigenschappen` en `PUT /standaardeigenschap` in de brug; de Python-kern volgt de rollen uit het basismodel (zoals status bij een ouder schema) en houdt het profiel Titel bij een herstel.
- Demo-tekstverwerker: knop **Titel** in de werkbalk; het voorbeelddocument heeft een titel.
- Collabora krijgt de nieuwe vermogens niet; de assistent valt daar zichtbaar terug.
- oa-contract 0.13.0, oa-paneel 0.21.0.

## 0.20.8 — 2026-11-20

- oa-paneel 0.20.0 (huisstijl van de inrichting).

## 0.20.7 — 2026-11-20

- oa-paneel 0.19.0: het classificatiemodel en de status van het stuk.

## 0.20.6 — 2026-11-19

- oa-paneel 0.18.0: een vastgelegde classificatie met het model van toen.

## 0.20.5 — 2026-11-19

- oa-paneel 0.17.0 (standaardattributen), oa-contract 0.11.0.

## 0.20.4 — 2026-11-19

- oa-paneel 0.16.0 (ondersteunend met toetsvragen en categorieën), oa-contract 0.10.0.

## 0.20.3 — 2026-11-19

- Hangt af van oa-contract 0.9.0.
- Hangt af van oa-paneel 0.15.0 (Classificeren: klasse van de zaak, ondersteunende stukken, zoektermen).

## 0.20.2 — 2026-11-19

- Hangt af van oa-paneel 0.14.0 (Classificeren: kiezen in stappen).

## 0.20.1 — 2026-11-18

- Hangt af van oa-paneel 0.13.0 (Toegankelijkheid: *Alles herstellen*).

## 0.20.0 (LibreOffice-extensie 0.16.0) — 2026-11-18

Anonimiseren in rekenbladen (LibreOffice Calc en Excel), samen met oa-services 0.6.0:

- **Datums en getallen zoals de cel ze toont.** Een cel met een datum ging als dagnummer naar de Assistent (17110 in plaats van 04-11-1946), zodat een geboortedatum niet te herkennen was. Nu gaat de getoonde tekst mee.
- **Plaatshouders ook in cellen met een datum of getal.** Toont zo'n cel precies een gevonden waarde (een geboortedatum), dan wordt de cel tekst met de plaatshouder. Formules blijven staan. Terugzetten zet de waarde als tekst terug.

## 0.19.0 — 2026-11-10

- Een laadscherm in de pagina zelf (demo-werkomgeving, Word, LibreOffice): zichtbaar zodra de pagina er is, ook als de Assistent over een trage (mobiele) verbinding nog binnenkomt. Daarna neemt het paneel het over met een voortgangsbalk.
- Hangt af van oa-paneel 0.12.0 (Classificeren, vergrendelen, wijzigingsvoorstellen).

## 0.18.0 (LibreOffice-extensie 0.15.0) — 2026-11-10

Hangt af van oa-paneel 0.11.0. Het eigen paneel van de LibreOffice-extensie schrijft ook de versie en de naam van het metadatamodel in de afdruk, net als oa-kern.

## 0.17.0 — 2026-11-09

Hangt af van oa-paneel 0.10.0 en oa-contract 0.6.0 (*Laat staan* met reden, meting bij bevestigen). De LibreOffice-extensie blijft 0.14.1.

## 0.16.1 — 2026-11-09 (LibreOffice-extensie 0.14.1)

Het eigen paneel van LibreOffice toont de velden van het metadatamodel in de volgorde die de gemeente koos (zoals oa-kern 0.5.1).

## 0.16.0 — 2026-11-09 (LibreOffice-extensie 0.14.0)

Het eigen paneel van LibreOffice volgt het metadatamodel van de gemeente, net als het webpaneel: velden via de rol, datum (met een hint) en getal, en het model waarmee een stuk is vastgelegd. `test/kruis.json` vergelijkt Python en TypeScript nu ook op een RGBZ-model met een eigen veld.

## 0.15.3 — 2026-11-09 (LibreOffice-extensie 0.13.3)

LibreOffice: het webpaneel in de zijbalk was niet helemaal naar beneden te scrollen als er onderin een werkbalk bijkwam (bijvoorbeeld de zoekbalk, Ctrl+F) nadat het paneel er stond. De zijbalk gaf het paneel dan geen nieuwe maat; de webweergave hield haar oude hoogte en de onderkant (zoals de knop *Metadata vastleggen*) viel weg achter de werkbalk. Nu volgt het paneel de maat van het documentvenster en tekent het opnieuw. Nagebootst en getest in Writer (GTK).

## 0.15.2 — 2026-11-09 (LibreOffice-extensie 0.13.2)

**Grondslag aanpassen.** Het paneel (0.8.4) laat de grondslag in gewone taal zien, met uitleg, en je kunt hem wijzigen zolang het een voorvertoning is. De plaatshouder krijgt dan de kleur van het nieuwe niveau (`herkleurPii`):

- Word: de kleur van het inhoudsbesturingselement.
- LibreOffice Writer en Calc/Impress: de kleur van de bladwijzer of de tekst (route `/pii/herkleur`, extensie 0.13.2). Met een oudere extensie zet de assistent de plekken terug en markeert ze opnieuw.
- De werkomgeving in de browser: de kleur van de plaatshouder.
- Excel en PowerPoint: geen kleur, er verandert niets in het document.

## 0.15.1 — 2026-11-09

**Anonimiseren in opmerkingen** (LibreOffice Writer, extensie 0.13.1). Een opmerking gaat mee met het bestand, maar viel tot nu toe buiten het anonimiseren.

- *Anonimiseer selectie* werkt nu ook met tekst die je in een opmerking selecteert. LibreOffice geeft die selectie niet door; de extensie kopieert haar even via het klembord en zet daarna terug wat er op het klembord stond.
- Plaatshouders komen ook in opmerkingen: elke waarde die de assistent vervangt, wordt ook in de opmerkingen vervangen. Daar kunnen geen bladwijzers; de plekken staan in de documenteigenschap `oa-pii-opmerkingen` (plek, plaatshouder, welke opmerking; nooit de originele waarde). Laat staan, bevestigen en tonen werken ook daar; klikken in een plaatshouder in een opmerking opent de kaart (nog) niet, en de plaatshouder heeft daar geen kleur.
- Ook het vervangen bij de bron (de oudere weg) neemt opmerkingen mee.

## 0.15.0 — 2026-11-09

**Toegankelijkheid van het bestand zelf** (met oa-services 0.5.0 en oa-wcag):

- LibreOffice-extensie 0.13.0: de brug levert het document ook als docx, xlsx of pptx (`/bestand-ooxml`, een kopie; het document blijft waar het was). Zowel het webpaneel als het eigen paneel sturen dat mee bij Beoordelen. Met een oudere extensie gaat het odt-bestand mee en meldt de assistent dat de uitgebreide controle daarvoor nog niet kan.
- `leverBestand("ooxml")` in de LibreOffice-adapters. Word, Excel en PowerPoint leveren al docx, xlsx en pptx; Collabora levert docx bij tekst (rekenbladen en presentaties zijn daar ods en odp: nog alleen de html).
- Het eigen paneel van LibreOffice toont bevindingen uit het bestand met "uit het bestand", zonder Toon of Herstellen.

## 0.14.1 — 2026-11-09

- Bij het openen van het paneel (LibreOffice, Collabora, aanmeldvenster van Office): is de server niet bereikbaar of geeft hij een fout, dan een melding met *Opnieuw proberen* in plaats van een leeg paneel.
- Geen eindeloze inloglus meer als de omgeving het inlogcookie niet bewaart: na één poging een melding met uitleg.
- Word, Excel en PowerPoint: sessie verlopen → *Opnieuw inloggen* in het paneel opent het aanmeldvenster; daarna komt het paneel terug.

## 0.14.0 — 2026-11-09

**Het webpaneel in de zijbalk van LibreOffice op Windows en macOS** (extensie 0.12.0, proef).

- Windows: WebView2 (de motor van Edge, standaard in Windows 10 en 11), via `WebView2Loader.dll` (Microsoft, BSD-licentie, in de extensie voor x64, arm64 en x86) en COM met ctypes: geen extra pakketten nodig (`oa_webview_win.py`).
- macOS: WKWebView (de motor van Safari), via de runtime van Objective-C met ctypes (`oa_webview_mac.py`).
- Beide in een systeemvenster ("systemchildwindow") dat LibreOffice met het paneel meeschuift (`oa_webview_eigen.py`), met hetzelfde berichtkanaal als op Linux: aan de kant van het paneel verandert niets.
- Lukt het niet, dan valt het paneel terug op het eigen paneel, met de reden en de verwijzing naar het paneel in de browser.
- Logboek voor testers: Office Assistent → Logboek openen (`oa_logboek.py`; hoogstens 512 kB, zonder documentinhoud of sleutels).
- Geen GLib meer nodig buiten de Linux-webweergave zelf.

Niet getest op een echte Windows of Mac (dat kan hier niet): de COM-tabellen en het berichtkanaal zijn hier getoetst, de webweergaven zelf nog niet. Zie TESTEN.md in oa-uitrol.

## 0.13.0 — 2026-11-09

**Anonimiseren in het document in alle werkomgevingen.**

| Werkomgeving | Plaatshouder | Klik naar de kaart | Selectie |
|---|---|---|---|
| Word | inhoudsbesturingselement (vergrendeld, kleur per niveau, labels) | ja (selectie-gebeurtenis) | lint en rechtermuismenu |
| Excel | tekst in de cel | ja (geselecteerde cel) | lint en rechtermuismenu (ook op een cel) |
| PowerPoint | tekst in het tekstvak, kleur per niveau, gestreepte onderstreping bij voorvertoning (PowerPointApi 1.4) | ja (geselecteerde vorm, 1.5) | lint en rechtermuismenu |
| LibreOffice Calc | tekst in de cel, kleur per niveau, gestreepte onderstreping bij voorvertoning | ja | werkbalk en rechtermuismenu |
| LibreOffice Impress | tekst in het tekstvak, idem | ja | werkbalk en rechtermuismenu |
| Collabora | zoeken en vervangen van Collabora; plekken uit het opgeslagen bestand | nee | tekst invoeren in het paneel |

In rekenbladen en presentaties is de plaatshouder de tekst `[SOORT n]` zelf; de plek is het vak plus het hoeveelste voorkomen. Collabora zet een plaatshouder altijd op alle plekken tegelijk terug.

LibreOffice-extensie 0.11.0 (Calc en Impress). Getest tegen een echte LibreOffice (zonder scherm) met het paneel in de browser, voor Writer en Calc. Word, Excel en PowerPoint: alleen tegen een nagebootst Office.js; Collabora tegen een nagebootst Collabora.

## 0.12.0 — 2026-11-09

**LibreOffice Writer: anonimiseren in het document** (extensie 0.10.0).

- Plaatshouders staan in de tekst met een bladwijzer eromheen (`oa-pii p12 [PERSOON 1] v`), gekleurd per niveau en met een gestippelde rand zolang het een voorvertoning is (`oa_pii.py`).
- Klik je in een plaatshouder, dan opent het paneel de kaart (selectieluisteraar; het paneel vraagt het elke 0,7 seconde op, via het kanaal van de zijbalk of via http). Een cursor direct naast een plaatshouder telt niet.
- Rechtermuisknop op een selectie: "Anonimiseer selectie (Assistent)"; ook als knop in de werkbalk Assistent.
- Het versienummer als eigen documenteigenschap Versie (Bestand → Eigenschappen).
- Met een oudere extensie werkt anonimiseren zoals in 0.10.0 (voorbeeld in het paneel), met een melding om de nieuwe te installeren.
- De brug noemt de versie uit description.xml.

Getest tegen een echte LibreOffice (zonder scherm) met het paneel in de browser: zoeken, klikken, laat staan, selectie toevoegen, bevestigen. Niet getest: het rechtermuismenu (vraagt een LibreOffice met scherm). Calc en Impress volgen.

## 0.11.0 — 2026-11-09

- Demo-werkomgeving: plaatshouders als gemarkeerde elementen in het document (kleur per niveau, gestippeld bij voorvertoning), klik naar het paneel, per plek terugzetten, eigenschap Versie. Rechtermuisknop op een selectie: "Anonimiseer selectie".
- Werkbalk: knop Anonimiseer selectie (waar de werkomgeving de selectie kan doorgeven).

## 0.10.0 — 2026-11-09

Anonimiseren bij de bron: de vermogens `tekst-vervangen` en `selectie-lezen`, in alle werkomgevingen. Vervangen gaat altijd als heel woord ("Jan" niet in "Janssen"), hoofdlettergevoelig, de langste waarde eerst.

| Werkomgeving | Vervangen | Selectie |
|---|---|---|
| Demo (rijk) | tekstknopen | ja |
| Word | `body.search` (heel woord) + `insertText` | ja |
| Excel | per cel met vaste tekst, niet in formules | geselecteerde cellen |
| PowerPoint | per tekstvak met `getSubstring` (PowerPointApi 1.4); de rest van de opmaak blijft | geselecteerde tekst (1.5) |
| LibreOffice Writer, Calc | zoeken en vervangen van LibreOffice (ICU, woordgrens) | ja |
| LibreOffice Impress | per tekstvak met een tekstcursor | ja |
| Collabora | `.uno:ExecuteSearch` via postMessage; telt voor en na in het opgeslagen bestand | nee |

LibreOffice-extensie 0.9.0: nieuwe vragen `/tekst-vervangen` en `/selectie` (`oa_tekst.py`). Een oudere extensie geeft een duidelijke melding: installeer de nieuwe versie.

## 0.9.1 — 2026-11-09

Paneel 0.6.0 met de module Anonimiseren. De knop Anonimiseren in de werkbalk van LibreOffice heet niet meer "(volgt)"; extensie 0.8.1.

## 0.9.0 — 2026-11-09

**Knoppen van de assistent in de werkbalk**, in elke werkomgeving: Paneel, de modules, Beoordelen (zoals de demo).

- LibreOffice (Writer, Calc, Impress): werkbalk **Assistent** (`Addons.xcu`, `*WindowState.xcu`, pictogrammen in `icons/`). Een knop opent de zijbalk op de module; het webpaneel krijgt de opdracht via WebKit. In de zijbalk staan de knoppen van het paneel bovenaan (rechts staan de tabbladen van LibreOffice zelf). Extensie 0.8.0.
- Collabora: knoppen in de werkbalk van Collabora zelf (postMessage `Insert_Button`, terug `Clicked_Button`); pictogrammen van ons eigen adres (`statisch/iconen/`).
- Demo-werkomgeving: een groep knoppen in de werkbalk.
- Word, Excel en PowerPoint: functies voor de knoppen op het tabblad Assistent (gedeelde runtime; de integratielaag 0.7.0 levert het manifest).
- `src/host/assistentknoppen.ts`, `scripts/maak-iconen.mjs`.
- LibreOffice: een knop werkt in het venster waarin hij werd ingedrukt; het webpaneel tekent na het openklappen opnieuw (in Calc bleef de bovenrand anders leeg).

## 0.8.0 — 2026-11-08

- **Excel en PowerPoint**: de invoegtoepassing werkt ook in Excel en PowerPoint (één manifest, één takenvenster; de integratielaag 0.6.0 levert het manifest). `ExcelAdapter` en `PowerPointAdapter` (`src/office/`) leveren bladen en dia's als secties, zoals LibreOffice en Collabora, en herstellen op een plek: blad hernoemen, titel van een dia (zonder titel: een tekstvak "Titel"), alternatieve tekst. Origineel als xlsx of pptx; de afdruk in de instellingen van de invoegtoepassing.
- Het takenvenster controleert de versie per programma (WordApi 1.3, ExcelApi 1.9, PowerPointApi 1.4).
- Getest tegen een nagebootst Office.js (`test/office.test.ts`), niet in een echte Excel of PowerPoint.

## 0.7.0 — 2026-11-08

- **Collabora**: nieuwe voorbeelden als tekst, rekenblad of presentatie. Voor ods en odp herstelt de adapter op een plek via de integratielaag (`/segment`) en laadt Collabora daarna opnieuw.

- **LibreOffice Calc en Impress**: het zijpaneel staat ook in Calc en Impress. `oa_bladen.py` levert een rekenblad als bladen en een presentatie als dia's (secties met de naam of titel als kop) en herstelt op een plek: blad hernoemen, titel van een dia (ook als de dia geen titelvak heeft), alternatieve tekst. Het origineel is .ods of .odp.
- `LibreOfficeBladenAdapter` voor het webpaneel; de brug kent `/html`, `/segment` en `/plek`.
- Het eigen paneel (optie 2) werkt nog alleen in Writer en zegt dat in Calc en Impress.
- Getest in LibreOffice 24.2 met de regels van oa-services 0.3.0 (`test/test_bladen.py`) en met het webpaneel in de zijbalk.

## 0.6.0 — 2026-11-08

- **Het webpaneel van de server in de zijbalk van Writer** (optie 1, zoals MIRA): een WebKitGTK-webweergave in het vlak van het zijpaneel, met hetzelfde React-paneel als in de browser en Word. Linux met de GTK-weergave van LibreOffice; vereist `python3-gi` en `gir1.2-webkit2-4.1`.
- Berichtkanaal van WebKit naar de brug (`window.webkit.messageHandlers.oaBrug`), omdat een https-pagina geen http naar 127.0.0.1 mag; de pagina kiest het vanzelf.
- Het eigen paneel blijft als alternatief (optie 2) en als terugval op Windows, macOS of zonder WebKitGTK; kiezen via het menu Office Assistent.
- `/libreoffice` met `#…&ingebed=1`: zonder kopbalk, over de volle breedte.
- De brug staat in `pythonpath/oa_brug.py`; extensie 0.6.0.

## 0.5.0 — 2026-11-08

- **Zijpaneel in LibreOffice Writer**: een eigen tabblad *Assistent* in de zijbalk, met de eigen schermelementen van LibreOffice. Metadata met voorstellen, registreren, versies, toegankelijkheid (beoordelen, tonen, herstellen), geschiedenis. Metadata klapt in na het registreren; aanvullende velden achter *Meer velden*.
- `oa_kern.py`: de regels van `oa-kern` en `semantisch.ts` in Python, met een kruistest tegen TypeScript.
- Aanmelden voor het zijpaneel via de browser (`/libreoffice#aanmelden=…`), met de sessiesleutel van `/api/auth/koppel` naar `127.0.0.1`.
- Menu: *Assistent tonen*; het paneel in de browser blijft als *Assistent in de browser openen*. Extensie 0.5.0, vanaf LibreOffice 7.2.

## 0.4.0 — 2026-11-08

Het origineel: Word levert het .docx (getFileAsync), LibreOffice het .odt (via de brug, `GET /bestand`), Collabora het werkbestand. Allemaal met vermogen `bestand-opleveren`.

## 0.3.0 — 2026-11-08

- Drie echte werkomgevingen: Microsoft Word (invoegtoepassing, ook Word voor het web), Collabora Online (WOPI, postMessage) en LibreOffice Writer op de eigen computer (extensie met lokale brug).
- `semantisch.ts` en `StructuurAdapter`: Word en LibreOffice leveren hun structuur als blokken; herstellingen gaan terug als opdracht (kopniveau, kopregel, alternatieve tekst, linktekst), zodat de opmaak blijft staan.
- Pagina's voor alle werkomgevingen worden samen gebouwd naar `dist/web`.

## 0.1.0 — 2026-11-07

Fase 1 van het werkende prototype: contract, minimaal platform, integratielaag met twee ingangen, assistentkern, paneel en een demo-werkomgeving met de modules metadateren en toegankelijkheid.
