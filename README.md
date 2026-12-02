# Tajný odpočet – Gymnázium Postupická

Odpočet k odhalení, které proběhne 8. 12. 2026 v 10:00 pražského času.

- Veřejná stránka: https://postupak.github.io/
- Správa pro pořadatele: https://postupak.github.io/sprava/
- Ovládání odpočtu: záložka **Actions → Ovládání odpočtu → Run workflow**

## Jak to funguje

Web je statický a hostuje ho GitHub Pages. Aktuální stav odpočtu je v souboru
[`site/stav.json`](site/stav.json):

| Pole | Význam |
|---|---|
| `startedAt` | Kdy pořadatel odpočet spustil (UTC), nebo `null`, když ještě neběží |
| `endAt` | Pevný čas odhalení, ISO 8601 s posunem, výchozí `2026-12-08T10:00:00+01:00` |
| `endMessage` | Zpráva, která se ukáže na nule, nejvýš 400 znaků |
| `plannedStart` | Plánovaný den spuštění (na stránce se nezobrazuje) |
| `updatedAt` | Kdy se stav naposledy změnil |

Stránka si `stav.json` načítá každých 15 sekund (po odhalení jednou za minutu)
a hned po návratu do záložky, takže změnu uvidí i lidé s otevřenou stránkou.
Čas odhalení se počítá v prohlížeči z pevného času, takže odpočet doběhne na
nulu přesně i bez připojení. Posun hodin telefonu se opravuje podle hlavičky
`Date` ze serveru.

Stavy stránky:

| Stav | Nadpis | Co je vidět |
|---|---|---|
| Před spuštěním | Něco se chystá… | pomlčky místo čísel a datum odhalení |
| Odpočet běží | Už se to blíží… | dny, hodiny, minuty, sekundy; posledních 10 s přes celou obrazovku |
| Odhaleno | Je to tady. | nuly, záblesk (u otevřených stránek), zpráva ze `stav.json` a tlačítko **Zjistit víc** na `/info/` |

Stránka s odpočtem záměrně neprozrazuje, co se odhalí.

## Zkušební běh

https://postupak.github.io/?zkouska spustí odpočet na 2 minuty jen v tomto
prohlížeči (`?zkouska=5` na 5 minut, 1–30). Je vidět celý konec: posledních
10 sekund, záblesk, závěrečná zpráva a tlačítko **Zjistit víc**. Skutečný
odpočet ani ostatní návštěvníky to neovlivní. Nahoře svítí „Zkouška“.

## Leták (`/info/`)

Vede na ni QR kód z plakátu se strýčkem a tlačítko **Zjistit víc** po odhalení.

**Jak to teď funguje:** `/info/` ukazuje „Tady zatím nic není“, dokud neskončí odpočet
(stejný čas jako hlavní stránka, ze `stav.json`). Ve chvíli konce se sama přepne na
`/info/letak.html`: přesný obrázek PDF (`letak.png`) a tlačítko **Stáhnout PDF**.
Řídí to `site/info/brana.js`. `/info/?zkouska` ukáže leták hned. Leták je ve veřejných
souborech, kdo se šťourá ve zdrojáku, najde ho předem (vědomě přijato).

QR kódy jsou ve složce [`tisk/`](tisk): `qr-postupak` vede na odpočet,
`qr-letak` na `/info/`. Vytváří je [`scripts/qr.py`](scripts/qr.py).

### Volitelně: zamknout leták až do zveřejnění

**Stav: leták teď zamčený NENÍ** (používá se přepnutí podle odpočtu výše).
Postup zamčení, kdyby bylo potřeba (skript by se musel upravit na `letak.html`):

1. `bash scripts/letak/zasifruj.sh ../klic-letaku.txt` (klíč vždy mimo repozitář).
   Leták se zamkne do `tajne/letak.enc` a na `/info/` bude „Tady zatím nic není“.
   Adresa i QR kód zůstávají stejné.
2. Historii repozitáře přepsat, aby v ní nezůstala odemčená verze.
3. Klíč vložit na GitHubu: **Settings → Secrets and variables → Actions →
   New repository secret**, jméno `LETAK_KLIC`.
4. Ověřit: **Actions → Zveřejnění letáku → Run workflow → Jen ověřit**.
5. Workflow **Zveřejnění letáku** leták sám odemkne a zveřejní 8. 12. v 8:00
   (GitHub může o pár minut opozdit). Ručně jde spustit volbou
   **Zveřejnit leták hned**. Když leták zamčený není, workflow nic nedělá.

## Ovládání odpočtu (pro pořadatele)

1. Otevři https://postupak.github.io/sprava/ a klikni na **Otevřít ovládání**.
2. Klikni na **Run workflow** a vyber akci:
   - **Spustit odpočet**: zapne odpočet do pevného času odhalení.
   - **Jen upravit konec nebo zprávu**: změní čas odhalení nebo zprávu a stav nechá být.
   - **Vrátit do stavu před spuštěním**: odpočet znovu schová.
3. Čas (např. `8.12.2026 10:00`, pražský čas) a zprávu vyplň jen při změně.
4. Potvrď zeleným **Run workflow**. Běh trvá asi minutu a půl. Nasazení vyčistí
   mezipaměť GitHub Pages, takže nový stav je hned venku a otevřené stránky
   si ho načtou nejpozději do 15 sekund.

Skript [`scripts/stav.js`](scripts/stav.js) každý vstup zkontroluje. Při chybě
(neplatné datum, čas v minulosti, příliš dlouhá zpráva) web nezmění a v
přehledu běhu napíše česky, co je špatně.

## Přístupy a bezpečnost

- Odpočet může ovládat jen člověk s právem **Write** k tomuto repozitáři.
  Pořadatele přidej v **Settings → Collaborators**.
- Ve webu nejsou žádná hesla ani klíče. Ochranu zajišťuje přihlášení na GitHub.
- Vstupy formuláře jdou do skriptu přes proměnné prostředí, ne přímo do shellu.
- Stránky mají přísnou Content Security Policy: jen vlastní skripty a styly a
  písma z Google Fonts. Text ze `stav.json` se vkládá jen jako prostý text.

## Úpravy webu

Všechno, co se zveřejní, je ve složce `site/`:

- `index.html`, `styles.css`, `app.js`: hlavní stránka s odpočtem
- `stav.js`: načtení a kontrola stavu (sdílené)
- `sprava/`: stránka pro pořadatele
- `info/`: stránka s letákem a PDF
- `fx.js`: efekty (paprsek, prach, zrno, reflektor)
- `404.html`, `favicon.svg`, `grain.svg` (zrno), `distress.svg` (opotřebovaný tisk), `robots.txt`

Po pushi do `main` se web sám znovu nasadí (workflow **Nasazení webu**).
