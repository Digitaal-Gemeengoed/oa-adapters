# -*- coding: utf-8 -*-
"""Wat de assistent in de verkenner met een bestand doet, zonder editor.

- **Afdruk** (de identificatie in het platform): in een kantoorbestand de
  eigen documenteigenschap ``oa-afdruk`` (JSON), dezelfde als in Word en
  LibreOffice; in docx, xlsx en pptx in ``docProps/custom.xml``, in odt, ods
  en odp in ``meta.xml``. Andere bestanden: het attribuut ``user.oa.afdruk``
  van het bestandssysteem.
- **Eigenschappen**: de standaardeigenschappen (titel, onderwerp …) en de
  eigen eigenschappen van een kantoorbestand lezen en schrijven.
- **Inhoud**: de tekst als eenvoudige html (koppen en alinea's), voor de
  suggesties bij metadateren en classificeren.
- **Kenmerken** voor Nemo (status, classificatie, bewaren tot): als
  attributen ``user.oa.*``, met een cache in de map van de gebruiker voor
  bestandssystemen zonder attributen.

Een bestand wordt nooit half geschreven: eerst een kopie naast het bestand,
dan hernoemen (zo blijft ook het origineel bij een fout heel).
"""

import atexit
import base64
import errno
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import zipfile

from oa_verkenner import pdf

# Dezelfde code draait onder Linux (Nemo) en Windows (naast de Verkenner).
WINDOWS = os.name == "nt"


def _gebruikersmap(soort):
    """Waar de assistent zijn eigen bestanden bewaart: cache of data, per gebruiker."""
    if WINDOWS:
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "OfficeAssistent", soort)
    if soort == "cache":
        return os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "oa-verkenner")
    return os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"))
from xml.etree import ElementTree as ET

AFDRUK = "oa-afdruk"
XATTR_AFDRUK = "user.oa.afdruk"
XATTR_KENMERKEN = "user.oa.kenmerken"

OOXML = {".docx", ".xlsx", ".pptx", ".docm", ".xlsm", ".pptm"}
ODF = {".odt", ".ods", ".odp"}
TEKST = {".txt", ".md", ".csv"}

MEDIATYPE = {
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".odp": "application/vnd.oasis.opendocument.presentation",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".csv": "text/csv",
    ".html": "text/html",
    ".htm": "text/html",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}

NS = {
    "cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
    "dc": "http://purl.org/dc/elements/1.1/",
    "dcterms": "http://purl.org/dc/terms/",
    "xsi": "http://www.w3.org/2001/XMLSchema-instance",
    "op": "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties",
    "vt": "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes",
    "ct": "http://schemas.openxmlformats.org/package/2006/content-types",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
    "office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
    "meta": "urn:oasis:names:tc:opendocument:xmlns:meta:1.0",
    "text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "manifest": "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0",
}
for _p, _u in NS.items():
    # custom.xml en [Content_Types].xml schrijft Office zonder voorvoegsel; wij ook.
    if _p not in ("op", "ct", "rel"):
        ET.register_namespace(_p, _u)

CUSTOM_FMTID = "{D5CDD505-2E9C-101B-9397-08002B2CF9AE}"
CUSTOM_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties"
CUSTOM_CT = "application/vnd.openxmlformats-officedocument.custom-properties+xml"

# Standaardeigenschap → (OOXML core.xml, ODF meta.xml)
STANDAARD = {
    "titel": ("dc:title", "dc:title"),
    "onderwerp": ("dc:subject", "dc:subject"),
    "trefwoorden": ("cp:keywords", "meta:keyword"),
    "auteur": ("dc:creator", "meta:initial-creator"),
    "omschrijving": ("dc:description", "dc:description"),
    "categorie": ("cp:category", None),
    "status": ("cp:contentStatus", None),
    "taal": ("dc:language", "dc:language"),
}


class Fout(Exception):
    """Een melding voor de medewerker; status zoals HTTP."""

    def __init__(self, status, melding):
        super().__init__(melding)
        self.status = status
        self.melding = melding


def extensie(pad):
    return os.path.splitext(pad)[1].lower()


def soort(pad):
    """ooxml, odf, tekst, pdf, map of overig."""
    if os.path.isdir(pad):
        return "map"
    e = extensie(pad)
    if e in OOXML:
        return "ooxml"
    if e in ODF:
        return "odf"
    if e in TEKST:
        return "tekst"
    if e == ".pdf":
        return "pdf"
    return "overig"


def kantoor(pad):
    return soort(pad) in ("ooxml", "odf")


# Bestandssystemen op afstand: een gekoppelde WebDAV-schijf (gvfs, ook SMB en SFTP via gvfs),
# davfs2, of een andere FUSE-koppeling. Daar leest de verkenner in Nemo geen bestanden
# (dat gaat per bestand over het netwerk) en schrijft ze in één keer, niet in delen.
_OP_AFSTAND = ("fuse.gvfsd-fuse", "fuse.davfs", "davfs", "fuse.rclone", "fuse.sshfs", "cifs", "smb3", "nfs", "nfs4")
_koppelingen = None


def _lees_koppelingen():
    global _koppelingen
    if _koppelingen is None:
        lijst = []
        try:
            with open("/proc/self/mounts", encoding="utf-8") as f:
                for regel in f:
                    delen = regel.split()
                    if len(delen) >= 3:
                        lijst.append((delen[1].replace("\\040", " "), delen[2]))
        except OSError:
            pass
        lijst.sort(key=lambda x: len(x[0]), reverse=True)
        _koppelingen = lijst
    return _koppelingen


def _windows_op_afstand(pad):
    """Windows: een UNC-pad (\\\\server\\share) of een netwerkstation (een letter die naar een share wijst)."""
    if pad.startswith("\\\\") or pad.startswith("//"):
        return True
    try:
        import ctypes

        return ctypes.windll.kernel32.GetDriveTypeW(os.path.splitdrive(pad)[0] + "\\") == 4  # DRIVE_REMOTE
    except (AttributeError, OSError):
        return False


# Windows: een bestand van een synchronisatieprogramma (Nextcloud-client, OneDrive) dat
# alleen als placeholder op de schijf staat. Openen haalt het van de server; dat doen we
# alleen als de medewerker het bestand zelf kiest, niet voor een lijst of een map.
_NIET_LOKAAL = 0x00400000 | 0x00040000 | 0x00001000  # RECALL_ON_DATA_ACCESS, RECALL_ON_OPEN, OFFLINE


def niet_lokaal(pad):
    """Staat alleen de placeholder op de schijf (Windows, bestanden op aanvraag)?"""
    if not WINDOWS:
        return False
    try:
        import ctypes

        a = ctypes.windll.kernel32.GetFileAttributesW(ctypes.c_wchar_p(os.path.abspath(pad)))
    except (AttributeError, OSError):
        return False
    return a != 0xFFFFFFFF and bool(a & _NIET_LOKAAL)


def op_afstand(pad):
    """Staat dit bestand op een netwerkschijf (WebDAV via gvfs, SMB en dergelijke)?"""
    pad = os.path.abspath(pad)
    if WINDOWS:
        return _windows_op_afstand(pad)
    if "/gvfs/" in pad and pad.startswith("/run/user/"):
        return True
    for punt, soort_ in _lees_koppelingen():
        if pad == punt or pad.startswith(punt.rstrip("/") + "/"):
            return soort_ in _OP_AFSTAND
    return False


def vernieuw_koppelingen():
    global _koppelingen
    _koppelingen = None


# ---------------------------------------------------------------------------
# Werkkopie voor een bestand op een netwerkschijf
# ---------------------------------------------------------------------------
# Lezen en schrijven via gvfs gaat per bewerking over het netwerk, en elke keer
# wegschrijven is daar een upload (bij een documentendienst: een versie). Een
# handeling van de assistent (afdruk plus tien documenteigenschappen) zou zo
# tien uploads worden. Daarom: één keer ophalen naar een werkkopie op deze
# computer, alle wijzigingen daarin, en kort na de laatste wijziging in één
# keer terug. Mislukt dat, dan blijft de werkkopie staan en meldt het paneel
# de reden; de volgende poging is bij de volgende wijziging of bij afsluiten.
#
# Een werkkopie is een kopie van een document (mogelijk met persoonsgegevens)
# en blijft niet langer dan nodig: na terugzetten wordt ze verwijderd (echt,
# niet naar de prullenbak); een kopie om alleen te lezen na LEESTIJD, en alle
# kopieën zonder wachtende wijzigingen bij het starten en afsluiten.

WERKKOPIE = os.path.join(_gebruikersmap("cache"), "werkkopie")
WACHT = 1.5  # seconden na de laatste wijziging
LEESTIJD = 600  # een kopie om te lezen: zoveel seconden na het laatste gebruik weg
_schrijfslot = threading.RLock()  # één schrijver tegelijk (ook lokaal: geen twee herschrijvingen door elkaar)
_kopieen = {}  # pad → {"lokaal", "merk", "vuil", "fout"}
_timers = {}
bij_opslaan = None  # functie(pad, fout): na terugzetten (of mislukken), voor het paneel
_index_geladen = False
_conflicten = {}  # pad → melding: de werkkopie is vervallen omdat het bestand elders is gewijzigd


def _index_pad():
    return os.path.join(WERKKOPIE, "index.json")


def _laad_index():
    """Werkkopieën met wijzigingen overleven een herstart van Nemo of de computer."""
    global _index_geladen
    if _index_geladen:
        return
    _index_geladen = True
    try:
        with open(_index_pad(), encoding="utf-8") as f:
            for p, e in json.load(f).items():
                if p not in _kopieen and os.path.exists(e.get("lokaal", "")):
                    _kopieen[p] = e
    except (OSError, ValueError, AttributeError):
        pass


def _bewaar_index():
    try:
        os.makedirs(WERKKOPIE, exist_ok=True)
        tmp = _index_pad() + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({p: e for p, e in _kopieen.items() if e.get("vuil")}, f)
        os.replace(tmp, _index_pad())
    except OSError:
        pass


def wachtend():
    """Bestanden met wijzigingen die nog op de netwerkschijf moeten komen."""
    with _schrijfslot:
        _laad_index()
        return [p for p, e in _kopieen.items() if e.get("vuil")]


def _merk(pad):
    st = os.stat(pad)
    return [st.st_size, int(st.st_mtime)]


def _kopie_naam(pad):
    return os.path.join(WERKKOPIE, hashlib.sha1(os.path.abspath(pad).encode("utf-8")).hexdigest()[:20] + extensie(pad))


def _geldige_kopie(pad):
    """De werkkopie als die er is en nog bij het bestand hoort (of niet-opgeslagen wijzigingen heeft)."""
    _laad_index()
    e = _kopieen.get(pad)
    if not e or not os.path.exists(e["lokaal"]):
        return None
    if e["vuil"]:
        return e["lokaal"]
    try:
        return e["lokaal"] if _merk(pad) == e["merk"] else None
    except OSError:
        return None


def lees_pad(pad):
    """Waar lezen: de werkkopie als die er is, anders het bestand zelf (ook op een netwerkschijf)."""
    if not op_afstand(pad):
        return pad
    with _schrijfslot:
        return _geldige_kopie(pad) or pad


def lokaal(pad):
    """Een pad op deze computer met de inhoud van het bestand (op een netwerkschijf: de werkkopie, zo nodig opgehaald)."""
    if not op_afstand(pad):
        return pad
    with _schrijfslot:
        k = _geldige_kopie(pad)
        if k:
            _kopieen[pad]["gebruikt"] = time.time()
            return k
        ruim_kopieen_op(LEESTIJD)
        os.makedirs(WERKKOPIE, exist_ok=True)
        doel = _kopie_naam(pad)
        merk = _merk(pad)
        fd, tmp = tempfile.mkstemp(prefix=".ophalen-", dir=WERKKOPIE)
        os.close(fd)
        try:
            shutil.copyfile(pad, tmp)
            os.replace(tmp, doel)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        _kopieen[pad] = {"lokaal": doel, "merk": merk, "vuil": False, "fout": None, "gebruikt": time.time()}
        _conflicten.pop(pad, None)
        _ruim_op()
        return doel


def _na_lokaal_schrijven(pad):
    """De werkkopie is gewijzigd: kort na de laatste wijziging terugzetten."""
    e = _kopieen.get(pad)
    if not e:
        return
    e["vuil"] = True
    _bewaar_index()
    t = _timers.pop(pad, None)
    if t:
        t.cancel()
    t = threading.Timer(WACHT, _spoel_stil, args=(pad,))
    t.daemon = True
    _timers[pad] = t
    t.start()


def _spoel_stil(pad):
    try:
        spoel(pad)
    except Fout:
        pass


def spoel(pad=None):
    """Werkkopieën met wijzigingen terugzetten (één, of alle). Fout bij mislukken."""
    with _schrijfslot:
        _laad_index()
        paden = [pad] if pad else [p for p, e in _kopieen.items() if e["vuil"]]
        fouten = []
        for p in paden:
            e = _kopieen.get(p)
            if not e or not e["vuil"]:
                continue
            t = _timers.pop(p, None)
            if t:
                t.cancel()
            try:
                voor = e["merk"]
                # Intussen door iemand anders gewijzigd? Dan niet overschrijven.
                if voor is not None and _merk(p) != voor:
                    e["fout"] = ("Het bestand is op de schijf gewijzigd sinds de assistent het ophaalde (door iemand anders, of in een ander programma). "
                                 "De assistent overschrijft dat niet; haal het opnieuw op door het bestand opnieuw te kiezen, en leg de versie opnieuw vast.")
                    e["vuil"] = False
                    _conflicten[p] = e["fout"]
                    os.unlink(e["lokaal"])
                    del _kopieen[p]
                    fouten.append((p, e["fout"]))
                    if bij_opslaan:
                        bij_opslaan(p, e["fout"])
                    continue
                with open(e["lokaal"], "rb") as van, open(p, "wb") as naar:
                    shutil.copyfileobj(van, naar, 1 << 20)
                # gvfs meldt een geweigerde upload niet (schrijven en sluiten "lukken", de server
                # houdt het oude bestand): nagaan of het bestand er nu echt zo staat.
                na = _merk(p)
                if not _aangekomen(e["lokaal"], p, voor, na):
                    raise OSError(errno.EREMOTEIO, "de server heeft het bestand niet opgeslagen")
                # Teruggezet: de werkkopie is niet meer nodig.
                _weg(e["lokaal"])
                del _kopieen[p]
                e = {"fout": None}
            except OSError as fout:
                e["fout"] = _netwerkfout(fout)
                fouten.append((p, e["fout"]))
            if bij_opslaan:
                try:
                    bij_opslaan(p, e["fout"])
                except Exception:  # noqa: BLE001
                    pass
        _bewaar_index()
        if fouten:
            raise Fout(502, fouten[0][1])


def _weg(pad):
    try:
        os.unlink(pad)
    except OSError:
        pass


def ruim_kopieen_op(ouder_dan=0):
    """Kopieën zonder wachtende wijzigingen verwijderen (ouder_dan: seconden sinds laatste gebruik)."""
    with _schrijfslot:
        _laad_index()
        nu = time.time()
        for p, e in list(_kopieen.items()):
            if not e.get("vuil") and nu - e.get("gebruikt", 0) >= ouder_dan:
                _weg(e["lokaal"])
                del _kopieen[p]
        if ouder_dan == 0:
            # Ook wat een vorige keer achterbleef (geen wijzigingen meer): weg.
            bewaren = {e["lokaal"] for e in _kopieen.values()} | {_index_pad()}
            try:
                for naam in os.listdir(WERKKOPIE):
                    q = os.path.join(WERKKOPIE, naam)
                    if q not in bewaren:
                        _weg(q)
            except OSError:
                pass


def _aangekomen(lokaal_, pad, voor, na):
    """Staat de werkkopie nu op de schijf? Grootte moet kloppen; tijd ongewijzigd en grootte als voorheen: inhoud vergelijken."""
    if na[0] != os.path.getsize(lokaal_):
        return False
    if voor is None or na != voor:
        return True
    # Zelfde grootte én tijd als vóór de upload: alleen dan teruglezen om zeker te zijn.
    h1, h2 = hashlib.sha256(), hashlib.sha256()
    with open(lokaal_, "rb") as f:
        for blok in iter(lambda: f.read(1 << 20), b""):
            h1.update(blok)
    with open(pad, "rb") as f:
        for blok in iter(lambda: f.read(1 << 20), b""):
            h2.update(blok)
    return h1.digest() == h2.digest()


def opslaan_stand(pad):
    """Voor het paneel: wacht er nog iets op terugzetten, en ging het mis?"""
    if pad in _conflicten:
        return {"wacht": False, "fout": _conflicten[pad]}
    e = _kopieen.get(pad)
    if not e:
        return None
    if e["fout"]:
        return {"wacht": e["vuil"], "fout": e["fout"]}
    return {"wacht": True} if e["vuil"] else None


def _netwerkfout(fout):
    if fout.errno in (errno.EPERM, errno.EACCES, errno.EROFS):
        # SMB/CIFS en NFS zeggen het eerlijk: geen schrijfrechten (WebDAV via gvfs niet, zie hieronder).
        return ("De netwerkschijf weigerde het bestand op te slaan: je mag hier niet schrijven (%s). De wijzigingen staan nog in de "
                "werkkopie op deze computer; de assistent probeert het opnieuw bij de volgende wijziging. Vraag zo nodig de beheerder "
                "van de schijf om schrijfrechten.") % (fout.strerror or fout)
    if fout.errno in (errno.EOPNOTSUPP, errno.ENOTSUP, errno.EIO, errno.EREMOTEIO):
        return ("De netwerkschijf weigerde het bestand op te slaan (%s). De wijzigingen staan nog in de werkkopie op deze computer; "
                "de assistent probeert het opnieuw bij de volgende wijziging. Bij de documentendienst staat de reden in het logboek van de dienst.") % (fout.strerror or fout)
    if fout.errno == errno.ENOSPC:
        return "De netwerkschijf is vol; het bestand kon niet worden opgeslagen. De wijzigingen staan nog in de werkkopie op deze computer."
    return "Het bestand kon niet op de netwerkschijf worden opgeslagen: %s" % (fout.strerror or fout)


def _ruim_op(maximaal=500 * 1024 * 1024):
    """Oude werkkopieën weg als ze samen te groot worden (nooit een met wijzigingen)."""
    try:
        bestanden_ = []
        for naam in os.listdir(WERKKOPIE):
            q = os.path.join(WERKKOPIE, naam)
            st = os.stat(q)
            bestanden_.append((st.st_atime, st.st_size, q))
    except OSError:
        return
    totaal = sum(x[1] for x in bestanden_)
    vuil = {e["lokaal"] for e in _kopieen.values() if e["vuil"]}
    for _t, grootte, q in sorted(bestanden_):
        if totaal <= maximaal:
            break
        if q in vuil:
            continue
        try:
            os.unlink(q)
            totaal -= grootte
        except OSError:
            pass
        for p, e in list(_kopieen.items()):
            if e["lokaal"] == q:
                del _kopieen[p]


def _bij_afsluiten():
    _spoel_stil(None)
    ruim_kopieen_op(0)


atexit.register(_bij_afsluiten)


def controleer(pad):
    if not (os.path.isfile(pad) or os.path.isdir(pad)):
        raise Fout(404, "Dit bestand bestaat niet (meer): %s" % pad)
    if not os.access(pad, os.R_OK):
        raise Fout(403, "Je mag dit bestand niet lezen: %s" % pad)


def sha256(pad):
    h = hashlib.sha256()
    with open(lokaal(pad), "rb") as f:
        for blok in iter(lambda: f.read(1 << 20), b""):
            h.update(blok)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Zip-bestanden bijwerken (docx, odt …): kopie, dan hernoemen
# ---------------------------------------------------------------------------


def _lees_zip(pad, naam):
    try:
        with zipfile.ZipFile(lees_pad(pad)) as z:
            try:
                return z.read(naam)
            except KeyError:
                return None
    except zipfile.BadZipFile:
        raise Fout(422, "Dit bestand is beschadigd of geen geldig kantoorbestand: %s" % os.path.basename(pad))


def _schrijf_zip(pad, wijzigingen):
    """Vervangt of voegt onderdelen toe (naam → bytes); de rest blijft byte voor byte gelijk."""
    if not os.access(pad, os.W_OK):
        raise Fout(403, "Je mag dit bestand niet wijzigen: %s" % os.path.basename(pad))
    with _schrijfslot:
        doel = lokaal(pad)  # op een netwerkschijf: de werkkopie
        _schrijf_zip_in(doel, wijzigingen)
        if doel != pad:
            _na_lokaal_schrijven(pad)


def _schrijf_zip_in(pad, wijzigingen):
    fd, tijdelijk = tempfile.mkstemp(prefix=".oa-", suffix=extensie(pad), dir=os.path.dirname(os.path.abspath(pad)))
    os.close(fd)
    try:
        with zipfile.ZipFile(pad) as oud, zipfile.ZipFile(tijdelijk, "w") as nieuw:
            gedaan = set()
            for item in oud.infolist():
                if item.filename in wijzigingen and wijzigingen[item.filename] is None:
                    continue  # weghalen
                if item.filename in wijzigingen:
                    nieuw.writestr(item, wijzigingen[item.filename], compress_type=item.compress_type)
                    gedaan.add(item.filename)
                else:
                    nieuw.writestr(item, oud.read(item.filename), compress_type=item.compress_type)
            for naam, data in wijzigingen.items():
                if naam not in gedaan and data is not None:
                    nieuw.writestr(naam, data, compress_type=zipfile.ZIP_DEFLATED)
        vervang(pad, tijdelijk, False)
    except Exception:
        try:
            os.unlink(tijdelijk)
        except OSError:
            pass
        raise


def vervang(pad, tijdelijk, afstand=None):
    """Het bestand vervangen door de nieuwe inhoud in `tijdelijk` (dat daarna weg is).

    Lokaal: rechten, tijden en attributen overnemen en atomair hernoemen. Op een
    netwerkschijf: de inhoud in één keer schrijven (gvfs stuurt het bij sluiten
    in één PUT); hernoemen over een bestaand bestand kan daar niet altijd.
    """
    if afstand is None:
        afstand = op_afstand(pad)
    if afstand:
        try:
            with open(tijdelijk, "rb") as van, open(pad, "wb") as naar:
                shutil.copyfileobj(van, naar, 1 << 20)
        finally:
            try:
                os.unlink(tijdelijk)
            except OSError:
                pass
        return
    try:
        shutil.copystat(pad, tijdelijk)
    except OSError:
        pass
    _kopieer_xattrs(pad, tijdelijk)
    os.replace(tijdelijk, pad)


def _kopieer_xattrs(van, naar):
    if WINDOWS:
        for naam in (XATTR_AFDRUK, XATTR_KENMERKEN):
            w = _xattr_lees(van, naam)
            if w is not None:
                _xattr_zet(naar, naam, w)
        return
    try:
        for naam in os.listxattr(van):
            if naam.startswith("user."):
                os.setxattr(naar, naam, os.getxattr(van, naam))
    except (OSError, AttributeError):
        pass


def _xml(data):
    return ET.fromstring(data)


def _bytes(el):
    """Serialiseren; custom.xml, [Content_Types].xml en .rels met hun namespace als standaard (zoals Office)."""
    standaard = next((u for p, u in NS.items() if p in ("op", "ct", "rel") and el.tag.startswith("{%s}" % u)), None)
    if standaard:
        # Tijdelijk voorvoegsel, daarna weg: ElementTree kan geen standaardnamespace
        # schrijven naast attributen zonder namespace (Id, Type, PartName).
        ET.register_namespace("oatmp", standaard)
        tekst = ET.tostring(el, encoding="unicode")
        tekst = tekst.replace("<oatmp:", "<").replace("</oatmp:", "</").replace("xmlns:oatmp=", "xmlns=")
    else:
        tekst = ET.tostring(el, encoding="unicode")
    return b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + tekst.encode("utf-8")


def _q(naam):
    p, n = naam.split(":")
    return "{%s}%s" % (NS[p], n)


# ---------------------------------------------------------------------------
# Eigen eigenschappen
# ---------------------------------------------------------------------------


def _ooxml_eigen(pad):
    data = _lees_zip(pad, "docProps/custom.xml")
    if not data:
        return {}
    uit = {}
    for p in _xml(data).findall(_q("op:property")):
        naam = p.get("name")
        waarde = "".join(p.itertext())
        if naam:
            uit[naam] = waarde
    return uit


def _ooxml_zet_eigen(pad, naam, waarde):
    data = _lees_zip(pad, "docProps/custom.xml")
    wortel = _xml(data) if data else ET.Element(_q("op:Properties"))
    props = wortel.findall(_q("op:property"))
    bestaand = next((p for p in props if p.get("name") == naam), None)
    wijzigingen = {}
    if waarde is None:
        if bestaand is None:
            return
        wortel.remove(bestaand)
    else:
        if bestaand is None:
            pid = max([int(p.get("pid", "1")) for p in props] + [1]) + 1
            bestaand = ET.SubElement(wortel, _q("op:property"), {"fmtid": CUSTOM_FMTID, "pid": str(pid), "name": naam})
        for k in list(bestaand):
            bestaand.remove(k)
        ET.SubElement(bestaand, _q("vt:lpwstr")).text = waarde
    wijzigingen["docProps/custom.xml"] = _bytes(wortel)
    if not data:
        # Nieuw onderdeel: ook in [Content_Types].xml en _rels/.rels.
        ct = _xml(_lees_zip(pad, "[Content_Types].xml"))
        if not any(o.get("PartName") == "/docProps/custom.xml" for o in ct.findall(_q("ct:Override"))):
            ET.SubElement(ct, _q("ct:Override"), {"PartName": "/docProps/custom.xml", "ContentType": CUSTOM_CT})
        wijzigingen["[Content_Types].xml"] = _bytes(ct)
        rels = _xml(_lees_zip(pad, "_rels/.rels"))
        if not any(r.get("Type") == CUSTOM_REL for r in rels.findall(_q("rel:Relationship"))):
            ids = {r.get("Id") for r in rels.findall(_q("rel:Relationship"))}
            n = 1
            while "rIdOa%d" % n in ids:
                n += 1
            ET.SubElement(rels, _q("rel:Relationship"), {"Id": "rIdOa%d" % n, "Type": CUSTOM_REL, "Target": "docProps/custom.xml"})
        wijzigingen["_rels/.rels"] = _bytes(rels)
    _schrijf_zip(pad, wijzigingen)


def _odf_meta(pad):
    data = _lees_zip(pad, "meta.xml")
    if not data:
        wortel = ET.Element(_q("office:document-meta"), {_q("office:version"): "1.3"})
        ET.SubElement(wortel, _q("office:meta"))
        return wortel
    return _xml(data)


def _odf_eigen(pad):
    meta = _odf_meta(pad).find(_q("office:meta"))
    if meta is None:
        return {}
    return {u.get(_q("meta:name")): "".join(u.itertext()) for u in meta.findall(_q("meta:user-defined")) if u.get(_q("meta:name"))}


def _odf_zet_eigen(pad, naam, waarde):
    wortel = _odf_meta(pad)
    meta = wortel.find(_q("office:meta"))
    if meta is None:
        meta = ET.SubElement(wortel, _q("office:meta"))
    bestaand = next((u for u in meta.findall(_q("meta:user-defined")) if u.get(_q("meta:name")) == naam), None)
    if waarde is None:
        if bestaand is None:
            return
        meta.remove(bestaand)
    else:
        if bestaand is None:
            bestaand = ET.SubElement(meta, _q("meta:user-defined"), {_q("meta:name"): naam})
        bestaand.text = waarde
    _schrijf_zip(pad, {"meta.xml": _bytes(wortel)})


def lees_eigen(pad):
    s = soort(pad)
    if s == "ooxml":
        return _ooxml_eigen(pad)
    if s == "odf":
        return _odf_eigen(pad)
    if s == "pdf":
        try:
            return pdf.eigenschappen(lees_pad(pad))["eigen"]
        except (pdf.PdfFout, ValueError, OSError):
            return {}
    return {}


def heeft_eigenschappen(pad):
    """Kan de assistent documenteigenschappen in dit bestand lezen en schrijven? (kantoorbestanden en pdf)"""
    return kantoor(pad) or soort(pad) == "pdf"


def _pdf_bij(pad, info, taal=None):
    """Info-velden (en de taal) in de pdf, als incrementele update; op een netwerkschijf in de werkkopie."""
    if not os.access(pad, os.W_OK):
        raise Fout(403, "Je mag dit bestand niet wijzigen: %s" % os.path.basename(pad))
    with _schrijfslot:
        doel = lokaal(pad)
        if taal is not None and pdf.ondertekening(doel)["ondertekend"]:
            # De taal staat in de catalogus: die wijzigen maakt een handtekening ongeldig. Dan niet.
            taal = None
            if not info:
                return
        try:
            pdf.zet_info(doel, info, taal=taal)
        except pdf.PdfFout as e:
            raise Fout(409, "De assistent kan in deze pdf niets schrijven (%s)." % e)
        if doel != pad:
            _na_lokaal_schrijven(pad)


def zet_eigen(pad, naam, waarde):
    """Eén eigen eigenschap; None haalt haar weg."""
    s = soort(pad)
    if s == "ooxml":
        _ooxml_zet_eigen(pad, naam, waarde)
    elif s == "odf":
        _odf_zet_eigen(pad, naam, waarde)
    elif s == "pdf":
        _pdf_bij(pad, {"OaAfdruk" if naam == AFDRUK else naam: waarde})
    else:
        raise Fout(409, "Dit soort bestand heeft geen documenteigenschappen.")


# ---------------------------------------------------------------------------
# Standaardeigenschappen
# ---------------------------------------------------------------------------


def lees_standaard(pad):
    s = soort(pad)
    uit = {}
    if s == "pdf":
        try:
            return pdf.eigenschappen(lees_pad(pad))["standaard"]
        except (pdf.PdfFout, ValueError, OSError):
            return {}
    if s == "ooxml":
        data = _lees_zip(pad, "docProps/core.xml")
        if data:
            w = _xml(data)
            for naam, (ox, _) in STANDAARD.items():
                el = w.find(_q(ox))
                if el is not None and (el.text or "").strip():
                    uit[naam] = el.text.strip()
    elif s == "odf":
        meta = _odf_meta(pad).find(_q("office:meta"))
        if meta is not None:
            for naam, (_, od) in STANDAARD.items():
                if not od:
                    continue
                if naam == "trefwoorden":
                    woorden = [k.text.strip() for k in meta.findall(_q(od)) if (k.text or "").strip()]
                    if woorden:
                        uit[naam] = ", ".join(woorden)
                    continue
                el = meta.find(_q(od))
                if el is None and naam == "auteur":
                    el = meta.find(_q("dc:creator"))
                if el is not None and (el.text or "").strip():
                    uit[naam] = el.text.strip()
    return uit


def zet_standaard(pad, naam, waarde):
    if naam not in STANDAARD:
        raise Fout(400, "Onbekende eigenschap: %s" % naam)
    s = soort(pad)
    waarde = (waarde or "").strip()
    if s == "pdf":
        if naam == "taal":
            _pdf_bij(pad, {}, taal=waarde)
        elif naam in pdf.INFO:
            _pdf_bij(pad, {pdf.INFO[naam]: waarde or None})
        else:
            # Status en categorie kent een pdf niet: als eigen veld, zoals in Eigenschappen > Aangepast.
            _pdf_bij(pad, {{"status": "Status", "categorie": "Categorie"}.get(naam, naam): waarde or None})
        return
    if s == "ooxml":
        data = _lees_zip(pad, "docProps/core.xml")
        wortel = _xml(data) if data else ET.Element(_q("cp:coreProperties"))
        tag = _q(STANDAARD[naam][0])
        el = wortel.find(tag)
        if not waarde:
            if el is not None:
                wortel.remove(el)
        else:
            if el is None:
                el = ET.SubElement(wortel, tag)
            el.text = waarde
        _schrijf_zip(pad, {"docProps/core.xml": _bytes(wortel)})
    elif s == "odf":
        od = STANDAARD[naam][1]
        if not od:
            raise Fout(409, "Een OpenDocument-bestand kent de eigenschap %s niet." % naam)
        wortel = _odf_meta(pad)
        meta = wortel.find(_q("office:meta"))
        if meta is None:
            meta = ET.SubElement(wortel, _q("office:meta"))
        for el in meta.findall(_q(od)):
            meta.remove(el)
        if waarde:
            if naam == "trefwoorden":
                for w in [x.strip() for x in waarde.split(",") if x.strip()]:
                    ET.SubElement(meta, _q(od)).text = w
            else:
                ET.SubElement(meta, _q(od)).text = waarde
        _schrijf_zip(pad, {"meta.xml": _bytes(wortel)})
    else:
        raise Fout(409, "Dit soort bestand heeft geen documenteigenschappen.")


def eigenschappen(pad):
    """Zoals Documenteigenschappen in het contract: {standaard, eigen}."""
    return {"standaard": lees_standaard(pad), "eigen": lees_eigen(pad)}


# ---------------------------------------------------------------------------
# Digitale handtekeningen
# ---------------------------------------------------------------------------
# Een ondertekend bestand wijzigen: bij Word, Excel, PowerPoint en OpenDocument
# is de handtekening daarna ongeldig (ze dekt ook de eigenschappen). Bij een pdf
# zet de assistent alles achter het bestand (incrementeel): de handtekening blijft
# geldig voor de ondertekende versie. Het paneel vraagt de medewerker vooraf wat
# er moet gebeuren; verwijderen haalt de handtekening weg.

_OOXML_ORIGIN = "http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin"
_ODF_HANDTEKENING = "META-INF/documentsignatures.xml"


def _ondertekenaars(xml_bytes):
    """De namen (CN) uit de certificaten in een XML-handtekening."""
    namen = []
    for m in re.finditer(rb"<(?:\w+:)?X509SubjectName>([^<]*)<", xml_bytes):
        cn = re.search(r"CN=([^,]+)", m.group(1).decode("utf-8", "replace"))
        if cn and cn.group(1).strip() not in namen:
            namen.append(cn.group(1).strip())
    return namen


def ondertekening(pad):
    """{formaat, ondertekend, aantal, namen, blijftGeldig, geenWijzigingen, kanVerwijderen}, of None (geen soort met handtekeningen)."""
    s = soort(pad)
    if s == "pdf":
        try:
            return pdf.ondertekening(lees_pad(pad))
        except (pdf.PdfFout, OSError, ValueError):
            return None
    if s not in ("ooxml", "odf"):
        return None
    try:
        with zipfile.ZipFile(lees_pad(pad)) as z:
            namen = z.namelist()
            if s == "ooxml":
                delen = [n for n in namen if n.startswith("_xmlsignatures/") and n.endswith(".xml") and "/_rels/" not in n]
            else:
                delen = [_ODF_HANDTEKENING] if _ODF_HANDTEKENING in namen else []
            wie, aantal = [], 0
            for n in delen:
                data = z.read(n)
                aantal += max(1, len(re.findall(rb"<(?:\w+:)?Signature[\s>]", data)))
                wie += [x for x in _ondertekenaars(data) if x not in wie]
    except (zipfile.BadZipFile, OSError):
        return None
    return {"formaat": s, "ondertekend": aantal > 0, "aantal": aantal, "namen": wie, "geenWijzigingen": False, "blijftGeldig": False, "kanVerwijderen": aantal > 0}


def verwijder_ondertekening(pad):
    """De digitale handtekeningen uit het bestand halen (na bevestiging door de medewerker)."""
    s = soort(pad)
    if not os.access(pad, os.W_OK):
        raise Fout(403, "Je mag dit bestand niet wijzigen: %s" % os.path.basename(pad))
    if s == "pdf":
        with _schrijfslot:
            doel = lokaal(pad)
            try:
                pdf.verwijder_ondertekening(doel)
            except pdf.PdfFout as e:
                raise Fout(409, "De handtekening kon niet uit deze pdf worden gehaald (%s)." % e)
            if doel != pad:
                _na_lokaal_schrijven(pad)
        return
    if s not in ("ooxml", "odf"):
        return
    with zipfile.ZipFile(lees_pad(pad)) as z:
        namen = z.namelist()
        wijzigingen = {}
        if s == "ooxml":
            for n in namen:
                if n.startswith("_xmlsignatures/"):
                    wijzigingen[n] = None
            rels = _xml(z.read("_rels/.rels")) if "_rels/.rels" in namen else None
            if rels is not None:
                for r in list(rels):
                    if r.get("Type") == _OOXML_ORIGIN:
                        rels.remove(r)
                wijzigingen["_rels/.rels"] = _bytes(rels)
            if "[Content_Types].xml" in namen:
                ct = _xml(z.read("[Content_Types].xml"))
                for el in list(ct):
                    if (el.get("PartName") or "").startswith("/_xmlsignatures/") or (el.get("Extension") or "").lower() == "sigs":
                        ct.remove(el)
                wijzigingen["[Content_Types].xml"] = _bytes(ct)
        else:
            wijzigingen[_ODF_HANDTEKENING] = None
            if "META-INF/manifest.xml" in namen:
                m = _xml(z.read("META-INF/manifest.xml"))
                for el in list(m):
                    if any(v.endswith("documentsignatures.xml") for v in el.attrib.values()):
                        m.remove(el)
                wijzigingen["META-INF/manifest.xml"] = _bytes(m)
    _schrijf_zip(pad, wijzigingen)


# ---------------------------------------------------------------------------
# Afdruk: in het bestand, of als attribuut van het bestandssysteem
# ---------------------------------------------------------------------------


def _stroom(pad, naam):
    """Windows: een alternatieve gegevensstroom (NTFS, ook over SMB): de tegenhanger van een uitgebreid attribuut."""
    return "%s:%s" % (pad, naam)


def _xattr_lees(pad, naam):
    if WINDOWS:
        try:
            with open(_stroom(pad, naam), encoding="utf-8") as f:
                return f.read() or None
        except OSError:
            return None
    try:
        return os.getxattr(pad, naam).decode("utf-8")
    except (OSError, AttributeError):
        return None


def _xattr_zet(pad, naam, waarde):
    if WINDOWS:
        try:
            if waarde is None:
                os.remove(_stroom(pad, naam))
            else:
                with open(_stroom(pad, naam), "w", encoding="utf-8") as f:
                    f.write(waarde)
            return True
        except FileNotFoundError:
            return waarde is None
        except OSError:
            return False
    try:
        if waarde is None:
            os.removexattr(pad, naam)
        else:
            os.setxattr(pad, naam, waarde.encode("utf-8"))
        return True
    except (OSError, AttributeError):
        return False


def lees_afdruk(pad):
    if os.path.isdir(pad):
        return lees_mapafdruk(pad)
    w = None
    try:
        if kantoor(pad):
            w = lees_eigen(pad).get(AFDRUK)
        elif soort(pad) == "pdf":
            w = pdf.lees(lees_pad(pad), alleen_staart=op_afstand(lees_pad(pad)))
    except (Fout, OSError):
        w = None
    w = w or _xattr_lees(pad, XATTR_AFDRUK)
    if not w:
        return None
    try:
        a = json.loads(w)
        return a if isinstance(a, dict) and a.get("identificatie") else None
    except ValueError:
        return None


def zet_afdruk(pad, afdruk, alleen_ernaast=False):
    """alleen_ernaast: niet in het bestand (de medewerker wil een ondertekend bestand ongemoeid laten)."""
    if os.path.isdir(pad):
        zet_mapafdruk(pad, afdruk)
        return "map"
    tekst = json.dumps(afdruk, ensure_ascii=False, separators=(",", ":"))
    if alleen_ernaast:
        if _xattr_zet(pad, XATTR_AFDRUK, tekst):
            return "attribuut"
        raise Fout(409, "Dit bestandssysteem bewaart geen kenmerken naast het bestand; laat de assistent de afdruk in het bestand schrijven, of de assistent herkent het niet terug.")
    if kantoor(pad):
        zet_eigen(pad, AFDRUK, tekst)
        _xattr_zet(pad, XATTR_AFDRUK, tekst)
        return "bestand"
    if soort(pad) == "pdf":
        if not os.access(pad, os.W_OK):
            raise Fout(403, "Je mag dit bestand niet wijzigen: %s" % os.path.basename(pad))
        try:
            # In het Info-woordenboek, als incrementele update: een handtekening blijft geldig.
            with _schrijfslot:
                doel = lokaal(pad)
                pdf.schrijf(doel, tekst)
                if doel != pad:
                    _na_lokaal_schrijven(pad)
            _xattr_zet(pad, XATTR_AFDRUK, tekst)
            return "bestand"
        except pdf.PdfFout:
            pass  # bijvoorbeeld versleuteld: dan het attribuut, als dat kan
    if _xattr_zet(pad, XATTR_AFDRUK, tekst):
        return "attribuut"
    raise Fout(409, "Dit bestandssysteem bewaart geen kenmerken bij het bestand; de assistent kan dit bestand na vastleggen niet herkennen.")


def verwijder(pad):
    """Het bestand verwijderen, echt (niet naar de prullenbak), met wat de assistent erover bewaarde."""
    if not os.access(os.path.dirname(os.path.abspath(pad)), os.W_OK):
        raise Fout(403, "Je mag dit bestand niet verwijderen: %s" % os.path.basename(pad))
    with _schrijfslot:
        e = _kopieen.pop(pad, None)
        t = _timers.pop(pad, None)
        if t:
            t.cancel()
        if e:
            _weg(e["lokaal"])
            _bewaar_index()
        _conflicten.pop(pad, None)
        os.unlink(pad)
    c = _cache_lees()
    if c.pop(os.path.abspath(pad), None) is not None:
        _cache_schrijf(c)


def kan_afdruk(pad):
    """Kan de afdruk hier bewaard worden (in het bestand of als attribuut)?"""
    if os.path.isdir(pad):
        return os.access(pad, os.W_OK)
    if kantoor(pad) or soort(pad) == "pdf":
        return os.access(pad, os.W_OK)
    if WINDOWS:
        return os.access(pad, os.W_OK) and _stromen_mogelijk(pad)
    try:
        os.listxattr(pad)
        return os.access(pad, os.W_OK)
    except (OSError, AttributeError):
        return False


# ---------------------------------------------------------------------------
# Kenmerken voor Nemo: wat het paneel van het platform weet
# ---------------------------------------------------------------------------

CACHE = os.path.join(_gebruikersmap("cache"), "kenmerken.json")
VELDEN = (
    "identificatie", "objecttype", "versie", "status", "classificatie", "bewarenTot", "vergrendeld", "geanonimiseerd", "persoonlijk", "vernietigd", "bijgewerkt",
    # Zoals in de demo: legal hold, onder bewaartermijn, nog metadateren, vertrouwelijk, een voorstel dat wacht; kenmerk, wie het laatst iets vastlegde; bij een map de soort.
    "legalHold", "bewaartermijn", "onvolledig", "vertrouwelijk", "voorstellen", "kenmerk", "gewijzigdDoor", "aggregatie", "soort",
)


def _cache_lees():
    try:
        with open(CACHE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _cache_schrijf(c):
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    fd, t = tempfile.mkstemp(dir=os.path.dirname(CACHE))
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(c, f, ensure_ascii=False)
    os.replace(t, CACHE)


def zet_kenmerken(pad, kenmerken):
    k = {n: kenmerken[n] for n in VELDEN if n in kenmerken and kenmerken[n] not in (None, "")}
    if os.path.isdir(pad):
        # Een map: altijd in de cache (de tijd van een map verandert bij elk nieuw bestand erin).
        c = _cache_lees()
        c[os.path.abspath(pad)] = k
        _cache_schrijf(c)
        zet_mappictogram(pad, k)
        return
    tekst = json.dumps(k, ensure_ascii=False, separators=(",", ":"))
    if not _xattr_zet(pad, XATTR_KENMERKEN, tekst):
        # Geen attributen (netwerkschijf): in de cache, met grootte en tijd om te zien of het bestand veranderde.
        c = _cache_lees()
        try:
            st = os.stat(pad)
            k["_bestand"] = [st.st_size, int(st.st_mtime)]
        except OSError:
            pass
        c[os.path.abspath(pad)] = k
        _cache_schrijf(c)


def lees_kenmerken(pad, met_afdruk=True):
    if os.path.isdir(pad):
        return _map_kenmerken(pad, met_afdruk)
    return _bestand_kenmerken(pad, met_afdruk)


def _bestand_kenmerken(pad, met_afdruk=True):
    """Wat de verkenner over het bestand toont; snel, zonder netwerk.

    met_afdruk=False (Nemo op een netwerkschijf): alleen de kenmerken, zonder het
    bestand te openen; een vermelding in de cache geldt zolang grootte en tijd gelijk zijn.
    """
    w = _xattr_lees(pad, XATTR_KENMERKEN)
    k = {}
    if w:
        try:
            k = json.loads(w)
        except ValueError:
            k = {}
    else:
        k = dict(_cache_lees().get(os.path.abspath(pad), {}))
        merk = k.pop("_bestand", None)
        if merk:
            try:
                st = os.stat(pad)
                if [st.st_size, int(st.st_mtime)] != merk:
                    k = {}  # het bestand is veranderd (door iemand anders): eerst opnieuw lezen
            except OSError:
                k = {}
    if met_afdruk:
        a = lees_afdruk(pad)
        if a:
            # De afdruk in het bestand wint: een kopie van een ander stuk heeft een andere.
            if k.get("identificatie") and k["identificatie"] != a["identificatie"]:
                k = {}
            k.setdefault("identificatie", a["identificatie"])
            k.setdefault("objecttype", a.get("objecttype"))
            k.setdefault("versie", a.get("versie"))
        elif k.get("identificatie"):
            # Kenmerken zonder afdruk (bijvoorbeeld na kopiëren naar een schijf zonder attributen): niet vertrouwen.
            k = {}
    return {n: v for n, v in k.items() if v not in (None, "")}


# ---------------------------------------------------------------------------
# Inhoud als html
# ---------------------------------------------------------------------------


def _alinea(tekst, kop=0):
    t = html.escape(tekst.strip())
    if not t:
        return ""
    return "<h%d>%s</h%d>" % (kop, t, kop) if kop else "<p>%s</p>" % t


def _docx_html(pad):
    data = _lees_zip(pad, "word/document.xml")
    if not data:
        return ""
    w = _xml(data)
    delen = []
    for p in w.iter(_q("w:p")):
        stijl = p.find("%s/%s" % (_q("w:pPr"), _q("w:pStyle")))
        naam = (stijl.get(_q("w:val")) if stijl is not None else "") or ""
        m = re.match(r"(?i)(heading|kop)\s*(\d)", naam)
        kop = int(m.group(2)) if m else (1 if naam.lower() == "title" else 0)
        tekst = "".join(t.text or "" for t in p.iter(_q("w:t")))
        delen.append(_alinea(tekst, min(kop, 6)))
    return "".join(delen)


def _odf_html(pad):
    data = _lees_zip(pad, "content.xml")
    if not data:
        return ""
    w = _xml(data)
    delen = []
    for el in w.iter():
        if el.tag == _q("text:h"):
            niveau = int(el.get(_q("text:outline-level"), "1") or 1)
            delen.append(_alinea("".join(el.itertext()), min(max(niveau, 1), 6)))
        elif el.tag == _q("text:p"):
            delen.append(_alinea("".join(el.itertext())))
    return "".join(delen)


def _pdf_html(pad):
    try:
        uit = subprocess.run(["pdftotext", "-layout", "-l", "50", lokaal(pad), "-"], capture_output=True, timeout=30, check=False)
        tekst = uit.stdout.decode("utf-8", "replace")
    except FileNotFoundError:
        # Geen pdftotext (Windows): pypdf, als dat er is.
        tekst = _pypdf_tekst(lokaal(pad))
    except (OSError, subprocess.SubprocessError):
        return ""
    return "".join(_alinea(b) for b in re.split(r"\n\s*\n", tekst))


def _tekst_html(pad):
    with open(lokaal(pad), "rb") as f:
        tekst = f.read(2 << 20).decode("utf-8", "replace")
    return "".join(_alinea(b) for b in re.split(r"\n\s*\n", tekst))


def inhoud_html(pad):
    """De tekst van het bestand als eenvoudige html; leeg als er geen tekst uit te halen is."""
    controleer(pad)
    e = extensie(pad)
    if e in (".docx", ".docm"):
        lijf = _docx_html(pad)
    elif e == ".odt":
        lijf = _odf_html(pad)
    elif e in (".ods", ".odp"):
        lijf = _odf_html(pad)
    elif e == ".pdf":
        lijf = _pdf_html(pad)
    elif e in TEKST:
        lijf = _tekst_html(pad)
    else:
        lijf = ""
    titel = html.escape(lees_standaard(pad).get("titel") or os.path.splitext(os.path.basename(pad))[0]) if kantoor(pad) else html.escape(os.path.splitext(os.path.basename(pad))[0])
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>%s</title></head><body>%s</body></html>' % (titel, lijf)


def bestand_base64(pad):
    controleer(pad)
    if os.path.getsize(pad) > 200 * 1024 * 1024:
        raise Fout(413, "Dit bestand is groter dan 200 MB; dat legt de assistent niet vast.")
    with open(lokaal(pad), "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


# Het formaat zoals het platform het kent (oa-contract: Formaat).
FORMAAT = {".docm": "docx", ".xlsm": "xlsx", ".pptm": "pptx", ".txt": "tekst", ".md": "tekst", ".csv": "tekst", ".htm": "html", ".html": "html"}


def formaat(pad):
    e = extensie(pad)
    return FORMAAT.get(e) or e.lstrip(".") or "bin"


def mediatype(pad):
    return MEDIATYPE.get(extensie(pad), "application/octet-stream")


# ---------------------------------------------------------------------------
# Mappen: map, dossier of zaak (OA-ontwerp aggregaties)
# ---------------------------------------------------------------------------

# De afdruk van een map staat in een verborgen bestand in de map zelf: dat
# werkt op elke schijf (ook SMB en WebDAV, waar geen uitgebreide attributen
# zijn) en gaat mee als iemand de map kopieert. Het platform blijft de bron.
MAPAFDRUK = ".oa-map"
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


def lees_mapafdruk(map_):
    try:
        with open(os.path.join(map_, MAPAFDRUK), encoding="utf-8") as f:
            a = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(a, dict) or not _UUID.match(str(a.get("identificatie", ""))):
        return None
    return a


def zet_mapafdruk(map_, afdruk):
    """De afdruk in de map; daarna teruglezen (een netwerkschijf kan een schrijfactie stil weigeren)."""
    if not os.access(map_, os.W_OK):
        raise Fout(403, "Je mag in deze map niet schrijven: %s" % os.path.basename(map_))
    a = {k: afdruk[k] for k in ("identificatie", "versie", "objecttype", "objecttypeVersie", "model") if afdruk.get(k) not in (None, "")}
    tekst = json.dumps(a, ensure_ascii=False, indent=1) + "\n"
    doel = os.path.join(map_, MAPAFDRUK)
    if WINDOWS and os.path.exists(doel):
        _zichtbaar(doel)  # Windows weigert een verborgen bestand te overschrijven
    try:
        with open(doel, "w", encoding="utf-8") as f:
            f.write(tekst)
            f.flush()
            os.fsync(f.fileno())
    except OSError as e:
        raise Fout(500, "De map kon niet worden gemarkeerd: %s" % (_netwerkfout(e) if op_afstand(map_) else e.strerror))
    _verberg(doel)
    if (lees_mapafdruk(map_) or {}).get("identificatie") != a["identificatie"]:
        raise Fout(502, "De netwerkschijf heeft de markering van de map (%s) niet opgeslagen. Probeer het later opnieuw." % MAPAFDRUK)


def verwijder_mapafdruk(map_):
    """Alleen de markering weg (de map en wat erin staat blijven)."""
    try:
        os.unlink(os.path.join(map_, MAPAFDRUK))
    except FileNotFoundError:
        pass
    zet_mappictogram(map_, {})
    c = _cache_lees()
    if c.pop(os.path.abspath(map_), None) is not None:
        _cache_schrijf(c)


def _map_kenmerken(map_, met_afdruk=True):
    k = dict(_cache_lees().get(os.path.abspath(map_), {}))
    k.pop("_bestand", None)
    if met_afdruk:
        a = lees_mapafdruk(map_)
        if not a:
            k = {}
        else:
            if k.get("identificatie") and k["identificatie"] != a["identificatie"]:
                k = {}
            k.setdefault("identificatie", a["identificatie"])
            k.setdefault("objecttype", a.get("objecttype"))
    return {n: v for n, v in k.items() if v not in (None, "")}


def map_inhoud(map_, maximaal=300):
    """De bestanden en mappen in een map, met hun identificatie als ze in het platform staan."""
    uit = []
    try:
        namen = sorted(os.listdir(map_), key=str.lower)
    except OSError as e:
        raise Fout(500, "De map kon niet worden gelezen: %s" % e.strerror)
    afstand = op_afstand(map_)
    gelezen = 0
    for naam in namen:
        if naam.startswith(".") or len(uit) >= maximaal:
            continue
        p = os.path.join(map_, naam)
        if os.path.isdir(p):
            a = lees_mapafdruk(p)
            uit.append({"naam": naam, "map": True, **({"identificatie": a["identificatie"]} if a else {})})
            continue
        if soort(p) == "overig":
            continue
        # Op een netwerkschijf: de afdruk lezen kost een bestand over het netwerk; na 50 alleen de cache.
        if (not afstand or gelezen < 50) and not niet_lokaal(p):
            a = lees_afdruk(p)
            gelezen += 1
            i = a.get("identificatie") if a else None
        else:
            i = _bestand_kenmerken(p, met_afdruk=False).get("identificatie")
        uit.append({"naam": naam, **({"identificatie": i} if i else {})})
    return uit


def map_van_bestand(pad, diepte=6):
    """De dichtstbijzijnde map (het bestand zelf niet) met een afdruk, hoogstens zes niveaus omhoog, niet boven de thuismap of de koppeling."""
    grens = {os.path.expanduser("~"), "/"}
    m = os.path.dirname(os.path.abspath(pad))
    for _ in range(diepte):
        a = lees_mapafdruk(m)
        if a:
            return {"identificatie": a["identificatie"], "naam": os.path.basename(m) or m}
        boven = os.path.dirname(m)
        if m in grens or boven == m or os.path.ismount(m) or m.rstrip("/").endswith(("/gvfs", "/run/user")) or os.path.basename(os.path.dirname(m)) == "gvfs":
            break
        m = boven
    return None


def map_html(map_):
    """Voor de assistent (voorstellen bij classificeren): de naam van de map en wat erin staat."""
    namen = [x["naam"] for x in map_inhoud(map_, maximaal=200)]
    return "<h1>%s</h1>%s" % (html.escape(os.path.basename(map_)), "".join("<p>%s</p>" % html.escape(os.path.splitext(n)[0]) for n in namen))


# ---------------------------------------------------------------------------
# Pictogram van een map (zoals in de demo) en "in gebruik"
# ---------------------------------------------------------------------------

ICONEN = os.path.join(_gebruikersmap("data"), "iconen") if WINDOWS else os.path.join(_gebruikersmap("data"), "icons", "hicolor", "scalable", "places")


def mappictogram(k):
    """Welk pictogram bij de kenmerken van een map hoort: per soort dossier, of de zaak; None voor een gewone map."""
    if not k.get("identificatie") or k.get("vernietigd"):
        return None
    if k.get("aggregatie") == "zaak":
        return "zaak"
    if k.get("aggregatie") == "dossier":
        soort = (k.get("soort") or "").lower()
        return soort if soort in ("projectdossier", "objectdossier", "personeelsdossier", "woo-dossier") else "dossier"
    return None


def zet_mappictogram(map_, k):
    """Het eigen pictogram van de map in Nemo (gvfs-metadata, per gebruiker op deze computer). Lukt het niet, dan blijft het een gewone map."""
    naam = mappictogram(k)
    if WINDOWS:
        _windows_mappictogram(map_, naam)
        return
    bestand = os.path.join(ICONEN, "oa-map-%s.svg" % naam) if naam else None
    try:
        if bestand and os.path.isfile(bestand):
            subprocess.run(["gio", "set", map_, "metadata::custom-icon", "file://" + bestand], timeout=10, capture_output=True)
        else:
            subprocess.run(["gio", "set", "-t", "unset", map_, "metadata::custom-icon"], timeout=10, capture_output=True)
    except (OSError, subprocess.SubprocessError):
        pass


def in_gebruik(pad):
    """Is het bestand open in een kantoorprogramma? Dan staat er een vergrendelbestand naast:
    LibreOffice .~lock.<naam>#, Microsoft Office ~$<naam>. Geeft de naam van wie het open heeft, "iemand", of None."""
    if not kantoor(pad):
        return None
    map_, naam = os.path.split(pad)
    lo = os.path.join(map_, ".~lock.%s#" % naam)
    try:
        with open(lo, encoding="utf-8", errors="replace") as f:
            wie = f.read(400).split(",")[0].strip()
        return wie or "iemand"
    except OSError:
        pass
    # Word en Excel: de eerste twee tekens van een lange naam worden vervangen.
    for ms in ("~$" + naam, "~$" + naam[2:]):
        try:
            with open(os.path.join(map_, ms), "rb") as f:
                b = f.read(60)
            n = b[0] if b else 0
            wie = b[1:1 + n].decode("latin-1").strip() if 0 < n < 55 else ""
            return wie or "iemand"
        except OSError:
            continue
    return None


# ---------------------------------------------------------------------------
# Windows
# ---------------------------------------------------------------------------


def _stromen_mogelijk(pad):
    """Ondersteunt het volume alternatieve gegevensstromen (NTFS; een share op NTFS meestal ook)?"""
    try:
        import ctypes

        if pad.startswith("\\\\"):
            delen = pad.split("\\")
            wortel = "\\".join(delen[:4]) + "\\"
        else:
            wortel = os.path.splitdrive(os.path.abspath(pad))[0] + "\\"
        vlaggen = ctypes.c_ulong(0)
        ok = ctypes.windll.kernel32.GetVolumeInformationW(ctypes.c_wchar_p(wortel), None, 0, None, None, ctypes.byref(vlaggen), None, 0)
        return bool(ok) and bool(vlaggen.value & 0x00040000)  # FILE_NAMED_STREAMS
    except (AttributeError, OSError):
        return False


def _pypdf_tekst(pad, paginas=50):
    try:
        from pypdf import PdfReader  # type: ignore
    except ImportError:
        return ""
    try:
        lezer = PdfReader(pad)
        return "\n\n".join((p.extract_text() or "") for p in lezer.pages[:paginas])
    except Exception:  # noqa: BLE001 — een kapotte pdf: dan zonder tekst
        return ""


def _verberg(pad):
    """Windows: verborgen (en bij desktop.ini ook systeem), zoals de Verkenner dat verwacht."""
    if not WINDOWS:
        return
    try:
        import ctypes

        attr = 0x2 | (0x4 if os.path.basename(pad).lower() == "desktop.ini" else 0)  # HIDDEN, SYSTEM
        ctypes.windll.kernel32.SetFileAttributesW(ctypes.c_wchar_p(pad), attr)
    except (AttributeError, OSError):
        pass


def _zichtbaar(pad):
    try:
        import ctypes

        ctypes.windll.kernel32.SetFileAttributesW(ctypes.c_wchar_p(pad), 0x80)  # NORMAL
    except (AttributeError, OSError):
        pass


def _windows_mappictogram(map_, naam):
    """Windows: het pictogram van een map via desktop.ini (IconResource), en de map als systeemmap zodat de Verkenner het leest.
    Een desktop.ini die niet van de assistent is, laten we staan."""
    import configparser
    import ctypes

    ini = os.path.join(map_, "desktop.ini")
    c = configparser.ConfigParser(interpolation=None)
    c.optionxform = str
    try:
        with open(ini, encoding="utf-16") as f:
            c.read_file(f)
    except (OSError, UnicodeError, configparser.Error):
        try:
            c.read(ini, encoding="utf-8")
        except (OSError, UnicodeError, configparser.Error):
            pass
    eigen = c.has_option(".ShellClassInfo", "IconResource") and "OfficeAssistent" not in c.get(".ShellClassInfo", "IconResource")
    if eigen:
        return
    if naam:
        if not c.has_section(".ShellClassInfo"):
            c.add_section(".ShellClassInfo")
        # Met %LOCALAPPDATA%: elke medewerker met de assistent ziet het pictogram (de Verkenner vult de variabele in).
        c.set(".ShellClassInfo", "IconResource", "%%LOCALAPPDATA%%\\OfficeAssistent\\data\\iconen\\oa-map-%s.ico,0" % naam)
    elif c.has_section(".ShellClassInfo"):
        c.remove_option(".ShellClassInfo", "IconResource")
    try:
        if os.path.exists(ini):
            ctypes.windll.kernel32.SetFileAttributesW(ctypes.c_wchar_p(ini), 0x80)  # NORMAL, om te kunnen schrijven
        with open(ini, "w", encoding="utf-16") as f:
            c.write(f, space_around_delimiters=False)
        _verberg(ini)
        ctypes.windll.kernel32.SetFileAttributesW(ctypes.c_wchar_p(map_), 0x1 if naam else 0x10)  # READONLY: de Verkenner leest desktop.ini; anders DIRECTORY
    except (OSError, AttributeError):
        pass


# ---------------------------------------------------------------------------
# Zoeken op naam (OA-ontwerp woo, fase 3)
# ---------------------------------------------------------------------------

_OVERSLAAN = {"node_modules", "__pycache__", "AppData", "Library", "snap", "venv", ".venv"}


def zoekwortels():
    """Waar de medewerker bestanden heeft: de eigen map en de gekoppelde schijven (gvfs, SMB, WebDAV; op Windows de stations)."""
    wortels = [("Mijn bestanden", os.path.expanduser("~"))]
    if WINDOWS:
        import string

        for letter in string.ascii_uppercase[3:]:
            p = letter + ":\\"
            if os.path.isdir(p):
                wortels.append(("Station " + letter, p))
        return wortels
    gvfs = "/run/user/%d/gvfs" % os.getuid()
    try:
        for naam in sorted(os.listdir(gvfs)):
            wortels.append((naam, os.path.join(gvfs, naam)))
    except OSError:
        pass
    for punt, soort_ in _lees_koppelingen():
        if soort_ in _OP_AFSTAND and not punt.startswith("/run/user/") and os.path.isdir(punt):
            wortels.append((os.path.basename(punt) or punt, punt))
    return wortels


def zoek_namen(woorden, uitsluiten=(), wortels=None, maximaal=50, seconden=6.0, bestanden_max=40000, diepte_max=10):
    """Bestanden (en mappen) waarvan de naam alle woorden bevat en geen van de uitsluitingen.
    Begrensd in tijd en aantal: een netwerkschijf kan groot en traag zijn. Geeft (schijf, pad) en of het compleet was."""
    import time

    woorden = [w.lower() for w in woorden if w]
    uitsluiten = [w.lower() for w in uitsluiten if w]
    if not woorden:
        return [], True
    eind = time.monotonic() + seconden
    gevonden, bezocht, compleet = [], 0, True
    gezien = set()
    for schijf, wortel in wortels if wortels is not None else zoekwortels():
        stapel = [(wortel, 0)]
        while stapel:
            if time.monotonic() > eind or bezocht > bestanden_max or len(gevonden) >= maximaal:
                return gevonden, False
            map_, diepte = stapel.pop()
            try:
                inhoud = list(os.scandir(map_))
            except OSError:
                continue
            for e in inhoud:
                bezocht += 1
                naam = e.name
                if naam.startswith(".") or naam.startswith("~$") or naam in _OVERSLAAN:
                    continue
                try:
                    is_map = e.is_dir(follow_symlinks=False)
                except OSError:
                    continue
                laag = naam.lower()
                if all(w in laag for w in woorden) and not any(w in laag for w in uitsluiten):
                    echt = os.path.realpath(e.path)
                    if echt not in gezien and (is_map or soort(e.path) != "overig"):
                        gezien.add(echt)
                        gevonden.append((schijf, e.path))
                if is_map and diepte < diepte_max:
                    stapel.append((e.path, diepte + 1))
    return gevonden, compleet
