# -*- coding: utf-8 -*-
"""De webweergave met het paneel en de brug naar de bestanden.

Gebruikt door het eigen assistentvenster (app.py) en door het zijpaneel in
Nemo zelf (nemo/oa_assistent.py). Het paneel van de integratielaag draait in
WebKitGTK; vragen over bestanden komen binnen via het berichtenkanaal
`oaBrug` en gaan naar de Brug, met de sleutel van deze start.

Eén opslag voor de sessie (inloggen) voor alle vensters van de gebruiker.
"""

import json
import os
import secrets
import sys
import threading

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

OPSLAG = os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "oa-verkenner", "web")
_context = None


def log(*a):
    if os.environ.get("OA_LOG"):
        print("[oa-verkenner]", *a, file=sys.stderr, flush=True)


def context():
    """Eén WebContext per proces, met de opslag van de gebruiker (cookies, sessie)."""
    global _context
    if _context is None:
        os.makedirs(OPSLAG, exist_ok=True)
        beheer = WebKit2.WebsiteDataManager(base_data_directory=os.path.join(OPSLAG, "data"), base_cache_directory=os.path.join(OPSLAG, "cache"))
        _context = WebKit2.WebContext.new_with_website_data_manager(beheer)
        # Na een update van de server meteen de nieuwe pagina, geen oude uit de cache.
        _context.set_cache_model(WebKit2.CacheModel.DOCUMENT_VIEWER)
        _context.get_cookie_manager().set_persistent_storage(os.path.join(OPSLAG, "cookies.sqlite"), WebKit2.CookiePersistentStorage.SQLITE)
        if os.environ.get("OA_PROEF_TLS_NEGEREN") == "ja":
            beheer.set_tls_errors_policy(WebKit2.TLSErrorsPolicy.IGNORE)
    return _context


class Paneelweergave:
    """De WebView met het paneel voor één brug (één venster)."""

    def __init__(self, basis, brug):
        self.basis = basis.rstrip("/")
        self.brug = brug
        self.web = WebKit2.WebView.new_with_context(context())
        inst = self.web.get_settings()
        inst.set_enable_developer_extras(bool(os.environ.get("OA_LOG")))
        inst.set_javascript_can_open_windows_automatically(False)
        # Een nieuw venster (target=_blank, window.open) opent in de gewone browser.
        self.web.connect("create", self._extern)
        self.web.connect("decide-policy", self._beleid)
        ucm = self.web.get_user_content_manager()
        ucm.register_script_message_handler("oaBrug")
        ucm.connect("script-message-received::oaBrug", self._bericht)
        self._geladen = False

    def laad(self):
        module = self.brug.module or "ovz"
        self._geladen = True
        self.web.load_uri("%s/verkenner#brug=kanaal&sleutel=%s&module=%s" % (self.basis, self.brug.sleutel, module))

    def selectie_gewijzigd(self):
        """Een nieuwe selectie uit de verkenner: het paneel leest haar opnieuw."""
        uri = self.web.get_uri() or ""
        if not self._geladen or not uri.startswith(self.basis + "/verkenner"):
            # Nog niet geladen, of midden in het inloggen: de pagina leest de selectie bij het laden.
            if not self._geladen:
                self.laad()
            return
        self.voer_uit("window.dispatchEvent(new CustomEvent('oa-verkenner-selectie', {detail: %s}))" % json.dumps({"module": self.brug.module}))

    def _toon_extern(self, uri):
        venster = self.web.get_toplevel()
        Gtk.show_uri_on_window(venster if isinstance(venster, Gtk.Window) else None, uri, Gtk.get_current_event_time())

    def _extern(self, _web, actie):
        self._toon_extern(actie.get_request().get_uri())
        return None

    def _beleid(self, _web, besluit, soort):
        if soort == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
            self._toon_extern(besluit.get_navigation_action().get_request().get_uri())
            besluit.ignore()
            return True
        return False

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
        if hasattr(self.brug, "vraag_async"):
            # In Nemo: de brug draait in een eigen proces en antwoordt via de gebeurtenislus.
            self.brug.vraag_async(methode, pad, lichaam, lambda status, uit: self._antwoord(nummer, status, uit))
            return

        def werk():
            status, uit = self.brug.antwoord(methode, pad, lichaam)
            GLib.idle_add(self._antwoord, nummer, status, uit)

        threading.Thread(target=werk, name="oa-kanaal", daemon=True).start()

    def _antwoord(self, nummer, status, uit):
        self.voer_uit("window.__oaBrugAntwoord && window.__oaBrugAntwoord(%s, %s)" % (json.dumps(nummer), json.dumps({"status": status, "lichaam": uit})))
        return False

    def voer_uit(self, script):
        try:
            self.web.evaluate_javascript(script, -1, None, None, None, None, None)
        except (AttributeError, TypeError):
            self.web.run_javascript(script, None, None, None)
