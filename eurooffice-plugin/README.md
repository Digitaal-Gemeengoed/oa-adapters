# Office Assistent als plugin in Euro-Office (proef)

Euro-Office (de Document Server die Nextcloud Office gebruikt, een afsplitsing
van ONLYOFFICE) met de Office Assistent als paneel *in* de editor:
**Plugins → Office Assistent**. Zelfde opzet als de Collabora-extensie
(`../collabora-extensie`): een kleine plugin met een brug, en het paneel op het
adres van de integratielaag in een iframe. Uitrol en ontwerp:
`oa-uitrol/docs/ontwerp/eurooffice.md`.

| Onderdeel | Waar | Wat |
|---|---|---|
| `pakket/config.json`, `index.html`, `laden.js` | in de Document Server: `sdkjs-plugins/office-assistent/` | de plugin (paneel rechts, alleen tekstdocumenten) |
| `pakket/kit.js` | in de editor (via `executeCommand`) | `oaKit(opdracht, a)`: lezen en beoordelen, herstellen op een plek, tonen, eigenschappen, tekst vervangen, selectie — met de Office JavaScript API (`Api`) |
| `pakket/kit-rtc.js` | in de editor | `oaRtc(opdracht, a)`: samen bewerken (ankers, blokken, grendels, cursor) |
| `pakket/brug.js` | in de plugin (browser) | geeft vaste opdrachten van het paneel door aan de editor; geen vrije code |
| `pakket/vendor/plugins.js` | in de plugin | de plugin-SDK (Apache-2.0, Ascensio System SIA); meegeleverd omdat de Document Server `sdkjs-plugins/v1` (nog) niet altijd heeft |
| `../eurooffice-extensie/` | `oa.<domein>/eurooffice-extensie/` | het paneel (oa-paneel) met `EuroOfficeKitTekstverwerker` en `EuroOfficeSamenwerk` |

## Hoe de kit werkt

- **Ankers**: verborgen bladwijzers `_oa_<id>` om één alinea, net als in
  LibreOffice en Word; ze gaan dus mee in het .docx en de andere editors
  herkennen ze. De openbare API slaat bladwijzers met `_` over; de kit leest
  ze via de bladwijzerbeheerder van de editor (intern) en legt ze via
  `ApiRange.AddBookmark`.
- **Schrijven** bouwt de alinea opnieuw op uit tekens, elk met de opmaak van de
  run waar het vandaan kwam: lettertype, kleur en markering blijven staan;
  runs zonder tekst (afbeeldingen, velden) gaan als kopie mee. Alleen de
  kenmerken van het model (vet, cursief, onderstreept, doorgehaald, super- en
  subscript, link) worden gezet.
- **Grendel**: een inhoudsbesturingselement met tag `oa-grendel:<id>`, slot
  *sdtContentLocked* en de naam als label (*Anna typt hier*). De selectie van
  de gebruiker wordt eromheen bewaard.
- **Teller**: de stand van de geschiedenis van de editor (ongedaan maken):
  goedkoop, en alleen eigen wijzigingen.
- Waar de openbare API niets biedt, gebruikt de kit interne objecten van de
  editor (alternatieve tekst, kopregel van een tabel, heel-woord zoeken), met
  een nette melding als dat niet lukt.

## Testen

    node --import tsx --test test/eurooffice-kit.test.ts

Dat draait `kit.js` en `kit-rtc.js` tegen een nagebootste editor
(`test/eurooffice-nep.ts`, gedrag zoals in `sdkjs/word/apiBuilder.js`),
inclusief willekeurige bewerkingen uit `opmaak.ts`. **In een echte
Euro-Office is de plugin nog niet geprobeerd.** Let bij de eerste proef op:

1. Verschijnt de tab Plugins en de knop? (Bekend probleem in sommige versies:
   Euro-Office/DocumentServer#291; dan via `autostart` in de serverinstellingen.)
2. Laadt het paneel in het iframe (inloggen op `oa.<domein>`, CSP `frame-ancestors`)?
3. Ankers: blijven ze na opslaan in Nextcloud en opnieuw openen staan?
4. Schrijven bij een ander: blijft de opmaak van de rest van de alinea staan?
5. Grendel: ziet de ander het label en kan hij daar niet typen?

## Beperkingen

- Alleen tekstdocumenten; rekenbladen en presentaties nog niet.
- Opmaakprofielen overnemen kan nog niet (alleen de melding; dan opnieuw openen).
- Twee Euro-Office-gebruikers in hetzelfde document: Euro-Office houdt die zelf
  gelijk. Laat dan één van hen meedoen aan samen bewerken, anders komen hun
  wijzigingen dubbel in het model.
