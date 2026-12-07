#!/usr/bin/env bash
# De Office Assistent uit de verkenner halen. Wat de assistent bij bestanden
# schreef (de identificatie in het bestand, de kenmerken user.oa.*), blijft.
set -euo pipefail
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
rm -rf "$DATA/oa-verkenner/oa_verkenner" "$DATA/oa-verkenner/versie.txt" "$DATA/oa-verkenner/instellingen.json"
rm -f "$HOME/.local/bin/oa-verkenner" "$DATA/nemo-python/extensions/oa_assistent.py" "$DATA/nautilus-python/extensions/oa_assistent.py" "$DATA/kio/servicemenus/oa-assistent.desktop" "$DATA/applications/oa-verkenner.desktop"
rm -f "$DATA"/icons/hicolor/scalable/emblems/emblem-oa-*.svg "$DATA/icons/hicolor/scalable/apps/oa-verkenner.svg"
nemo -q >/dev/null 2>&1 || true
nautilus -q >/dev/null 2>&1 || true
echo "  ✓ Verwijderd. Je aanmelding (de cookies van het assistentvenster) staat nog in $DATA/oa-verkenner/web; haal die map weg om ook die te wissen."
