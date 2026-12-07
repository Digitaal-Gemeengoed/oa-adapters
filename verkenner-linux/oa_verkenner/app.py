# -*- coding: utf-8 -*-
"""Het assistentvenster naast de verkenner.

Eén venster per gebruiker (GtkApplication): een tweede keer starten vanuit
Nemo stuurt de nieuwe selectie naar het venster dat al open is. In het
venster draait hetzelfde webpaneel als in de editors, van de integratielaag,
in een WebKitGTK-webweergave met een eigen opslag voor de sessie (inloggen
zoals in de browser, met Keycloak en de tweede factor).

Gebruik: oa-verkenner [--module ovz|meta|clas|flow|zoek] PAD…
"""

import os
import sys

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import Gio, GLib, Gtk  # noqa: E402

from oa_verkenner import VERSIE, instellingen  # noqa: E402
from oa_verkenner.brug import Brug  # noqa: E402
from oa_verkenner.web import Paneelweergave  # noqa: E402

APP_ID = "nl.digitaalgemeengoed.OaVerkenner"
MODULES = {"ovz", "meta", "clas", "flow", "zoek", "help"}


class Venster(Gtk.ApplicationWindow):
    """Het eigen venster naast de verkenner (Dolphin, Nautilus, of Nemo als het paneel in Nemo zelf niet kan)."""

    def __init__(self, app, basis, brug):
        super().__init__(application=app, title="Office Assistent")
        self.brug = brug
        self.set_default_size(460, 900)
        self.set_icon_name("oa-verkenner")
        self.paneel = Paneelweergave(basis, brug)
        self.add(self.paneel.web)
        self.paneel.web.show()
        self.paneel.laad()

    def selectie_gewijzigd(self):
        self.paneel.selectie_gewijzigd()


class App(Gtk.Application):
    def __init__(self):
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
        self.venster = None
        self.brug = Brug()

    def do_command_line(self, opdrachtregel):
        args = opdrachtregel.get_arguments()[1:]
        cwd = opdrachtregel.get_cwd() or os.getcwd()
        module = None
        paden = []
        i = 0
        while i < len(args):
            a = args[i]
            if a == "--module" and i + 1 < len(args):
                module = args[i + 1] if args[i + 1] in MODULES else None
                i += 2
                continue
            if a == "--versie":
                opdrachtregel.print_literal("oa-verkenner %s\n" % VERSIE)
                return 0
            if a.startswith("file://"):
                a = Gio.File.new_for_uri(a).get_path() or ""
            if a:
                paden.append(a if os.path.isabs(a) else os.path.join(cwd, a))
            i += 1
        basis = instellingen()["basis"]
        if not basis:
            self._melding("Het adres van de Office Assistent ontbreekt (instellingen.json). Installeer de verkenner opnieuw vanaf de pagina Office-programma's.")
            return 1
        self.brug.zet_selectie(paden, module)
        if self.venster is None:
            self.venster = Venster(self, basis, self.brug)
            self.venster.connect("destroy", lambda *_a: setattr(self, "venster", None))
        else:
            self.venster.selectie_gewijzigd()
        self.venster.present()
        return 0

    def _melding(self, tekst):
        d = Gtk.MessageDialog(message_type=Gtk.MessageType.ERROR, buttons=Gtk.ButtonsType.CLOSE, text="Office Assistent")
        d.format_secondary_text(tekst)
        d.run()
        d.destroy()


def main():
    # Zonder beeldscherm werkt Gtk niet; de versie moet ook in een terminal op afstand.
    if "--versie" in sys.argv[1:]:
        print("oa-verkenner %s" % VERSIE)
        return 0
    GLib.set_prgname("oa-verkenner")
    GLib.set_application_name("Office Assistent")
    return App().run(sys.argv)


if __name__ == "__main__":
    sys.exit(main())
