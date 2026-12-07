# -*- coding: utf-8 -*-
"""Wat de verkennerplugins (Nemo, Nautilus) over een bestand tonen.

Gedeeld door de uitbreidingen voor Nemo en Nautilus: de teksten in de
kolommen, de emblemen, en het starten van het assistentvenster. Zonder GTK,
zodat het ook in Nautilus (GTK 4) en in tests werkt.
"""

import os
import shutil
import subprocess

EMBLEEM = {
    "platform": "emblem-oa-platform", "vergrendeld": "emblem-oa-vergrendeld", "geanonimiseerd": "emblem-oa-geanonimiseerd", "persoonlijk": "emblem-oa-persoonlijk",
    "vernietigd": "emblem-oa-vernietigd",
    # Zoals in de demo.
    "legalHold": "emblem-oa-legalhold", "bewaartermijn": "emblem-oa-bewaartermijn", "onvolledig": "emblem-oa-metadateren", "vertrouwelijk": "emblem-oa-vertrouwelijk",
    "voorstellen": "emblem-oa-actie", "ingebruik": "emblem-oa-ingebruik",
}

# De onderdelen van het menu Office Assistent: (naam, label, module, uitleg).
MENU = (
    ("Openen", "Assistent openen", None, "Overzicht: in het platform, versie, status"),
    ("Metadateren", "Metadateren", "meta", "Kenmerken van het stuk invullen"),
    ("Classificeren", "Classificeren", "clas", "Selectielijst en bewaartermijn"),
    ("Workflow", "Workflow", "flow", "Taken, termijnen en Woo-verzoeken"),
)

# De kolommen: (naam, attribuut, label, uitleg).
KOLOMMEN = (
    ("objecttype", "oa_objecttype", "Objecttype", "Het objecttype in het platform van de Office Assistent"),
    ("status", "oa_status", "Status (OA)", "De status van het object in het platform: in bewerking, definitief, lopend, afgesloten … (of zakelijk, persoonlijk, nog metadateren)"),
    ("lock", "oa_lock", "Lock", "Wat het object vastzet: in gebruik, vergrendeld, legal hold, bewaartermijn"),
    ("classificatie", "oa_classificatie", "Classificatie", "Resultaat uit de selectielijst"),
    ("bewaren", "oa_bewaren", "Bewaring", "Archiefactiedatum, blijvend bewaren, of de termijn als die nog niet is ingegaan"),
    ("kenmerk", "oa_kenmerk", "Kenmerk", "Zaaknummer of dossierkenmerk"),
    ("door", "oa_door", "Gewijzigd door (OA)", "Wie het laatst iets vastlegde in het platform"),
)


def status(k):
    """De kolom Status: de status van het object als het die heeft (in bewerking, definitief, lopend, afgesloten …), anders wat het is."""
    if k.get("vernietigd"):
        return k["vernietigd"]
    if not k.get("identificatie"):
        return ""
    if k.get("status"):
        return k["status"]
    if k.get("persoonlijk"):
        return "persoonlijk"
    if k.get("onvolledig"):
        return "nog metadateren"
    return "zakelijk"


def lock(k, wie):
    """De kolom Lock: wat het object nu vastzet. In gebruik (een kantoorprogramma heeft het open), vergrendeld (de status), legal hold, en de bewaartermijn (Object Lock)."""
    delen = []
    if wie:
        delen.append("in gebruik door %s" % wie)
    if k.get("vernietigd"):
        return " · ".join(delen)
    if k.get("vergrendeld"):
        delen.append("vergrendeld" + (" (%s)" % k["status"] if k.get("status") else ""))
    if k.get("legalHold"):
        delen.append("legal hold")
    if k.get("bewaartermijn"):
        delen.append("bewaartermijn")
    return " · ".join(delen)


def datum(w):
    if not w:
        return ""
    if w == "blijvend":
        return "blijvend bewaren"
    if len(w) >= 10 and w[4] == "-":
        return "%s-%s-%s" % (w[8:10], w[5:7], w[0:4])
    return w


def attributen(k, wie):
    """De waarden voor de kolommen, per attribuut."""
    return {
        "oa_objecttype": k.get("objecttype") or "",
        "oa_status": status(k),
        "oa_lock": lock(k, wie),
        "oa_classificatie": k.get("classificatie") or "",
        "oa_bewaren": datum(k.get("bewarenTot")),
        "oa_kenmerk": k.get("kenmerk") or "",
        "oa_door": k.get("gewijzigdDoor") or "",
    }


def emblemen(k, wie, alles=True):
    """De emblemen op het pictogram. alles=False: alleen de belangrijkste (de rest staat als tekentjes achter de naam, in Nemo)."""
    uit = []
    if wie:
        uit.append(EMBLEEM["ingebruik"])
    if k.get("vernietigd"):
        # In het platform vernietigd of overgebracht: deze kopie hoort er niet meer.
        uit.append(EMBLEEM["vernietigd"])
    elif k.get("identificatie"):
        for soort in ("legalHold", "vergrendeld", "persoonlijk"):
            if k.get(soort):
                uit.append(EMBLEEM[soort])
        if alles:
            for soort in ("voorstellen", "onvolledig", "vertrouwelijk", "bewaartermijn", "geanonimiseerd"):
                if k.get(soort):
                    uit.append(EMBLEEM[soort])
        uit.append(EMBLEEM["platform"])
    return uit


def eigenschappen(k, st, wie):
    """De regels voor het tabblad in Eigenschappen: (naam, waarde), zonder lege."""
    rijen = [
        ("Titel", st.get("titel")),
        ("Objecttype", k.get("objecttype")),
        ("Versie", str(k["versie"]) if k.get("versie") else None),
        ("Status", status(k) or None),
        ("Lock", lock(k, wie) or None),
        ("Classificatie", k.get("classificatie")),
        ("Bewaring", datum(k.get("bewarenTot"))),
        ("Kenmerk", k.get("kenmerk")),
        ("Gewijzigd door", k.get("gewijzigdDoor")),
        ("Vergrendeld", "ja: wijzigen alleen via een voorstel" if k.get("vergrendeld") else None),
        ("Geanonimiseerd", "ja, de nieuwste versie" if k.get("geanonimiseerd") else None),
        ("Aard", "persoonlijk (buiten het archief)" if k.get("persoonlijk") else None),
        ("Identificatie", k.get("identificatie")),
    ]
    return [(n, w) for n, w in rijen if w]


def start(programma, paden, module=None):
    """Het assistentvenster starten (of de selectie naar het open venster sturen). Geeft een foutmelding terug, of None."""
    opdracht = [programma] + (["--module", module] if module else []) + list(paden)
    try:
        subprocess.Popen(opdracht, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as e:
        return "Het assistentvenster kon niet worden gestart (%s). Installeer de verkenner opnieuw." % e.strerror
    return None


# ---------------------------------------------------------------------------
# Welke verkenner: voor "toon in de verkenner" en de versie in de registratie
# ---------------------------------------------------------------------------


def verkenner():
    """De verkenner van deze werkplek: nemo, nautilus of dolphin (of None).

    OA_VERKENNER gaat voor; anders de desktop (KDE → Dolphin, GNOME → Nautilus,
    Cinnamon → Nemo), en anders de eerste die er is.
    """
    gekozen = os.environ.get("OA_VERKENNER", "").strip().lower()
    if gekozen in ("nemo", "nautilus", "dolphin") and shutil.which(gekozen):
        return gekozen
    desktop = os.environ.get("XDG_CURRENT_DESKTOP", "").lower()
    voorkeur = []
    if "kde" in desktop:
        voorkeur.append("dolphin")
    if "cinnamon" in desktop or "x-cinnamon" in desktop:
        voorkeur.append("nemo")
    if "gnome" in desktop or "ubuntu" in desktop or "unity" in desktop:
        voorkeur.append("nautilus")
    for naam in voorkeur + ["nemo", "nautilus", "dolphin"]:
        if shutil.which(naam):
            return naam
    return None


def toon_opdracht(pad):
    """De opdracht om de map in de verkenner te openen, met dit bestand geselecteerd."""
    v = verkenner()
    if v in ("dolphin", "nautilus"):
        return [v, "--select", pad]
    if v == "nemo":
        return ["nemo", pad]
    return ["xdg-open", os.path.dirname(pad) or pad]


NAMEN = {"nemo": "Nemo", "nautilus": "Nautilus (Bestanden)", "dolphin": "Dolphin"}


def verkenner_versie():
    """Naam en versie van de verkenner (Archiefregeling 2026, art. 2.8: toepassingsprogrammatuur)."""
    v = verkenner()
    if not v:
        return "onbekende verkenner"
    try:
        uit = subprocess.run([v, "--version"], capture_output=True, text=True, timeout=5)
        regel = (uit.stdout or uit.stderr).strip().splitlines()
        tekst = regel[-1].strip() if regel else ""
    except (OSError, subprocess.SubprocessError):
        tekst = ""
    return tekst or NAMEN[v]
