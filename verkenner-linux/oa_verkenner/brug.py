# -*- coding: utf-8 -*-
"""De brug tussen het webpaneel en de gekozen bestanden.

Het paneel in het assistentvenster praat via het berichtkanaal van WebKit
(window.webkit.messageHandlers.oaBrug), zoals in de zijbalk van LibreOffice:
een https-pagina mag geen http naar 127.0.0.1. Elk bericht draagt een sleutel
die alleen in het adres van de pagina staat (na het #-teken).

De pagina kan alleen bij de bestanden die de medewerker in de verkenner heeft
gekozen: elk bestand krijgt een willekeurig kenmerk, de pagina ziet geen
paden die ze zelf kan verzinnen.
"""

import os
import platform
import secrets
import subprocess
import threading
from urllib.parse import parse_qs, urlparse

from oa_verkenner import bestanden as b
from oa_verkenner import VERSIE


def _os():
    try:
        with open("/etc/os-release", encoding="utf-8") as f:
            r = dict(l.rstrip("\n").split("=", 1) for l in f if "=" in l)
        naam = r.get("PRETTY_NAME", "").strip('"')
    except OSError:
        naam = ""
    return "%s (%s %s)" % (naam or platform.system(), platform.system(), platform.machine())


def _verkenner():
    """Naam en versie van de verkenner (Archiefregeling 2026, art. 2.8: toepassingsprogrammatuur)."""
    if b.WINDOWS:
        return "Windows Verkenner %s" % platform.version()
    from oa_verkenner import weergave

    return weergave.verkenner_versie()


class Brug:
    def __init__(self, bij_wijziging=None, ingebed=False):
        self.sleutel = secrets.token_urlsafe(32)
        self._bestanden = {}  # kenmerk → absoluut pad
        self._gevonden = {}  # kenmerk → pad, uit de laatste zoekvraag (niet in de selectie)
        self._volgorde = []
        self._slot = threading.Lock()
        self.module = None
        self.bij_wijziging = bij_wijziging
        self._os = _os()
        self._programma = None
        self.ingebed = ingebed  # het paneel staat in de verkenner zelf

    # -- selectie ------------------------------------------------------------

    def zet_selectie(self, paden, module=None):
        """De bestanden uit de verkenner. Een map: de map zelf (map, dossier of zaak), dan de bestanden erin, niet dieper."""
        lijst = []
        for p in paden:
            p = os.path.abspath(p)
            if os.path.isdir(p):
                lijst.append(p)
                try:
                    for naam in sorted(os.listdir(p), key=str.lower):
                        q = os.path.join(p, naam)
                        if not naam.startswith(".") and os.path.isfile(q) and b.soort(q) != "overig":
                            lijst.append(q)
                        elif not naam.startswith(".") and os.path.isdir(q) and b.lees_mapafdruk(q):
                            # Een submap die in het platform een map, dossier of zaak is: ook in de lijst (dan houdt de assistent haar kenmerken en pictogram bij).
                            lijst.append(q)
                except OSError:
                    pass
            elif os.path.isfile(p):
                lijst.append(p)
        with self._slot:
            bekend = {v: k for k, v in self._bestanden.items()}
            self._bestanden = {}
            self._volgorde = []
            for p in lijst[:500]:
                k = bekend.get(p) or secrets.token_hex(8)
                self._bestanden[k] = p
                self._volgorde.append(k)
            self.module = module

    def pad(self, kenmerk):
        with self._slot:
            p = self._bestanden.get(kenmerk) or self._gevonden.get(kenmerk)
        if not p:
            raise b.Fout(404, "Dit bestand hoort niet (meer) bij de selectie. Kies het opnieuw in de verkenner.")
        b.controleer(p)
        return p

    def beschrijving(self, k, p):
        if os.path.isdir(p):
            return {
                "id": k,
                "naam": os.path.basename(p) or p,
                "map": os.path.dirname(p),
                "soort": "map",
                "formaat": None,
                "grootte": 0,
                "gewijzigd": 0,
                "schrijfbaar": os.access(p, os.W_OK),
                "kanAfdruk": b.kan_afdruk(p),
                "kenmerken": b.lees_kenmerken(p, met_afdruk=True),
                "opslaan": None,
            }
        try:
            st = os.stat(p)
            grootte, gewijzigd = st.st_size, int(st.st_mtime)
        except OSError:
            grootte, gewijzigd = 0, 0
        return {
            "id": k,
            "naam": os.path.basename(p),
            "map": os.path.dirname(p),
            "soort": b.soort(p),
            "formaat": b.formaat(p),
            "grootte": grootte,
            "gewijzigd": gewijzigd,
            "schrijfbaar": os.access(p, os.W_OK),
            "kanAfdruk": b.kan_afdruk(p),
            "eigenschappen": b.heeft_eigenschappen(p),
            "ondertekening": True,
            "kenmerken": b.lees_kenmerken(p, met_afdruk=self._met_afdruk(p)),
            # Netwerkschijf: wacht er nog iets op terugzetten, of ging dat mis?
            "opslaan": b.opslaan_stand(p),
        }

    def zoek(self, q):
        """Bestanden op de eigen en gekoppelde schijven waarvan de naam past (woord=… niet=…).
        Wat gevonden is, kan het paneel daarna aanwijzen (tonen, openen, de afdruk lezen)."""
        woorden = [w for w in q.get("woord", []) if w.strip()][:10]
        niet = [w for w in q.get("niet", []) if w.strip()][:10]
        try:
            maximaal = max(1, min(int(q.get("max", ["50"])[0]), 200))
        except ValueError:
            maximaal = 50
        gevonden, compleet = b.zoek_namen(woorden, niet, maximaal=maximaal)
        uit = []
        with self._slot:
            bekend = {v: k for k, v in self._gevonden.items()}
            bekend.update({v: k for k, v in self._bestanden.items()})
            self._gevonden = {}
            for schijf, p in gevonden:
                k = bekend.get(p) or secrets.token_hex(8)
                self._gevonden[k] = p
                uit.append((schijf, k, p))
        lijst = []
        for schijf, k, p in uit:
            # Op een netwerkschijf geen afdruk uit het bestand zelf lezen (dan gaat elk bestand over het netwerk).
            d = self.beschrijving(k, p) if not b.op_afstand(p) else {**self._kort(k, p)}
            d["schijf"] = schijf
            lijst.append(d)
        return {"bestanden": lijst, "compleet": compleet}

    def _kort(self, k, p):
        return {
            "id": k,
            "naam": os.path.basename(p) or p,
            "map": os.path.dirname(p),
            "soort": "map" if os.path.isdir(p) else b.soort(p),
            "formaat": None if os.path.isdir(p) else b.formaat(p),
            "grootte": 0,
            "gewijzigd": 0,
            "schrijfbaar": False,
            "kanAfdruk": False,
            "kenmerken": b.lees_kenmerken(p, met_afdruk=False),
            "opslaan": None,
        }

    def _met_afdruk(self, p):
        """Lokaal altijd; op een netwerkschijf alleen bij een kleine selectie (elk bestand gaat over het netwerk).
        Een placeholder (Nextcloud-client, OneDrive) alleen als het het enige gekozen bestand is: openen haalt het op."""
        if b.niet_lokaal(p):
            return len(self._volgorde) == 1
        return not b.op_afstand(p) or len(self._volgorde) <= 25

    # -- vragen van het paneel ------------------------------------------------

    def antwoord(self, methode, adres, lichaam):
        """(status, lichaam) voor één vraag; nooit een uitzondering naar buiten."""
        try:
            return 200, self._antwoord(methode.upper(), adres, lichaam or {})
        except b.Fout as e:
            return e.status, {"fout": "bestand", "melding": e.melding}
        except PermissionError as e:
            return 403, {"fout": "rechten", "melding": "Je mag dit bestand niet wijzigen: %s" % e.filename}
        except OSError as e:
            return 500, {"fout": "bestand", "melding": "Het bestand kon niet worden gelezen of geschreven: %s" % e.strerror}
        except Exception as e:  # noqa: BLE001
            return 500, {"fout": "intern", "melding": "Er ging iets mis in de assistent op deze computer: %s" % e}

    def _antwoord(self, methode, adres, lichaam):
        u = urlparse(adres)
        delen = [d for d in u.path.split("/") if d]
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if delen == ["status"] and methode == "GET":
            if self._programma is None:
                self._programma = _verkenner()
            with self._slot:
                lijst = [(k, self._bestanden[k]) for k in self._volgorde]
            return {
                "versie": VERSIE,
                "os": self._os,
                "programma": self._programma,
                "module": self.module,
                "ingebed": self.ingebed,
                "bestanden": [self.beschrijving(k, p) for k, p in lijst],
            }
        if delen == ["zoek"] and methode == "GET":
            return self.zoek(parse_qs(u.query))
        if len(delen) >= 2 and delen[0] == "bestand":
            p = self.pad(delen[1])
            actie = delen[2] if len(delen) > 2 else ""
            if actie == "" and methode == "GET":
                return self.beschrijving(delen[1], p)
            if actie == "" and methode == "DELETE" and os.path.isdir(p):
                # Een vernietigde map, dossier of zaak: alleen de markering weg; de map en wat erin staat blijven.
                b.verwijder_mapafdruk(p)
                self._gewijzigd(p)
                return {}
            if actie == "" and methode == "DELETE":
                # Het stuk is in het platform vernietigd of overgebracht: deze kopie echt weg.
                b.verwijder(p)
                with self._slot:
                    self._bestanden.pop(delen[1], None)
                    self._volgorde = [k for k in self._volgorde if k != delen[1]]
                self._gewijzigd(p)
                return {}
            if actie == "inhoud" and methode == "GET":
                return {"html": b.map_html(p) if os.path.isdir(p) else b.inhoud_html(p)}
            if actie == "mapinhoud" and methode == "GET":
                if not os.path.isdir(p):
                    raise b.Fout(400, "Dit is geen map.")
                return {"inhoud": b.map_inhoud(p)}
            if actie == "map" and methode == "GET":
                # De dichtstbijzijnde geregistreerde map boven het bestand (of de map).
                return {"map": b.map_van_bestand(p)}
            if actie == "data" and methode == "GET":
                return {"formaat": b.formaat(p), "mediaType": b.mediatype(p), "data": b.bestand_base64(p), "sha256": b.sha256(p)}
            if actie == "afdruk" and methode == "GET":
                return {"afdruk": b.lees_afdruk(p)}
            if actie == "afdruk" and methode == "PUT":
                a = lichaam.get("afdruk")
                if not isinstance(a, dict) or not a.get("identificatie"):
                    raise b.Fout(400, "Geen geldige afdruk.")
                waar = b.zet_afdruk(p, a, alleen_ernaast=bool(lichaam.get("alleenErnaast")))
                self._gewijzigd(p)
                return {"waar": waar}
            if actie == "ondertekening" and methode == "GET":
                return {"ondertekening": None if os.path.isdir(p) else b.ondertekening(p)}
            if actie == "ondertekening" and methode == "DELETE":
                b.verwijder_ondertekening(p)
                self._gewijzigd(p)
                return {"ondertekening": b.ondertekening(p)}
            if actie == "eigenschappen" and methode == "GET":
                return {"standaard": {}, "eigen": {}} if os.path.isdir(p) else b.eigenschappen(p)
            if actie == "eigenschap" and methode == "PUT":
                naam, waarde = str(lichaam.get("naam", "")), lichaam.get("waarde")
                if not naam:
                    raise b.Fout(400, "Geen naam.")
                if lichaam.get("standaard"):
                    b.zet_standaard(p, naam, "" if waarde is None else str(waarde))
                else:
                    b.zet_eigen(p, naam, None if waarde in (None, "") else str(waarde))
                self._gewijzigd(p)
                return {}
            if actie == "kenmerken" and methode == "PUT":
                b.zet_kenmerken(p, lichaam)
                self._gewijzigd(p)
                return {"kenmerken": b.lees_kenmerken(p)}
            if actie == "tonen" and methode == "POST":
                # De map in de verkenner, met dit bestand geselecteerd.
                if b.WINDOWS:
                    _start(["explorer", "/select," + p])
                else:
                    from oa_verkenner import weergave

                    _start(weergave.toon_opdracht(p))
                return {}
            if actie == "opslaan" and methode == "POST":
                # Netwerkschijf: de werkkopie nu (opnieuw) terugzetten; een fout gaat naar het paneel.
                b.spoel(p)
                self._gewijzigd(p)
                return {"opslaan": b.opslaan_stand(p)}
            if actie == "openen" and methode == "POST":
                if b.WINDOWS:
                    os.startfile(p)  # noqa: S606 — het programma dat Windows bij dit bestandstype kiest
                else:
                    _start(["xdg-open", p])
                return {}
        raise b.Fout(404, "Onbekende vraag: %s %s" % (methode, u.path))

    def _gewijzigd(self, p):
        if self.bij_wijziging:
            try:
                self.bij_wijziging(p)
            except Exception:  # noqa: BLE001
                pass


def _start(opdracht):
    try:
        subprocess.Popen(opdracht, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as e:
        raise b.Fout(500, "%s kon niet worden gestart: %s" % (opdracht[0], e.strerror))
