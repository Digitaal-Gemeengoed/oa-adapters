# -*- coding: utf-8 -*-
"""Het hulpproces voor het paneel in Nemo: de brug naar de bestanden.

Nemo draait Python-uitbreidingen zonder de GIL vrij te geven terwijl het op
gebeurtenissen wacht; threads in Nemo komen daardoor maar af en toe aan de
beurt, en lezen van een netwerkschijf zou Nemo ophouden. Daarom doet een
eigen proces het werk met de bestanden. De uitbreiding praat ermee via
stdin/stdout, één JSON-bericht per regel:

  naar het hulpproces:
    {"id": 1, "soort": "selectie", "paden": [...], "module": "meta"}
    {"id": 2, "soort": "vraag", "methode": "GET", "pad": "/status", "lichaam": null}
  terug:
    {"id": 1, "status": 200, "lichaam": {...}}
    {"gewijzigd": "/pad/naar/bestand"}      (na schrijven: Nemo ververst)
    {"opgeslagen": "/pad", "fout": null}    (werkkopie teruggezet op de netwerkschijf, of de reden waarom niet)

Een selectie wordt meteen verwerkt, in volgorde; vragen lopen parallel.
"""

import json
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

from oa_verkenner import bestanden
from oa_verkenner.brug import Brug


def main():
    uit = sys.stdout
    slot = threading.Lock()

    def schrijf(bericht):
        regel = json.dumps(bericht, ensure_ascii=False, separators=(",", ":"))
        with slot:
            uit.write(regel + "\n")
            uit.flush()

    brug = Brug(bij_wijziging=lambda p: schrijf({"gewijzigd": p}), ingebed=True)
    # Na terugzetten van een werkkopie (of als dat mislukt): Nemo en het paneel bijwerken.
    bestanden.bij_opslaan = lambda p, fout: schrijf({"opgeslagen": p, "fout": fout})
    werkers = ThreadPoolExecutor(max_workers=4, thread_name_prefix="oa-hulp")
    # Werkkopieën die bij een vorige keer niet op de netwerkschijf kwamen: nu opnieuw proberen.
    werkers.submit(lambda: (bestanden._spoel_stil(None), bestanden.ruim_kopieen_op(0)))

    def vraag(b):
        status, lichaam = brug.antwoord(str(b.get("methode", "GET")), str(b.get("pad", "/")), b.get("lichaam"))
        schrijf({"id": b.get("id"), "status": status, "lichaam": lichaam})

    for regel in sys.stdin:
        regel = regel.strip()
        if not regel:
            continue
        try:
            b = json.loads(regel)
        except ValueError:
            continue
        if b.get("soort") == "selectie":
            brug.zet_selectie([str(p) for p in b.get("paden") or []], b.get("module"))
            schrijf({"id": b.get("id"), "status": 200, "lichaam": {}})
        elif b.get("soort") == "vraag":
            werkers.submit(vraag, b)
    werkers.shutdown(wait=True, cancel_futures=True)
    try:
        bestanden.spoel()  # Nemo sluit: wat nog in een werkkopie staat terugzetten
    except bestanden.Fout:
        pass
    bestanden.ruim_kopieen_op(0)  # en kopieën zonder wachtende wijzigingen weg
    return 0


if __name__ == "__main__":
    sys.exit(main())
