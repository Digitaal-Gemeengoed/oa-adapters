# -*- coding: utf-8 -*-
"""Het naastvenster: de Office Assistent naast de Windows Verkenner.

Gebruik: oa-verkenner [--module ovz|meta|clas] [PAD …]

- Zonder paden: het venster opent en volgt de Verkenner op de voorgrond.
- Met paden (het rechtermuismenu): het venster toont die bestanden of die
  map; draait het al, dan krijgt het die paden (zie enkel.py).

Het paneel komt van de integratielaag (instellingen.json, het adres zit in de
download) en draait in WebView2. Inloggen blijft bewaard in
%LOCALAPPDATA%\\OfficeAssistent\\web. Vragen over bestanden gaan via
window.pywebview.api.vraag naar dezelfde Brug als op Linux, alleen van
pagina's van dat adres en met de sleutel van deze start.
"""

import json
import os
import secrets
import sys

from oa_verkenner import VERSIE, instellingen
from oa_verkenner import bestanden as b
from oa_verkenner.brug import Brug

from oa_windows import enkel
from oa_windows.verkenner import Volger, werkgebied_naast

MODULES = {"ovz", "meta", "clas", "help"}
BREEDTE = 460


class Api:
    """Wat de pagina mag aanroepen (window.pywebview.api). Alleen openbare methoden zijn zichtbaar."""

    def __init__(self, brug, basis):
        self._brug = brug
        self._basis = basis
        self._venster = None

    def vraag(self, sleutel, methode, pad, lichaam=None):
        adres = ""
        try:
            adres = self._venster.get_current_url() or "" if self._venster else ""
        except Exception:  # noqa: BLE001
            adres = ""
        if not adres.startswith(self._basis + "/") or not secrets.compare_digest(str(sleutel or ""), self._brug.sleutel):
            return {"status": 403, "lichaam": {"fout": "geweigerd", "melding": "Deze pagina mag niet bij de bestanden."}}
        status, uit = self._brug.antwoord(str(methode or "GET"), str(pad or "/"), lichaam if isinstance(lichaam, dict) else {})
        return {"status": status, "lichaam": uit}


def _lees_argumenten(argv):
    module, paden, i = None, [], 0
    while i < len(argv):
        a = argv[i]
        if a == "--module" and i + 1 < len(argv):
            module = argv[i + 1] if argv[i + 1] in MODULES else None
            i += 2
            continue
        if a == "--versie":
            print(VERSIE)
            sys.exit(0)
        paden.append(os.path.abspath(a))
        i += 1
    return module, paden


def main(argv=None):
    module, paden = _lees_argumenten(sys.argv[1:] if argv is None else argv)
    if not enkel.eerste(paden, module):
        return 0  # het venster dat al draait, heeft de paden

    import webview  # pywebview, met WebView2 (Edge) op Windows

    basis = instellingen()["basis"]
    if not basis:
        webview.create_window("Office Assistent", html="<p style='font:14px sans-serif;padding:16px'>Het adres van de Office Assistent ontbreekt (instellingen.json). Download de assistent opnieuw van de Office-pagina.</p>")
        webview.start()
        return 1

    brug = Brug(ingebed=False)
    if paden:
        brug.zet_selectie(paden, module)
    api = Api(brug, basis)
    adres = "%s/verkenner#brug=pywebview&sleutel=%s&module=%s" % (basis, brug.sleutel, module or "ovz")
    plaats = werkgebied_naast(None, BREEDTE) or (None, None, BREEDTE, 900)
    venster = webview.create_window(
        "Office Assistent",
        adres,
        js_api=api,
        x=plaats[0],
        y=plaats[1],
        width=plaats[2],
        height=plaats[3],
        min_size=(340, 400),
        text_select=True,
    )
    api._venster = venster

    def melden(module_=None):
        try:
            venster.evaluate_js("window.dispatchEvent(new CustomEvent('oa-verkenner-selectie', {detail: %s}))" % json.dumps({"module": module_}))
        except Exception:  # noqa: BLE001 — de pagina laadt nog (inloggen): die leest de selectie bij het laden
            pass

    def uit_verkenner(paden_, module_=None):
        brug.zet_selectie(paden_, module_)
        melden(module_)

    def uit_menu(paden_, module_=None):
        brug.zet_selectie(paden_, module_)
        melden(module_)
        try:
            venster.restore()
            venster.show()
            venster.on_top = True
            venster.on_top = False  # naar voren, zonder er altijd bovenop te blijven
        except Exception:  # noqa: BLE001
            pass

    luisteraar = enkel.Luisteraar(uit_menu)
    # De Verkenner volgen kan alleen op Windows; elders (proef op Linux) alleen het menu en de paden.
    volger = Volger(uit_verkenner) if b.WINDOWS else None

    def bij_start():
        if volger:
            volger.start()

    venster.events.closed += lambda: (volger and volger.stop(), luisteraar.stop())
    opslag = os.path.join(os.path.dirname(b._gebruikersmap("cache")), "web")
    os.makedirs(opslag, exist_ok=True)
    # Niet privé: de sessie (inloggen met Keycloak) blijft bewaard, zoals in de browser.
    webview.start(bij_start, private_mode=False, storage_path=opslag, gui="edgechromium" if b.WINDOWS else None, debug=bool(os.environ.get("OA_LOG")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
