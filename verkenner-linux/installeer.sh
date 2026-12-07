#!/usr/bin/env bash
# De Office Assistent in de verkenner installeren, voor jezelf (geen sudo nodig,
# behalve om ontbrekende pakketten te installeren). Voor elke verkenner die op
# deze computer staat:
#   Nemo (Cinnamon, Linux Mint)  menu, kolommen, emblemen, balk en het paneel in Nemo
#   Nautilus (GNOME, Ubuntu)     menu, kolommen, emblemen, Eigenschappen; paneel in eigen venster
#   Dolphin (KDE Plasma)         menu (servicemenu); paneel in eigen venster
#
#   ./installeer.sh            installeren of bijwerken
#   ./verwijder.sh             weer weghalen
set -euo pipefail
HIER="$(cd "$(dirname "$0")" && pwd)"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
LIB="$DATA/oa-verkenner"
BIN="$HOME/.local/bin"

ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
let_op() { printf '  \033[33m!\033[0m %s\n' "$*"; }

echo "Office Assistent in de verkenner $(cat "$HIER/versie.txt")"

# Welke verkenners staan er? Ten minste één van Nemo, Nautilus en Dolphin.
# Met OA_VERKENNERS="nautilus dolphin" kies je zelf (bijvoorbeeld in een beheerscript).
NEMO=0; NAUTILUS=0; DOLPHIN=0
kies() { [ -z "${OA_VERKENNERS:-}" ] || [[ " $OA_VERKENNERS " == *" $1 "* ]]; }
kies nemo && command -v nemo >/dev/null && NEMO=1
kies nautilus && command -v nautilus >/dev/null && NAUTILUS=1
kies dolphin && command -v dolphin >/dev/null && DOLPHIN=1
if [ $((NEMO + NAUTILUS + DOLPHIN)) -eq 0 ]; then
  echo "  Geen Nemo, Nautilus of Dolphin gevonden. Installeer eerst de verkenner van je bureaublad."; exit 1
fi
heeft_pakket() { dpkg -s "$1" >/dev/null 2>&1 || rpm -q "$1" >/dev/null 2>&1; }

# Nodig: de Python-uitbreidingen van Nemo en Nautilus (Dolphin heeft niets extra nodig),
# en GTK met WebKitGTK voor het assistentvenster.
ontbreekt=()
if [ $NEMO = 1 ]; then
  [ -d /usr/share/nemo-python ] || heeft_pakket nemo-python || ontbreekt+=(nemo-python)
fi
if [ $NAUTILUS = 1 ]; then
  ls /usr/lib/*/nautilus/extensions-4/libnautilus-python.so /usr/lib*/nautilus/extensions-4/libnautilus-python.so >/dev/null 2>&1 \
    || heeft_pakket python3-nautilus || heeft_pakket nautilus-python || ontbreekt+=(python3-nautilus)
fi
# Een Python die GTK en WebKitGTK kan laden (de systeem-Python; OA_PYTHON gaat voor).
kies_python() {
  for p in ${OA_PYTHON:-} /usr/bin/python3 /usr/bin/python3.12 /usr/bin/python3.13 /usr/bin/python3.11; do
    [ -x "$p" ] && "$p" -c 'import gi; gi.require_version("Gtk","3.0"); gi.require_version("WebKit2","4.1"); from gi.repository import Gtk, WebKit2' 2>/dev/null && { echo "$p"; return 0; }
  done
  return 1
}
PY="$(kies_python || true)"
[ -n "$PY" ] || ontbreekt+=(python3-gi gir1.2-webkit2-4.1)
command -v pdftotext >/dev/null || ontbreekt+=(poppler-utils)
if [ ${#ontbreekt[@]} -gt 0 ]; then
  let_op "Nog nodig: ${ontbreekt[*]}"
  if command -v apt-get >/dev/null; then
    read -r -p "  Nu installeren met sudo apt-get? [J/n] " J
    if [[ ! "$J" =~ ^[nN]$ ]]; then
      sudo apt-get install -y "${ontbreekt[@]}"
    else
      echo "  Installeer ze zelf en start dit script opnieuw."; exit 1
    fi
  else
    echo "  Installeer ze met de pakketbeheerder van je distributie en start dit script opnieuw."
    echo "  (Fedora en openSUSE: nautilus-python, python3-gobject, webkit2gtk4.1, poppler-utils.)"; exit 1
  fi
fi

PY="${PY:-$(kies_python || true)}"
[ -n "$PY" ] || { echo "  Geen Python met GTK en WebKitGTK gevonden, ook niet na installeren."; exit 1; }
mkdir -p "$LIB" "$BIN" "$DATA/applications" "$DATA/icons/hicolor/scalable/emblems" "$DATA/icons/hicolor/scalable/apps" "$DATA/icons/hicolor/scalable/places"
rm -rf "$LIB/oa_verkenner"
cp -r "$HIER/oa_verkenner" "$LIB/"
cp "$HIER/versie.txt" "$HIER/instellingen.json" "$LIB/" 2>/dev/null || cp "$HIER/versie.txt" "$LIB/"
find "$LIB" -name '__pycache__' -prune -exec rm -rf {} +
ok "Programma in $LIB"

cat > "$BIN/oa-verkenner" <<SCRIPT
#!/bin/sh
# Het assistentvenster van de Office Assistent (zie $LIB).
# Het programmapad vóór de huidige map, zodat een map oa_verkenner elders niet meedoet.
exec $PY -c 'import sys; sys.path.insert(0, sys.argv.pop(1)); from oa_verkenner.app import main; sys.exit(main())' "$LIB" "\$@"
SCRIPT
chmod +x "$BIN/oa-verkenner"
ok "Opdracht oa-verkenner in $BIN"

if [ $NEMO = 1 ]; then
  mkdir -p "$DATA/nemo-python/extensions"
  sed -e "s#@LIB@#$LIB#g" -e "s#@BIN@#$BIN#g" "$HIER/nemo/oa_assistent.py" > "$DATA/nemo-python/extensions/oa_assistent.py"
  ok "Uitbreiding voor Nemo"
fi
if [ $NAUTILUS = 1 ]; then
  mkdir -p "$DATA/nautilus-python/extensions"
  sed -e "s#@LIB@#$LIB#g" -e "s#@BIN@#$BIN#g" "$HIER/nautilus/oa_assistent.py" > "$DATA/nautilus-python/extensions/oa_assistent.py"
  ok "Uitbreiding voor Nautilus (Bestanden)"
fi
if [ $DOLPHIN = 1 ]; then
  mkdir -p "$DATA/kio/servicemenus"
  sed -e "s#@BIN@#$BIN#g" "$HIER/dolphin/oa-assistent.desktop" > "$DATA/kio/servicemenus/oa-assistent.desktop"
  chmod +x "$DATA/kio/servicemenus/oa-assistent.desktop"
  ok "Servicemenu voor Dolphin"
fi

cp "$HIER"/iconen/emblem-oa-*.svg "$DATA/icons/hicolor/scalable/emblems/"
# De tekentjes achter de naam in de lijstweergave (zoals in de demo).
cp "$HIER"/iconen/oa-teken-*.svg "$DATA/icons/hicolor/scalable/emblems/"
cp "$HIER/iconen/oa-verkenner.svg" "$DATA/icons/hicolor/scalable/apps/"
# Pictogrammen voor mappen die in het platform een dossier of zaak zijn (zoals in de demo).
cp "$HIER"/iconen/oa-map-*.svg "$DATA/icons/hicolor/scalable/places/"
gtk-update-icon-cache -f -t "$DATA/icons/hicolor" >/dev/null 2>&1 || true
# De kolommen van de assistent zichtbaar in de lijstweergave van Nemo (wat je al zichtbaar had, blijft; volgorde en keuze kun je
# daarna zelf aanpassen via Beeld → Zichtbare kolommen).
if [ $NEMO = 1 ] && command -v gsettings >/dev/null 2>&1 && gsettings list-keys org.nemo.list-view 2>/dev/null | grep -qx default-visible-columns; then
  NU=$(gsettings get org.nemo.list-view default-visible-columns 2>/dev/null)
  NIEUW=$("$PY" -c 'import ast,sys
nu = ast.literal_eval(sys.argv[1].replace("@as ", "")) if sys.argv[1].strip() else []
for k in ("OfficeAssistent::status", "OfficeAssistent::lock", "OfficeAssistent::classificatie", "OfficeAssistent::bewaren"):
    if k not in nu:
        nu.append(k)
print(str(nu))' "$NU" 2>/dev/null) && [ -n "$NIEUW" ] && gsettings set org.nemo.list-view default-visible-columns "$NIEUW" 2>/dev/null && ok "Kolommen Status, Lock, Classificatie en Bewaring in Nemo"
  # En vooraan, na naam en grootte (anders zet Nemo ze achteraan).
  NU=$(gsettings get org.nemo.list-view default-column-order 2>/dev/null)
  NIEUW=$("$PY" -c 'import ast,sys
nu = ast.literal_eval(sys.argv[1].replace("@as ", "")) if sys.argv[1].strip() else ["name", "size"]
oa = ["OfficeAssistent::status", "OfficeAssistent::lock", "OfficeAssistent::classificatie", "OfficeAssistent::bewaren", "OfficeAssistent::objecttype", "OfficeAssistent::kenmerk", "OfficeAssistent::door"]
nu = [k for k in nu if k not in oa]
i = nu.index("size") + 1 if "size" in nu else min(1, len(nu))
print(str(nu[:i] + oa + nu[i:]))' "$NU" 2>/dev/null) && [ -n "$NIEUW" ] && gsettings set org.nemo.list-view default-column-order "$NIEUW" 2>/dev/null
fi
cat > "$DATA/applications/oa-verkenner.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Office Assistent
Comment=De Office Assistent bij bestanden in de verkenner
Exec=$BIN/oa-verkenner %F
Icon=oa-verkenner
Terminal=false
Categories=Office;
NoDisplay=true
StartupWMClass=oa-verkenner
DESKTOP
ok "Pictogrammen"

if [ ! -f "$LIB/instellingen.json" ]; then
  let_op "instellingen.json ontbreekt: download de verkenner opnieuw vanaf de pagina Office-programma's van jouw omgeving."
fi
command -v kbuildsycoca6 >/dev/null && kbuildsycoca6 >/dev/null 2>&1 || { command -v kbuildsycoca5 >/dev/null && kbuildsycoca5 >/dev/null 2>&1; } || true
[ $NEMO = 1 ] && { nemo -q >/dev/null 2>&1 || true; }
[ $NAUTILUS = 1 ] && { nautilus -q >/dev/null 2>&1 || true; }
namen=(); [ $NEMO = 1 ] && namen+=(Nemo); [ $NAUTILUS = 1 ] && namen+=(Nautilus); [ $DOLPHIN = 1 ] && namen+=(Dolphin)
ok "Klaar. Open ${namen[*]} opnieuw en klik met de rechtermuisknop op een document: Office Assistent."
