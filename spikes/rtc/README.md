# Spike W1 – samen bewerken (RTC 0.1)

Werkpakket W1 uit het ontwerp *Office Assistent — samen bewerken over editors
heen* (RTC 0.1). Vier vragen, in Word en in Collabora (LibreOffice):

| Spike | Vraag |
|---|---|
| S1 | Overleven de ankers (verborgen bladwijzers `_oa_<id>` om elke alinea) opslaan en openen in de andere editor? |
| S2 | Hoe snel en hoe getrouw vervangt de adapter de inhoud binnen een anker? |
| S3 | Blijft de cursor van de gebruiker staan als een ander blok wordt vervangen? |
| S4 | Werkt vergrendelen per alinea, en laat opheffen niets achter? |
| S6 | Heeft deze Word de benodigde API's (WordApi 1.4 en 1.6)? |

Dit is een spike: code om vragen te beantwoorden, niet om te gebruiken. Niets
hiervan zit in de gewone paneelbundel of in de Collabora-extensie.

## Inhoud

| Pad | Wat |
|---|---|
| `collabora/kit-rtc.js` | `oaRtc(opdracht, a)`: ankers, blokken, blok vervangen, grendel, cursor, vingerafdrukken. Draait zoals `kit.js` in het kit-proces van Collabora (QuickJS, JS-UNO). |
| `collabora/test/test_rtc_kit.py` | Draait `kit-rtc.js` in QuickJS tegen een echte LibreOffice (zelfde brug als `collabora-extensie/test`). |
| `word/rtc-word.ts` | Dezelfde opdrachten via Office.js. |
| `word/index.html`, `word/spike.ts` | Spikepagina voor het takenvenster van Word: draait S1–S4 en S6 en toont per stap de uitkomst en de tijd. |

## Draaien: Collabora/LibreOffice

    soffice --headless --accept="socket,host=127.0.0.1,port=2002;urp;" &
    python3 -m pip install --break-system-packages quickjs pytest
    python3 -m pytest -s spikes/rtc/collabora/test

Met `-s` staan de meetwaarden in de uitvoer.

## Draaien: Word

De pagina zit in de build op deze tak (`/spikes/rtc/word/`). Na `bijwerken.sh`
op de testomgeving:

1. Open in Word (desktop of web) een **kopie** van een echt document, met koppen en een paar alinea's.
2. Open het takenvenster van de assistent. Open de ontwikkelhulpmiddelen van het takenvenster (Windows: rechtsklik → Inspecteren; web: F12) en typ in de console:
   `location.href = "/spikes/rtc/word/"`
3. Zet de cursor in een alinea met tekst en klik op **Proef draaien**.
4. Probeer bij de melding van S4 in de omkaderde alinea te typen (hoort niet te lukken) en klik dan op **Ontgrendel**.
5. Klik op **Volg wijzigingen** en typ wat: de log toont de gebeurtenissen per alinea met de bron (Local).
6. Sla het document op als docx, open het in Collabora en terug in Word, en draai de proef opnieuw: de ankers moeten dezelfde zijn (S1). Vergelijk de vingerafdrukken in de log met die uit Collabora.

Graag per Word-variant (Windows, Mac, web) een schermafdruk van de tabel en de log.

## Bevindingen tot nu toe (LibreOffice, 17 december 2026)

Alle 15 tests slagen. Wat ze laten zien:

| Nr. | Bevinding | Gevolg voor het ontwerp |
|---|---|---|
| B1 | De ankers overleven odt, docx, docx → odt → docx, en een docx met bladwijzers zoals Word die schrijft. Elke bladwijzer met tekst begint en eindigt in dezelfde alinea. | S1 aan de kant van LibreOffice: houdt. Word nog toetsen. |
| B2 | Bij een **lege** alinea schrijft LibreOffice in docx een extra `w:bookmarkStart` zonder `w:bookmarkEnd`. Opnieuw openen in LibreOffice gaat goed. | In Word toetsen of die het accepteert. Zo niet: lege alinea's pas een anker geven als ze tekst krijgen. |
| B3 | Een blok vervangen door lege tekst verwijdert de bladwijzer. | De adapter legt het anker dan opnieuw; getest. |
| B4 | Blok vervangen: ±20 ms; de andere blokken, hun ankers en stijlen blijven gelijk. Een blok kan ook van stijl wisselen (alinea → kop 2). | S2 aan de kant van LibreOffice: houdt. |
| B5 | De cursor van de gebruiker blijft op dezelfde plek als een ander blok wordt vervangen. | S3 aan de kant van LibreOffice: houdt. |
| B6 | Een beveiligde sectie om de alinea weigert typen via de gebruikersinterface (dispatcher); na opheffen kan het weer, en blijven tekst en anker gelijk. Na opheffen staat er niets meer in het bestand. | S4 aan de kant van LibreOffice: houdt. |
| B7 | **Opslaan terwijl een grendel staat**, slaat de sectie mee op: in odt als sectie, in docx als sectie-einden. | Ontwerp aanpassen: de vastlegger heft vlak voor opslaan de grendels in zijn eigen document op en zet ze daarna terug. Geldt ook voor Word (inhoudsbesturingselementen). |
| B8 | Stijlnamen verschillen per editor en per taal (`Heading 2`, `Kop 2`). | De vingerafdruk rekent met soort en niveau, niet met de stijlnaam. |
| B9 | Document van 308 alinea's: ankers leggen 3,1 s, alles lezen 1,7 s, één blok vervangen 23 ms. De test gaat per UNO-aanroep via JSON en een socket; in Collabora is dat binnen het proces en sneller, maar het patroon blijft. | Na het eerste leggen nooit meer het hele document lezen: alleen het blok onder de cursor (bij `onModified`) en de blokken die van anderen komen. |

Nog niet getoetst: alles in Word (S1–S4, S6), en `kit-rtc.js` in de echte
JS-UNO van Collabora (zoals bij de Collabora-extensie: hoe JS-UNO waarden en
eigenschappen aanbiedt).
