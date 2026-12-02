# Moon in Conflict – 01: Grundlegendes Spielkonzept & Rahmenbedingungen (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene und logikgeprüfte Gesamtfassung `V0_1` (Spielfeld `$200 \times 150$`, HQ-Bauquadrat `$41 \times 41$`, Radar-Außenposten `$12 \times 12$`, Zentrums-Sperrzone `$20 \times 20$`, 3-Stufen-Erzsammler, 2-Stufen-Fog-of-War, getrennte Planeten-Stromnetze, `1v1` & `1vComputer`)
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

### 3.1 Match-Struktur & Lobby
* **Matchbasiertes RTS:** Klassische Einzelpartien (Ziel-Spieldauer ca. `$15\text{–}30$` Minuten), keine persistente Langzeitwelt.
* **Spielmodi in V1:**
  * **`1v1` (Online-Multiplayer):** Ein Spieler erstellt als **Sitzungshost** ein Match und teilt einen Raum-Code oder Einladungslink (keine Registrierungspflicht).
  * **`1vComputer` (Test- & Übungsmodus):** Sofortiger Einzelspieler-Start gegen einen einfachen, skriptgesteuerten Computer-Gegner, um Basisbau, Erzsammler, Radar-Außenposten, Kampf und Balancing jederzeit allein zu testen.
* **Spätere Version (`V2+`) – `2v2` Team-Modus:** Erweiterung auf 4 Spieler in zwei Teams, wobei Teammitglieder stets auf derselben Kartenseite starten (**Team Links** gegen **Team Rechts**).
* **Kontinent-Auswahl durch den Host:** Zu Beginn wählt der Sitzungshost (bzw. im `1vComputer` der Spieler) den Erdkontinent aus, auf dem das Match stattfindet (in V1: *Europa*).
* **Spielerfarben:** Jeder Spieler (und im `1vComputer` der Bot) erhält eine eindeutige Farbe aus **4 festen Farb-Presets** (*Taktik-Cyan*, *Signal-Karmesin*, *Solar-Amber*, *Plasma-Violett*). Jede Farbe kann pro Match **nur einmal** vergeben werden.
* **Startbedingungen:** Alle Teilnehmer starten in festgelegten, punktsymmetrischen Eck-Startzonen (`$30$` Felder Abstand zur Kartenbegrenzung) mit identischen Startressourcen (`$1.000$` Metall) und identischem Abstand zur garantierten Stufe-1-Startquelle.

### 3.2 Siegbedingung
* Ein Spieler (bzw. ein Team ab `2v2`) gewinnt das Match, sobald **alle Hauptquartiere, Mond-Außenposten und Produktionsgebäude** der Gegenseite zerstört wurden.
* **Auf der Erde:** Auf der Erde kann **kein zweites HQ** gebaut werden.
* **Mit aktivem Mond-Schauplatz:** Auf dem Mond existiert pro Spieler maximal **1 Mond-Außenposten (`moon_outpost`) gleichzeitig**. Wird das Erd-HQ eines Spielers zerstört, während er noch einen Mond-Außenposten besitzt, wird dieser gegnerische Mond-Außenposten automatisch auf der Karte/Minimap aufgedeckt, damit Partien sich nicht unnötig in die Länge ziehen.

### 3.3 Disconnect-Regelung (Mobilfunk-Schutz)
* **Reconnect-Fenster:** Verliert ein Spieler im Online-Match die Verbindung, wird das Match für bis zu **2 Minuten pausiert**, damit ein direkter Reconnect möglich ist.
* **Im `1v1`-Modus (V1):** Kehrt der Spieler nach Ablauf des 2-Minuten-Fensters nicht zurück, **gewinnt automatisch der Gegenspieler**.
* **Vorgemerkt für `2v2` (`V2+`):** Kehrt ein Spieler nach Ablauf der Pause nicht zurück, geht die vollständige Kontrolle über **alle seine Gebäude, Einheiten und Ressourcen** an seinen Teamkollegen über, bis er sich wieder verbindet.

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
   * Rücktransport von $^3\text{He}$ zur Erde für den **Fusionsreaktor-Boost** (`+25 %` Reaktor-Energie, `+30 %` Turm-Feuerrate, `+25 %` Turm-Schadensreduktion) bis zur Zerstörung aller gegnerischen HQs, Mond-Außenposten und Produktionsgebäude.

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