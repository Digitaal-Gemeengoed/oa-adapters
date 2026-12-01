# De Office Assistent in Nextcloud

De app `officeassistent` voor Bestanden (Nextcloud 33 en nieuwer). Ontwerp:
`oa-uitrol/docs/ontwerp/samenwerken.md`.

- `officeassistent/`: de app zoals hij in `apps/` komt (PHP en de gebouwde bundels in `js/`).
- `src/`: de JavaScript van de app (zijbalk, menu, tekentjes, WebDAV). Het werk met de
  bestanden zelf doet de pagina van de assistent (`../src/samenwerk/`).

Bouwen (de bundels gaan mee in git, zoals bij Nextcloud-apps gebruikelijk):

    npm ci && npm run build

`npm run build` in oa-adapters pakt de app daarna in (`scripts/maak-nextcloud.mjs`);
de integratielaag levert haar als `/nextcloud/officeassistent.tar.gz`, met haar eigen
adres in `instellingen.json`.

Lokaal proberen: pak het archief uit in `apps/` van een Nextcloud 33, `occ app:enable
officeassistent`, en zet het adres van die Nextcloud in `OA_SAMENWERK` van de integratielaag.
