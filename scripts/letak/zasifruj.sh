#!/usr/bin/env bash
# Schová leták do zamčeného souboru, aby ho před zveřejněním nikdo neviděl.
#
#   bash scripts/letak/zasifruj.sh <soubor-pro-klic>
#
# Co udělá:
#  1. zabalí obsah site/info/ (stránka s letákem, PDF, obrázek),
#  2. vytvoří náhodný klíč a uloží ho do <soubor-pro-klic> (MIMO repozitář!),
#  3. zamkne balík do tajne/letak.enc (AES-256, klíč odvozený PBKDF2),
#  4. místo letáku dá do site/info/ stránku „Tady zatím nic není“.
#
# Klíč pak patří do GitHubu: Settings → Secrets and variables → Actions →
# New repository secret, jméno LETAK_KLIC. Workflow „Zveřejnění letáku“
# leták v nastavený čas odemkne a zveřejní.
set -euo pipefail

KLIC_SOUBOR="${1:?Zadej cestu k souboru pro klíč (mimo repozitář).}"
KLIC_DIR="$(cd "$(dirname "$KLIC_SOUBOR")" && pwd)" || { echo "Složka pro klíč neexistuje." >&2; exit 1; }
KLIC_SOUBOR="$KLIC_DIR/$(basename "$KLIC_SOUBOR")"
KOREN="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$KOREN"

case "$KLIC_DIR/" in
  "$KOREN"/*) echo "Klíč nesmí být uvnitř repozitáře." >&2; exit 1 ;;
esac
[ -f site/info/index.html ] || { echo "V site/info/ chybí leták." >&2; exit 1; }
grep -q "Tady zatím nic není" site/info/index.html && { echo "Leták už je zamčený." >&2; exit 1; }
[ -e tajne/letak.enc ] && { echo "tajne/letak.enc už existuje." >&2; exit 1; }

mkdir -p tajne
BALIK="$(mktemp)"
trap 'rm -f "$BALIK"' EXIT

tar -czf "$BALIK" -C site/info .
KLIC="$(openssl rand -base64 32)"
umask 077
printf '%s\n' "$KLIC" > "$KLIC_SOUBOR"
KLIC="$KLIC" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt \
  -in "$BALIK" -out tajne/letak.enc -pass env:KLIC

# kontrola: zamčený soubor jde zase odemknout a obsah sedí
KLIC="$KLIC" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 \
  -in tajne/letak.enc -pass env:KLIC | cmp -s - "$BALIK" || { echo "Kontrola odemčení selhala." >&2; exit 1; }

find site/info -mindepth 1 -delete
cp scripts/letak/zatim.html site/info/index.html

echo "Hotovo. Zamčeno: tajne/letak.enc ($(wc -c < tajne/letak.enc) B)"
echo "Klíč je v: $KLIC_SOUBOR  → vlož ho na GitHub jako secret LETAK_KLIC."
