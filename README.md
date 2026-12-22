# Dostihová stáj

Online dostihová obchodní hra pro **2–6 hráčů**, nebo pro **dva týmy až po 16 lidech**. Každý hraje na svém mobilu nebo počítači v prohlížeči.
Stránka běží na **GitHub Pages**, hráče propojuje **Firebase Realtime Database** (zdarma).

---

## Vyzkoušení na vlastním počítači (bez Firebase)

```powershell
python -m http.server 8080
```

Otevři <http://localhost:8080/?local=1>, založ hru a odkaz hry otevři v dalších záložkách.
Každá záložka je jeden hráč. Tento režim funguje jen v rámci jednoho prohlížeče a slouží k testování.

---

## Nastavení Firebase (jednou, cca 10 minut)

1. Jdi na <https://console.firebase.google.com> a vytvoř nový projekt (Google Analytics můžeš vypnout).
2. **Authentication** → *Začít* → záložka *Sign-in method* → zapni **Anonymous** (anonymní přihlášení) → *Uložit*.
3. **Authentication** → *Settings* → *Authorized domains* → *Add domain* → přidej `TVOJE-JMENO.github.io`.
4. **Realtime Database** → *Create database* → umístění **europe-west1 (Belgie)** → *Start in locked mode*.
5. V Realtime Database otevři záložku **Rules**, smaž obsah, vlož celý obsah souboru
   [`database.rules.json`](database.rules.json) a klikni na **Publish**.
   Když se pravidla v repozitáři změní, vlož je znovu stejně. **Nejdřív pravidla, pak push kódu.**
6. Ozubené kolo → **Project settings** → *Your apps* → ikona **`</>`** (Web) → zaregistruj aplikaci
   (Firebase Hosting nezaškrtávej). Zobrazí se `firebaseConfig`.
7. Zkopíruj soubor [`js/firebase-config.example.js`](js/firebase-config.example.js) jako `js/firebase-config.js`
   a místo `null` do něj vlož svůj `firebaseConfig`, například:

   ```js
   export const firebaseConfig = {
     apiKey: 'AIza...',
     authDomain: 'moje-dostihy.firebaseapp.com',
     databaseURL: 'https://moje-dostihy-default-rtdb.europe-west1.firebasedatabase.app',
     projectId: 'moje-dostihy',
     appId: '1:1234567890:web:abcdef',
   };
   ```

   Pokud v konfiguraci chybí `databaseURL`, zkopíruj adresu z horní části stránky Realtime Database.

> Soubor `js/firebase-config.js` je v `.gitignore`, takže se **na GitHub nikdy nenahraje**.
> Máš ho jen na svém počítači. Na GitHub Pages ho při každém nasazení vytvoří GitHub Actions
> z tajemství `FIREBASE_CONFIG` (viz níže).

## Zveřejnění na GitHub Pages

Web nasazuje GitHub Actions ([`.github/workflows/pages.yml`](.github/workflows/pages.yml)) po každém pushi na `main`.

1. Na GitHubu otevři **Settings → Secrets and variables → Actions → New repository secret**.
   Název `FIREBASE_CONFIG`, hodnota je tvoje konfigurace jako **JSON** (klíče v uvozovkách):

   ```json
   {"apiKey":"AIza...","authDomain":"moje-dostihy.firebaseapp.com","databaseURL":"https://moje-dostihy-default-rtdb.europe-west1.firebasedatabase.app","projectId":"moje-dostihy","appId":"1:1234567890:web:abcdef"}
   ```

   Nebo z příkazové řádky (z `js/firebase-config.js` udělá JSON a uloží ho jako tajemství):

   ```powershell
   node --input-type=module -e "import('./js/firebase-config.js').then(m => process.stdout.write(JSON.stringify(m.firebaseConfig)))" | gh secret set FIREBASE_CONFIG
   ```

2. **Settings → Pages** → *Source:* **GitHub Actions**.
3. Pushni na `main`. Za minutu až dvě bude hra na adrese `https://TVOJE-JMENO.github.io/NAZEV-REPOZITARE/`.
   Průběh je vidět na záložce **Actions**.

### Proč je klíč na webu i tak vidět a jak ho omezit

Hra běží celá v prohlížeči, takže prohlížeč musí Firebase konfiguraci dostat. Kdo otevře hru
a podívá se do vývojářských nástrojů, klíč uvidí. To platí pro každou webovou aplikaci s Firebase.
Proto klíč není v repozitáři, ale skutečnou ochranu dávají tyto věci:

- **Pravidla databáze** ([`database.rules.json`](database.rules.json)): bez nich by klíč k ničemu nebyl.
- **Omezení klíče na tvoji doménu:** <https://console.cloud.google.com/apis/credentials> → vyber projekt →
  klíč *Browser key (auto created by Firebase)* → *Application restrictions:* **Websites** a přidej
  `https://TVOJE-JMENO.github.io/*`, `http://localhost:8080/*` a `https://PROJEKT.firebaseapp.com/*` → *Save*.
  Z jiných webů pak klíč nefunguje.
- **Authorized domains** ve Firebase Authentication (krok 3 výše): jen tyto domény smí přihlašovat hráče.

## Automatický úklid starých her

Hra vyprší po 24 hodinách bez tahu. Jednou denně (ve 3:17 UTC) ji z databáze smaže GitHub Actions
([`.github/workflows/uklid.yml`](.github/workflows/uklid.yml), skript [`tools/uklid-her.mjs`](tools/uklid-her.mjs)).
Potřebuje k tomu klíč servisního účtu. Ten má plný přístup k databázi (obchází pravidla), proto:

- je uložený **jen jako tajemství na GitHubu** (šifrované, v repozitáři ani v logu se neobjeví),
- servisní účet má **jen roli pro databázi**, k přihlašování hráčů ani jinam se nedostane,
- log ukazuje jen počty her, protože repozitář je veřejný,
- klíč jde kdykoli zrušit (Google Cloud → servisní účet → Keys → smazat).

Nastavení (jednou):

1. Otevři <https://console.cloud.google.com/iam-admin/serviceaccounts> a nahoře vyber svůj Firebase projekt.
2. **+ Create service account** → *Service account name:* `uklid-her` → **Create and continue**.
3. *Role:* vyhledej a vyber **Firebase Realtime Database Admin** → **Continue** → **Done**.
4. V seznamu klikni na `uklid-her@…` → záložka **Keys** → **Add key** → **Create new key** → **JSON** → **Create**.
   Soubor s klíčem se stáhne do Stažených souborů. Nikomu ho neposílej a nedávej do složky projektu.
5. V PowerShellu ve složce projektu ulož klíč do tajemství `FIREBASE_SERVICE_ACCOUNT` (příkaz soubor najde
   podle názvu účtu a po uložení ho smaže):

   ```powershell
   $f = Get-ChildItem "$env:USERPROFILE\Downloads\*.json" | Where-Object { Select-String -Path $_.FullName -Pattern 'uklid-her@' -Quiet } | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if (-not $f) { 'Klíč jsem ve Stažených souborech nenašel.' } else { Get-Content -Raw $f.FullName | gh secret set FIREBASE_SERVICE_ACCOUNT; if ($?) { Remove-Item $f.FullName; 'Klíč je uložený na GitHubu a soubor smazaný.' } }
   ```

   Bez příkazové řádky: GitHub → **Settings → Secrets and variables → Actions → New repository secret**,
   název `FIREBASE_SERVICE_ACCOUNT`, hodnota celý obsah staženého souboru. Soubor pak smaž.
6. Vyzkoušej: GitHub → **Actions → Úklid vypršelých her → Run workflow**. Se zaškrtnutým zkušebním během
   jen spočítá vypršelé hry, bez zaškrtnutí je smaže.

GitHub u veřejných repozitářů vypíná naplánované úlohy po 60 dnech bez commitu (předem pošle e-mail),
zapnout se dají znovu na záložce Actions.

---

## Jak se hraje

- Jeden hráč hru **založí** (stane se hostitelem) a pozve ostatní **QR kódem**, **odkazem** nebo **5místným kódem**.
- **QR kód** otevře tlačítko „QR kód“ v lobby nebo ikona vedle kódu hry v rozehrané hře. Stačí na něj namířit
  fotoaparát telefonu. Kreslí ho přímo prohlížeč, adresa hry se nikam neposílá. Obsahuje odkaz s kódem hry,
  takže ho při streamování neukazuj, pokud nechceš cizí hráče (nebo hru zamkni).
- Během hry **displej nezhasne** (pokud to prohlížeč dovolí). Při výpadku internetu hra ukáže hlášku a sama se připojí.
- Hra **vyprší po 24 hodinách bez jediného tahu**. Odkaz ani kód pak nefungují, hra se smaže
  a její kód může dostat nová hra. Hra, která se hraje, nevyprší.
- Kód hry je **schovaný** (vidíš jen tečky), aby ho nepřečetl nikdo, kdo se dívá na tvoji obrazovku.
  Kliknutím na kód se zkopíruje, tlačítko s okem ho ukáže nebo zase schová.
- Hostitel může hráče **vyhodit** (křížek u jména v lobby i ve hře, nebo v detailu hráče).
  Vyhozený hráč se do té hry už nevrátí, ani do odvety. Během hry se jeho majetek vrátí bance.
- Hostitel může hru **zamknout** – v lobby pod seznamem hráčů, během hry v hlavičce panelu
  Hráči / Týmy (vedle „Ukončit hru“). Do zamčené hry se nepřipojí nikdo nový, ani do rozehrané
  týmové hry, ani do odvety – a to ani vyhozený hráč, který by si v prohlížeči smazal data a vrátil
  se jako „nový“. Jméno vyhozeného hráče hra navíc už nikomu nepovolí. Sledovat hru přes odkaz
  jde dál (bez možnosti zasahovat).
- Hráče, který je **offline**, můžou ostatní vyřadit až po **2 minutách** offline (krátký výpadek
  nebo uspaný mobil tedy nevadí). Hostitel ho může vyhodit hned.
- Hostitel v lobby nastaví startovní kapitál, odměnu za Start a délku hry a hru spustí.
- Pořadí hráčů se při startu náhodně zamíchá.
- Hra má **zvuky** (kostky, kopyta, peníze, karty, fanfáry). Vypínají se tlačítkem s reproduktorem nebo klávesou **M**.
- Na počítači **mezerník** hodí kostkou nebo ukončí tah. Kostkou jde hodit i klepnutím na kostku uprostřed plánu.
- Pravidla jsou kdykoli k dispozici pod tlačítkem s knížkou („Jak se hraje“).
- Vedle průběhu hry je **chat**. V týmové hře má dva kanály: **🔒 tým** (druhý tým zprávy nevidí ani
  v databázi – čtení hlídají pravidla) a **📣 všichni**. Nové zprávy ukáže počítadlo, a když chat není na obrazovce, i krátké upozornění.

### Dva týmy

Hostitel v lobby přepne **Způsob hry** z „Každý sám“ na „Dva týmy“ (až 16 lidí). Každý si vybere tým,
hostitel může lidi přesouvat, týmy rozlosovat a přejmenovat.

- **Tým = jedna stáj**: jedna figurka, jedna kasa, koně patří týmu. Všechna pravidla platí pro tým
  stejně jako pro hráče.
- **U kostky se členové střídají** (offline hráče hra přeskočí). Hází, kupuje a končí tah hráč u kostky.
- Každý má jednu **roli**. Hostitel v lobby zvolí, jestli je hra při startu rozdělí náhodně, nebo si je
  hráči vyberou sami (kdo si nevybere, dostane roli, která v jeho týmu chybí):
  - **Pokladník** schvaluje nákupy dražší než limit z lobby (0 / 2 000 / 4 000 / 6 000 Kč, výchozí 4 000)
    a rozhoduje o prodeji při dluhu. Když do 20 s nikdo neodpoví, nákup se schválí sám.
  - **Trenér** kupuje tréninky, když je tým na tahu.
  - **Vyjednavač** jako jediný obchoduje s druhým týmem.
  - Když z role nikdo není online, rozhoduje hráč u kostky.
- Ostatní radí palcem **👍 / 👎**; je to jen rada, rozhoduje hráč u kostky.
- Do rozehrané týmové hry se dá přidat i později – hra novému hráči přidělí roli (nebo si ji vybere, pokud to hostitel povolil).
- Hru končí bankrot týmu; při časovém nebo kolovém limitu vyhrává tým s vyšším jměním.

### Pravidla

| | |
|---|---|
| Peníze | na začátku 30 000, za každý dokončený okruh přes Start 4 000 (obojí nastavitelné v lobby) |
| Kostka | jedna; padne-li **6**, háže se znovu a hody se sčítají; **dvě šestky po sobě** = distanc |
| Koně | 22 koní v 8 stájích; volného koně můžeš koupit, když na něj stoupneš |
| Poplatek | kdo stoupne na cizího koně, platí majiteli; celá stáj bez tréninků = dvojnásobek |
| Tréninky | koupíš je, jen když **zastavíš na koni z vlastní kompletní stáje**: 1–4 tréninky, pak **Velká cena** |
| Žokejové | 4 pole; poplatek 1 000 / 2 000 / 3 000 / 4 000 podle počtu vlastněných |
| Služby | Veterinář a Kovář; poplatek hod × 80, majitel obou hod × 200 |
| Karty | Finance a Náhoda (16 + 16), propustku rušící distanc si můžeš nechat |
| Distanc | dostaneš ho, když na pole stoupneš, po dvou šestkách nebo kartou; končí **šestkou** nebo použitím propustky; po osvobozující šestce házíš znovu a táhneš podle nového hodu; hostitel může v lobby nastavit, kolik kol v distancu nejvýš strávíš (pak distanc skončí sám) |
| Podezření z dopingu | (roh naproti Distancu) příští tah vynecháš; do té doby bereš za koně jen základní poplatek, ne za tréninky |
| Prodej bance | koně, žokeje a služby za **plnou cenu**, tréninky za **polovinu**; stáj s tréninky nejde rozdělit |
| Obchod | na svém tahu můžeš nabídnout výměnu majetku, peněz a propustek za dohodnutou cenu |
| Dluh | když nemáš na placení, musíš prodat tréninky nebo majetek bance; jinak bankrot |
| Konec | vyhrává poslední hráč ve hře, nebo při časovém/kolovém limitu nejvyšší jmění |

Jména, ceny, poplatky i texty karet se mění v souboru [`js/config.js`](js/config.js).

---

## Zabezpečení

- Každý hráč je **anonymně přihlášený** a má vlastní neměnné ID.
- **Stav hry (peníze, majetek, pozice) smí do databáze zapisovat jen hostitel.** Hlídají to pravidla
  databáze na serverech Googlu, ne prohlížeč. Ostatní hráči posílají jen žádosti („chci hodit kostkou“).
- Hostitelův prohlížeč každou žádost ověří herním enginem: je hráč na tahu? má dost peněz? smí stavět?
  Kostkou hází hostitel, ne hráč.
- Žádost nejde podvrhnout za jiného hráče (pravidla kontrolují ID přihlášeného uživatele).
- Týmové zprávy chatu nejsou ve stavu hry (ten si přečte každý, kdo zná kód), ale zvlášť
  v `rooms/KÓD/tchat/ID_TÝMU`. Číst je pravidla dovolí jen členům daného týmu.
- Aplikace vykreslí jen stav hry, který projde kontrolou (`validState` v enginu). Upravený stav
  od hostitele tak ostatním nepodstrčí do stránky vlastní kód.
- Pořadí karet se nikde neukládá, karta se losuje až při tažení, takže nejde dopředu vykoukat.
- Když hostitel vypadne (zavře prohlížeč, zhasne mobil), roli **automaticky převezme** jiný online hráč.
  Hostitelova stránka každých 20 s zapisuje „tep“ (`rooms/KÓD/beat`). Pravidla dovolí převzetí, jen
  když je původní hostitel offline, **nebo mu 2 minuty nepřišel tep** – to je případ mobilu v pozadí,
  který drží spojení, ale stránku má uspanou a tahy nezpracovává. Uspaná stránka navíc sama zruší
  svou přítomnost (události `freeze` / `pagehide`), takže ostatní poznají, že tu nikdo není.
- Hru, ve které se 24 hodin nic nestalo, smí smazat kdokoli, běžící hru nikdo. Hlídají to pravidla
  podle času serveru. Server sám nic nemaže (to by chtělo Cloud Functions), mažou prohlížeče hráčů:
  kdo otevře vypršelý odkaz, hru smaže. Prohlížeč si navíc pamatuje posledních 30 her, ve kterých byl,
  a při každém spuštění hry z nich vypršelé smaže. Seznam všech her si hráči přečíst nemůžou.
  Zbytek jednou denně uklidí GitHub Actions, viz [Automatický úklid starých her](#automatický-úklid-starých-her).
- Offline hráče může vyřadit kterýkoli hráč ve hře (ne už zkrachovalý), ale až po 2 minutách offline;
  online hráče jen hostitel. Koho vyhodí hostitel, ten je na seznamu vyhozených: hostitelův engine
  odmítne jeho připojení i všechny akce a nemůže převzít roli hostitele.
- Hráči jsou přihlášení anonymně, takže vyhozený hráč si může smazáním dat prohlížeče opatřit novou
  identitu. Proto hra zakáže i jeho jméno a hostitel může hru **zamknout** – pak se nepřipojí nikdo nový.
  Úplně spolehlivě by to šlo jen s opravdovými účty (např. přihlášení Googlem).
- Firebase konfigurace (API klíč) není v repozitáři, viz [Zveřejnění na GitHub Pages](#zveřejnění-na-github-pages).
- **Pojistka před pushem:** [`tools/pre-push`](tools/pre-push) odmítne push, který by na GitHub nahrál
  `js/firebase-config.js`, klíč servisního účtu, Firebase API klíč (`AIza…`) nebo soukromý klíč
  v jakémkoli commitu, a také interní větve `refs/agents/…` (i při `git push --mirror`).
  V každém klonu repozitáře ji zapni jednou příkazem `cp tools/pre-push .git/hooks/pre-push`.

**Co ochráněné není:** hostitel by teoreticky mohl podvádět přes vývojářské nástroje prohlížeče,
protože jeho prohlížeč počítá hru. Pro hru s kamarády to obvykle nevadí. Úplnou ochranu by dal jen
vlastní server, například Firebase Cloud Functions. Ty ale vyžadují tarif Blaze s platební kartou.

---

## Soubory

| Soubor | Co dělá |
|---|---|
| `index.html`, `css/style.css` | stránka a vzhled |
| `js/config.js` | **data hry** – plán, koně, ceny, karty, pravidla |
| `js/engine.js` | herní logika (pravidla), bez závislosti na prohlížeči |
| `js/net.js` | síť: Firebase + lokální testovací režim |
| `js/app.js` | uživatelské rozhraní a zpracování tahů hostitelem |
| `js/qr.js` | QR kód pozvánky – vlastní generátor bez cizí knihovny a služby |
| `js/sound.js` | zvuky – syntetizované v prohlížeči (Web Audio), žádné zvukové soubory |
| `js/fx.js` | efekty – plovoucí částky, konfety na konci hry |
| `js/firebase-config.example.js` | vzor Firebase konfigurace |
| `js/firebase-config.js` | tvoje Firebase konfigurace (jen u tebe, v gitu není) |
| `.github/workflows/pages.yml` | nasazení na GitHub Pages, konfiguraci doplní z tajemství `FIREBASE_CONFIG` |
| `database.rules.json` | pravidla databáze (vložit do Firebase konzole) |
| `.github/workflows/uklid.yml`, `tools/uklid-her.mjs` | denní úklid vypršelých her (klíč z tajemství `FIREBASE_SERVICE_ACCOUNT`) |
| `tools/pre-push` | pojistka proti nahrání klíčů na GitHub (zkopírovat do `.git/hooks/`) |
