# -*- coding: utf-8 -*-
"""De Office Assistent in Nautilus (Bestanden van GNOME), via nautilus-python 4.

- Rechtermuismenu: Office Assistent → Assistent openen, Metadateren,
  Classificeren, Workflow; op de achtergrond van een map: de assistent voor
  de map.
- Emblemen en kolommen: in het platform, vergrendeld, legal hold …;
  objecttype, status, lock, classificatie, bewaring, kenmerk.
- In Eigenschappen een blok *Office Assistent* met wat het platform over het
  bestand weet.

Het paneel zelf staat in een eigen venster naast Nautilus (oa-verkenner):
sinds Nautilus 43 (GTK 4) mogen uitbreidingen niets meer aan het venster
toevoegen, dus geen balk boven de bestanden en geen paneel erin zoals in Nemo.

Alles hier leest alleen het bestand en zijn kenmerken (attributen user.oa.*),
zonder netwerk en zonder GTK: Nautilus blijft snel, ook zonder verbinding.
"""

import os
import sys

import gi

gi.require_version("Nautilus", "4.0")
from gi.repository import Gio, GObject, Nautilus  # noqa: E402

# installeer.sh vult @LIB@ en @BIN@ in; zo niet, dan de standaardplaatsen.
LIB = os.environ.get("OA_VERKENNER_LIB") or ("@LIB@" if not "@LIB@".startswith("@") else os.path.join(os.path.expanduser("~"), ".local", "share", "oa-verkenner"))
if LIB not in sys.path:
    sys.path.insert(0, LIB)

from oa_verkenner import bestanden as b  # noqa: E402
from oa_verkenner import weergave  # noqa: E402

PROGRAMMA = os.environ.get("OA_VERKENNER_PROGRAMMA") or ("@BIN@/oa-verkenner" if not "@BIN@".startswith("@") else os.path.join(os.path.expanduser("~"), ".local", "bin", "oa-verkenner"))


def _pad(bestand):
    """Het pad op deze computer, of None (ook voor een netwerkschijf via gvfs: /run/user/…/gvfs/…)."""
    loc = bestand.get_location()
    return loc.get_path() if loc else None


def _relevant(pad):
    return bool(pad) and os.path.isfile(pad) and b.soort(pad) != "overig"


def start(paden, module=None):
    fout = weergave.start(PROGRAMMA, paden, module)
    if fout:
        # Geen GTK in een Nautilus-uitbreiding: een melding via het bureaublad, als dat kan.
        weergave.start("notify-send", ["Office Assistent", fout])
        print("Office Assistent: %s" % fout, file=sys.stderr)


class OfficeAssistent(GObject.GObject, Nautilus.MenuProvider, Nautilus.InfoProvider, Nautilus.ColumnProvider, Nautilus.PropertiesModelProvider):
    def __init__(self):
        super().__init__()

    # -- Rechtermuismenu -----------------------------------------------------

    def get_file_items(self, *args):
        # API 4: (files); API 3 (oudere Nautilus): (window, files).
        files = args[-1]
        paden = [p for p in (_pad(f) for f in files) if p]
        if not paden or not any(_relevant(p) or os.path.isdir(p) for p in paden):
            return []
        hoofd = Nautilus.MenuItem(name="OfficeAssistent::Menu", label="Office Assistent", tip="De Office Assistent bij deze bestanden")
        sub = Nautilus.Menu()
        hoofd.set_submenu(sub)
        for naam, label, module, tip in weergave.MENU:
            item = Nautilus.MenuItem(name="OfficeAssistent::%s" % naam, label=label, tip=tip)
            item.connect("activate", lambda _i, m=module: start(paden, m))
            sub.append_item(item)
        return [hoofd]

    def get_background_items(self, *args):
        pad = _pad(args[-1])
        if not pad or not os.path.isdir(pad):
            return []
        item = Nautilus.MenuItem(name="OfficeAssistent::Map", label="Office Assistent voor deze map", tip="De assistent met de documenten in deze map")
        item.connect("activate", lambda _i: start([pad]))
        return [item]

    # -- Emblemen en kolommen ------------------------------------------------

    def get_columns(self):
        return [Nautilus.Column(name="OfficeAssistent::%s" % naam, attribute=attr, label=label, description=uitleg) for naam, attr, label, uitleg in weergave.KOLOMMEN]

    def update_file_info(self, bestand):
        pad = _pad(bestand)
        k = {}
        afstand = bool(pad) and b.op_afstand(pad)
        map_ = bool(pad) and bestand.is_directory()
        # Op een netwerkschijf: niets openen, alleen wat de assistent al weet.
        if pad and (map_ or (afstand and b.soort(pad) != "overig") or (not afstand and _relevant(pad))):
            try:
                k = b.lees_kenmerken(pad, met_afdruk=not afstand)
            except Exception:  # noqa: BLE001 — een kapot bestand mag Nautilus niet hinderen
                k = {}
        wie = None
        if pad and not map_:
            try:
                wie = b.in_gebruik(pad)
            except Exception:  # noqa: BLE001
                wie = None
        for embleem in weergave.emblemen(k, wie):
            bestand.add_emblem(embleem)
        for attr, waarde in weergave.attributen(k, wie).items():
            bestand.add_string_attribute(attr, waarde)
        return Nautilus.OperationResult.COMPLETE

    # -- Eigenschappen -------------------------------------------------------

    def get_models(self, files):
        if len(files) != 1:
            return []
        pad = _pad(files[0])
        if not _relevant(pad):
            return []
        try:
            k = b.lees_kenmerken(pad)
            st = b.lees_standaard(pad) if b.kantoor(pad) else {}
            rijen = weergave.eigenschappen(k, st, b.in_gebruik(pad))
        except Exception as e:  # noqa: BLE001
            k, rijen = {}, [("Fout", "Dit bestand kan de assistent niet lezen: %s" % e)]
        if not k.get("identificatie"):
            rijen = [("In het platform", "nee: kies Office Assistent → Assistent openen in het menu")] + rijen
        elif k.get("bijgewerkt"):
            rijen.append(("Bijgewerkt", weergave.datum(k["bijgewerkt"][:10])))
        lijst = Gio.ListStore.new(Nautilus.PropertiesItem)
        for naam, waarde in rijen:
            lijst.append(Nautilus.PropertiesItem(name=naam, value=str(waarde)))
        return [Nautilus.PropertiesModel(title="Office Assistent", model=lijst)]
