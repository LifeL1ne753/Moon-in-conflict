# Moon in Conflict – 01: Grundlegendes Spielkonzept & Rahmenbedingungen (V0_1)

> **Dokumenten-Status:** Abgeglichene Gesamtfassung `V0_1` + **Patch 6 (Version 3.6)** (Spielfeld `$200 \times 150$` bis `$300 \times 300$`, HQ `$5 \times 5$` mit Sichtweite `$16$`, Raumhafen `$6 \times 6$`, HQ-Bauquadrat `$41 \times 41$`, Radar-Außenposten `$12 \times 12$` auf Erde [max. 3] & Mond [max. 1], Zentrums-Sperrzone `$20 \times 20$`, Ressource **`Fe`** & Energie in **`MW`**, Gruppengeschwindigkeit im Verband, `2×`-Punktesystem, Best-of-5-Online-Bestenliste, **Superwaffe** `base_artillery` ab HQ Stufe 3, einklappbare Minimap & absolutes HQ-Siegkriterium)
> **Zugehörige Dokumente der V0_1-Suite:**
> * `01_Spielkonzept_und_Rahmenbedingungen_V0_1.md` *(dieses Dokument)*
> * `02_Truppenauflistung_und_Werte_V0_1.md`
> * `03_Gebaeudeauflistung_und_Details_V0_1.md`
> * `04_Bedienung_und_Steuerung_V0_1.md`
> * `05_Grafisches_Design_und_Darstellung_V0_1.md`
> * `06_Karten_Terrain_und_Oekonomie_V0_1.md`
> * `07_Technik_Multiplayer_und_Roadmap_V0_1.md`

---

## 1. High Concept & Spielvision

**Moon in Conflict** ist ein futuristisches Cross-Platform-Echtzeitstrategiespiel (RTS), das vorrangig für **Smartphones und Tablets (Android & iOS)** konzipiert ist, aber gleichermaßen am **PC** gespielt werden kann.

Da die **irdischen** Energieressourcen nahezu erschöpft sind, entbrennt ein globaler Konflikt um die verbleibenden Metallvorkommen auf der Erde und das wertvolle **Helium-3 ($^3\text{He}$)** auf dem Mond. In klassischen, matchbasierten Gefechten (inspiriert von *Command & Conquer*) bauen Spieler zunächst ihre Basis auf der Erde auf, sichern über **autonome Erzsammler** und unbefestigte **Radar-Außenposten** lukrative Metallquellen im Zentrum und entsenden in der Vollversion Raumtransporter zum Mond, um dort $^3\text{He}$ abzubauen und zur Erde zurückzuschicken.

### Alleinstellungsmerkmale (USPs)
1. **Hybrides Gameplay & klare Bauzonen:** Strukturierter, rasterbasierter Basisbau (Hauptbasis im `$41 \times 41$` HQ- bzw. Mond-Außenposten-Bauquadrat; Expansion auf der Erde über `$12 \times 12$` **Radar-Außenposten** für Raffinerien, Mauern und Geschütztürme) kombiniert mit freier, rasterunabhängiger Echtzeitbewegung der Truppen.
2. **Konsequentes Schere-Stein-Papier-System:** **9 steuerbare Kampfeinheiten** mit harten Kontern, Truppentransportern und schwebefähigen VTOL-Lufteinheiten – ergänzt durch **1 autonomen Erzsammler** für mobile-freundliche Wirtschaft ohne Klickstress.
3. **Taktische Kartenkontrolle (Fog of War & 3-Stufen-Ökonomie):** Ein 2-Stufen-Nebel-des-Krieges, unendliche 3-Stufen-Erzquellen und eine `$20 \times 20$`-Sperrzone im Kartenzentrum erzwingen aktive Truppenpräsenz statt defensivem Einigeln.
4. **Zwei-Planeten-Vision (Erde & Mond + 3D-Orbit):** Erde und Mond als drehbare 3D-Globen mit weichem Übergang ins `$90^\circ$`-Top-Down-2D-Schlachtfeld und direktem Planetenwechsel *(modular als Ausbaustufe konzipiert; siehe V1-Umfang in Abschnitt 2)*.

---

## 2. Rahmenbedingungen & Projektumfang (Version 1 vs. Ausbaustufen)

| Kriterium | Verbindliche Festlegung für V1 |
| :--- | :--- |
| **Projektart & Ziel** | Kleines Hobby- und Lernprojekt zum Spielen unter Freunden sowie zum Erlernen von Spielkonzeption und KI-gestützter Entwicklung. |
| **Monetarisierung** | Keine (kostenfreies Privat-/Freundesprojekt). |
| **Plattformen** | Primär Smartphone & Tablet (**Android** & **iOS**), sekundär **PC** – umgesetzt als plattformübergreifendes **Browsergame (HTML5 Web-App)** ohne App-Store-Zwang. |
| **Entwicklungs-Setup** | Umsetzung ohne eigene Programmierkenntnisse mithilfe von **Gemini 4 Neon** als Coding-Agent in einer agentenbasierten IDE (empfohlen: *Google Antigravity* oder *Cursor*). |
| **Fraktionen** | In V1 genau **1 spielbare Fraktion** (symmetrisches Balancing für alle Spieler). |
| **Spielmodi & Spielerzahl** | **V1-Fokus:** **`1v1`** (Online-Multiplayer) sowie ein einfacher **`1vComputer`**-Modus zum Testen aller Spielmechaniken. **`2v2`** (4 Spieler, Team Links gegen Team Rechts) folgt in späteren Versionen (`V2+`). |
| **Schauplätze (Erde & Mond)** | **Startregion Erde:** **Europa** (modular erweiterbar für weitere Kontinente). **Mond-Schauplatz, $^3\text{He}$-Logistik & 3D-Orbit:** Vollständig in der `V0_1`-Dokumentation spezifiziert, jedoch **modular getrennt** – es wird aktuell erwogen, **V1 zunächst als reine Erd-Version** zu veröffentlichen und den Mond in einer späteren Version (`V1.5` / `V2`) nachzureichen (vgl. Roadmap in Dokument `07`). |
| **Sichtsystem** | **2-Stufen-Fog-of-War:** Terrain, Berge, Erzquellen und Sperrzonen sind dauerhaft abgedunkelt sichtbar; feindliche Einheiten und Gebäude sind nur innerhalb der Sichtweite eigener Einheiten/Gebäude sichtbar. |
| **Mond-Physik** | In V1 **deaktiviert** – auf Erde und Mond gelten identische physikalische Regeln. Spezielle Mond-Mechaniken (Schwerkraft, Tag/Nacht) sind für spätere Versionen vorgemerkt. |
| **KI-Gegner / Bots** | In V1 ein **einfacher, regelbasierter Computer-Gegner** für den `1vComputer`-Testmodus (lokal spielbar). **Keine** automatische KI-Übernahme bei Verbindungsverlust im PvP-Multiplayer. |

---

## 3. Spielmodus, Lobby & Siegbedingungen

### 3.1 Match-Struktur & Lobby (Stand V2.1)
* **Matchbasiertes RTS:** Klassische Einzelpartien (Ziel-Spieldauer ca. `$15\text{–}30$` Minuten), keine persistente Langzeitwelt.
* **Einheitliche 4-Slot-Lobby (Lokal & Online – V2.1):**
  * Beim Erstellen eines Spiels (lokal wie online) öffnet sich immer eine **4-Slot-Lobby** (2 Slots **Team Links**, 2 Slots **Team Rechts**).
  * Jeder Slot kann individuell auf **Spieler**, **Bot (`Leicht` / `Mittel` / `Schwer`)** oder **Leer** eingestellt werden; ein Match startet ab **`2` besetzten Slots** (mind. 1 pro Team) – dadurch sind `1v1`, `1v2`, `2v1`, `2v2`, `1vBot`, `1v2-Bots`, `2vBot` usw. direkt spielbar.
  * Nur für tatsächlich besetzte Slots werden HQs und Starter-Erzadern erzeugt; Mittelquellen und Zentrumsquelle bleiben zur Kartenbalance erhalten.
  * Teammitglieder teilen ihre Fog-of-War-Sicht in Echtzeit, behalten aber eigene `Fe`-/`³He`-Konten und `MW`-Energiebilanzen und können sich über das **Team-Menü** Ressourcen (`Fe`, `³He`, `+40 MW` Energie-Kondensator-Schub) per angreifbarem HQ-zu-HQ-Versorgungstransporter zusenden.
* **Kontinent-Auswahl durch den Host (V2A):** 4 visuell wählbare Erdkontinente (*Europa*, *Nordamerika*, *Arktis*, *Wüste*) bei identischer Spielbalance.
* **Spielerfarben:** Jeder besetzte Slot erhält eine exklusive Farbe aus **4 festen Farb-Presets** (*Taktik-Cyan*, *Signal-Karmesin*, *Solar-Amber*, *Plasma-Violett*) – jede Farbe ist pro Match nur **einmal** wählbar.
* **Startbedingungen:** Alle Teilnehmer starten mit `$30$` Feldern Randabstand, `$1.000\text{ Fe}$` auf der Erde und identischem Laufweg zu ihrer nahen Startquelle.

### 3.2 Siegbedingung, Punktesystem & Best-of-5-Dashboard (Patch 6 / V3.6)
* **Absolutes HQ-Siegkriterium (keine Abhängigkeit von verbleibenden Produktionsgebäuden):**
  * Sobald ein Spieler kein HQ (`hq` oder `moon_outpost`) mehr besitzt, gilt dieser Spieler **sofort als besiegt** (im Team-Match scheidet er samt verbleibender Gebäude/Einheiten sofort aus).
  * Sobald **alle gegnerischen HQs** zerstört sind und das eigene Team noch mindestens ein HQ besitzt, gewinnt das Team mit dem verbleibenden HQ **sofort das Match**.
* **Matchweite Punktewertung (`2×`-Ganzzahlskalierung):**
  * Zerstörte gegnerische **Mauer (`wall`)**: **`1` Punkt** (`0,5` Basis)
  * Zerstörte gegnerische **Einheit**: **`2` Punkte** (`1,0` Basis)
  * Zerstörtes gegnerisches **Gebäude** (außer Mauer): **`4` Punkte** (`2,0` Basis)
* **Best-of-5-Online-Bestenliste:** Der Server speichert dauerhaft die Top 5 abgeschlossener Online-Matches (keine lokalen Bot-Partien, keine abgebrochenen Partien) strikt als `{ name, score }` (Name getrimmt, max. `16` Zeichen, ohne IPs/Zeitstempel) und zeigt sie im Hauptmenü an.
* **Auf der Erde:** Auf der Erde kann **kein zweites HQ** gebaut werden. Beide HQs (`hq` & `moon_outpost`) verfügen über integrierte Boden-/Luft-Geschütztürme (V2A).
* **Mond-Schauplatz:** Maximal **1 Mond-Außenposten (`moon_outpost`) gleichzeitig** pro Spieler (`+250` Start-Mond-Metall, max. `2` Mond-Erzschürfer `moon_miner`). Verliert ein Gegner sein Erd-HQ, wird dessen Mond-Außenposten automatisch aufgedeckt.

### 3.3 Disconnect-Regelung (`30 s` Kulanzzeit – V2B)
* **Reconnect-Fenster:** Verliert ein Spieler im Online-Match die Verbindung, wird das Match für bis zu **`30 s`** pausiert, damit ein direkter Reconnect per Sitzungs-Token möglich ist.
* **Im `1v1`-Modus:** Kehrt der Spieler nach Ablauf der `30 s`-Kulanzzeit nicht zurück, **gewinnt automatisch der Gegenspieler**.
* **Im `2v2`-Modus (V2B):** Kehrt ein Spieler nach Ablauf der `30 s`-Kulanzzeit nicht zurück, gehen **alle seine Einheiten, Gebäude und Ressourcen** automatisch an seinen verbundenen Teamkollegen über, bis er sich wieder verbindet (fällt ein ganzes Team aus, gewinnt das andere Team).

---

## 4. Core Gameplay Loop

1. **Phase 1 – Erd-Aufbau & Grundversorgung:**
   * Start mit `1× Hauptquartier (HQ)` und `$1.000$` Metall in der zugewiesenen Eck-Startzone (`$41 \times 41$` Bauquadrat).
   * Bau einer **Metall-Raffinerie** am Rand der HQ-Bauzone: Diese entsendet automatisch einen unsteuerbaren **Erzsammler** zur punktsymmetrischen **Stufe-1-Startquelle** (außerhalb der HQ-Bauzone, innerhalb des `$40$`-Felder-Radius).
   * Errichtung von **Kraftwerken**, **Kaserne**, **Fahrzeugfabrik**, **Luftwaffenstützpunkt**, **Radar-Station** und **Verteidigungstürmen** innerhalb der HQ-Bauzone.
2. **Phase 2 – Expansion & Kampf um die Kartenmitte (Erde):**
   * Zur Erschließung der ergiebigeren **Stufe-2-Mittelquellen** und der stark umkämpften **Stufe-3-Zentrumsquelle** (umgeben von einer `$20 \times 20$` Gebäude-Sperrzone) errichten Spieler mithilfe vorgeschobener Truppen **Radar-Außenposten (`$12 \times 12$` Bauzone)**.
   * In Radar-Außenposten dürfen neben **Metall-Raffinerien** auch **Schutzmauern** und **Geschütztürme** errichtet werden (keine Kraftwerke/Produktionsgebäude), sodass befestigte Vorposten entstehen, die dennoch auf das Erd-Stromnetz und mobile Truppen angewiesen sind.
3. **Phase 3 – Mond-Expansion, $^3\text{He}$-Logistik & Eskalation *(Ausbaustufe / Meilenstein 3)*:**
   * Bau des **Raumhafens**, Start eines **Orbital-Transporters** mit **Mond-Außenposten-Kit** zur Mondkarte und Errichtung einer Mondbasis (**max. 1 Mond-Außenposten gleichzeitig pro Spieler**) mit eigenem Stromnetz und **$^3\text{He}$-Extraktoren & Frachtkatapulten**.
   * Rücktransport von $^3\text{He}$ zur Erde für den **Fusionsreaktor-Boost** (`+25 %` Reaktor-Energie, `+30 %` Turm-Feuerrate, `+25 %` Turm-Schadensreduktion) bis zur Zerstörung aller gegnerischen HQs (`hq` / `moon_outpost`).

---

## 5. Verbindliche Kernparameter (`V0_1`)

Alle Detailregeln und JSON-Konfigurationen befinden sich in den Dokumenten `02`, `03` und `06`:

| Parameter | Verbindlicher Stand (`V0_1`) | Hinweis |
| :--- | :---: | :--- |
| **Kartengröße (Breite $\times$ Höhe)** | **`$200 \times 150$` Felder** | **`$30.000$` Rasterfelder** pro Himmelskörper |
| **HQ- / Mond-Außenposten-Bauquadrat** | **`$41 \times 41$` Felder** | Exakt symmetrisch (`$19$` freie Felder Rand um `$3 \times 3$` HQ bzw. `moon_outpost`); kein 2. Erd-HQ, max. `1` Mond-Außenposten pro Spieler |
| **Radar-Außenposten (nur Erde)** | **`$12 \times 12$` Felder** | `$5$` Felder Rand um die `$2 \times 2$` Radar-Station; erlaubt **Metall-Raffinerien, Mauern & Verteidigungstürme** |
| **Zentrums-Sperrzone (nur Erde)** | **`$20 \times 20$` Felder** | `$9$` Felder Rand um die `$2 \times 2$` Zentrumsquelle; Außenposten-Radar deckt Quelle + `$1$` Feld dahinter auf |
| **Zonen-Abgrenzung** | **Keine Überschneidung** | Bau- und Sperrzonen dürfen sich niemals überlappen (maximal Kante an Kante) |
| **HQ-Randabstand & Spawns** | **`$30$` Felder Randabstand** | `1v1` / `1vComputer`: Links unten `(30, 119)` vs. Rechts oben `(169, 30)` *(ab V2 `2v2`: Links vs. Rechts)* |
| **Start-Erzader (Stufe 1)** | **`$28\text{–}32$` Felder ab HQ** | Außerhalb der `$41 \times 41$` Bauzone, garantiert im `$40$`-Felder-Radius, punktsymmetrisch |
| **Ressourcen-Netze** | **Metall global / Energie je Planet** | Erd- und Mond-Stromnetz getrennt; Gebäude-Abriss erstattet `$50\ \%$` Metall (HQ ausgenommen) |