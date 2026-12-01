# -*- coding: utf-8 -*-
"""Het assistentvenster naast de verkenner.

Eén venster per gebruiker (GtkApplication): een tweede keer starten vanuit
Nemo stuurt de nieuwe selectie naar het venster dat al open is. In het
venster draait hetzelfde webpaneel als in de editors, van de integratielaag,
in een WebKitGTK-webweergave met een eigen opslag voor de sessie (inloggen
zoals in de browser, met Keycloak en de tweede factor).

Gebruik: oa-verkenner [--module ovz|meta|clas] PAD…
"""

import json
import os
import secrets
import sys
import threading

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gio, GLib, Gtk, WebKit2  # noqa: E402

from oa_verkenner import VERSIE, instellingen  # noqa: E402
from oa_verkenner.brug import Brug  # noqa: E402

APP_ID = "nl.digitaalgemeengoed.OaVerkenner"
MODULES = {"ovz", "meta", "clas", "help"}
OPSLAG = os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "oa-verkenner", "web")


def log(*a):
    if os.environ.get("OA_LOG"):
        print("[oa-verkenner]", *a, file=sys.stderr, flush=True)


class Venster(Gtk.ApplicationWindow):
    def __init__(self, app, basis, brug):
        super().__init__(application=app, title="Office Assistent")
        self.basis = basis
        self.brug = brug
        self.set_default_size(460, 900)
        self.set_icon_name("oa-verkenner")
        os.makedirs(OPSLAG, exist_ok=True)
        beheer = WebKit2.WebsiteDataManager(base_data_directory=os.path.join(OPSLAG, "data"), base_cache_directory=os.path.join(OPSLAG, "cache"))
        context = WebKit2.WebContext.new_with_website_data_manager(beheer)
        context.get_cookie_manager().set_persistent_storage(os.path.join(OPSLAG, "cookies.sqlite"), WebKit2.CookiePersistentStorage.SQLITE)
        if os.environ.get("OA_PROEF_TLS_NEGEREN") == "ja":
            beheer.set_tls_errors_policy(WebKit2.TLSErrorsPolicy.IGNORE)
        self.web = WebKit2.WebView.new_with_context(context)
        inst = self.web.get_settings()
        inst.set_enable_developer_extras(bool(os.environ.get("OA_LOG")))
        inst.set_javascript_can_open_windows_automatically(False)
        # Een nieuw venster (target=_blank, window.open) opent in de gewone browser.
        self.web.connect("create", self._extern)
        self.web.connect("decide-policy", self._beleid)
        ucm = self.web.get_user_content_manager()
        ucm.register_script_message_handler("oaBrug")
        ucm.connect("script-message-received::oaBrug", self._bericht)
        self.add(self.web)
        self.web.show()
        self.laad()

    def laad(self):
        module = self.brug.module or "ovz"
        self.web.load_uri("%s/verkenner#brug=kanaal&sleutel=%s&module=%s" % (self.basis, self.brug.sleutel, module))

    def _extern(self, _web, actie):
        uri = actie.get_request().get_uri()
        Gtk.show_uri_on_window(self, uri, Gtk.get_current_event_time())
        return None

    def _beleid(self, _web, besluit, soort):
        # Een link naar buiten de integratielaag en Keycloak (bijvoorbeeld de handleiding): in de browser.
        if soort == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
            Gtk.show_uri_on_window(self, besluit.get_navigation_action().get_request().get_uri(), Gtk.get_current_event_time())
            besluit.ignore()
            return True
        return False

    def selectie_gewijzigd(self):
        """Een nieuwe selectie uit de verkenner: het paneel leest haar opnieuw."""
        uri = self.web.get_uri() or ""
        if not uri.startswith(self.basis + "/verkenner"):
            self.laad()
            return
        self._voer_uit("window.dispatchEvent(new CustomEvent('oa-verkenner-selectie', {detail: %s}))" % json.dumps({"module": self.brug.module}))

    def _bericht(self, _ucm, js):
        try:
            waarde = js.get_js_value() if hasattr(js, "get_js_value") else js
            v = json.loads(waarde.to_json(0))
        except Exception as e:  # noqa: BLE001
            log("onleesbaar bericht", e)
            return
        uri = self.web.get_uri() or ""
        if not uri.startswith(self.basis + "/") or not secrets.compare_digest(str(v.get("sleutel", "")), self.brug.sleutel):
            log("bericht geweigerd van", uri.split("#")[0])
            return
        nummer = v.get("id")
        methode, pad, lichaam = str(v.get("methode", "GET")), str(v.get("pad", "/")), v.get("lichaam")

        def werk():
            status, uit = self.brug.antwoord(methode, pad, lichaam)
            GLib.idle_add(self._antwoord, nummer, status, uit)

        threading.Thread(target=werk, name="oa-kanaal", daemon=True).start()

    def _antwoord(self, nummer, status, uit):
        self._voer_uit("window.__oaBrugAntwoord && window.__oaBrugAntwoord(%s, %s)" % (json.dumps(nummer), json.dumps({"status": status, "lichaam": uit})))
        return False

    def _voer_uit(self, script):
        try:
            self.web.evaluate_javascript(script, -1, None, None, None, None, None)
        except (AttributeError, TypeError):
            self.web.run_javascript(script, None, None, None)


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
