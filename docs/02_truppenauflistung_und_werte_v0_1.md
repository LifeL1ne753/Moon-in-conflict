# Moon in Conflict – 02: Truppenauflistung & Balancing-Werte (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Fassung `V0_1` + **Patch 5 (Version 3.5)** (inkl. Gruppengeschwindigkeit im Verband bei gemeinsamen `MOVE`-Befehlen)
> **Bewegungsregel:** Alle Einheiten bewegen sich **frei und rasterunabhängig** auf der 2D-Karte. Bodeneinheiten umfahren unpassierbare Berge und Gebäude per A*-Wegfindung; **alle 4 Lufteinheiten sind VTOL-schwebefähig** (können auf der Stelle schweben) und überfliegen Berge direkt.
> **Gruppengeschwindigkeit im Verband (Patch 5 / V3.5):** Erhalten mehrere Einheiten gemeinsam einen Bewegungsbefehl (`MOVE`), marschiert der gesamte Verband einheitlich mit dem minimalen effektiven Bewegungstempo (`speed`, inkl. aktiver Modifikatoren wie Tarnmodus) seiner Mitglieder. Sobald einzelne Einheiten aus dem Verband herausgezogen werden, einen neuen Einzelbefehl erhalten, den Tarnmodus umschalten oder zerstört werden, wird die Tempo-Deckelung für die betroffenen Einheiten sofort aktualisiert bzw. aufgehoben.
> **Sichtweiten & Fog of War:** Jede Einheit – **einschließlich des autonomen Erzsammlers** – besitzt eine eigene Sichtweite und deckt den 2-Stufen-Nebel-des-Krieges rund um ihre Position aktiv auf.

---

## 1. Rüstungsklassen, Schadensmultiplikatoren & Zielpriorität

Um harte, nachvollziehbare Konter zu garantieren, nutzt das Kampfsystem **5 Rüstungsklassen** und **6 Waffentypen**:

* **Rüstungsklassen:** `Leicht` (Infanterie), `Leicht-Gepanzert` (Buggy, Flak-Panzer, **Erzsammler**), `Schwer-Gepanzert` (Kampfpanzer), `Luft` (alle 4 Lufteinheiten), `Struktur` (alle 14 Gebäude inkl. Mond-Außenposten & Schutzmauer).

### 1.1 Schadensmultiplikator-Matrix

| Waffentyp (Beispiele) | vs. `Leicht` | vs. `Leicht-Gepanzert` | vs. `Schwer-Gepanzert` | vs. `Luft` | vs. `Struktur` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Sturmgewehr / MG** *(Sturminfanterie, Buggy)* | **`$1,50\times$`** | `$0,75\times$` | `$0,25\times$` | `$0,00\times$` *(nur Boden)* | `$0,50\times$` |
| **Raketen / Railgun** *(Raketentrupp)* | `$0,40\times$` | **`$1,25\times$`** | **`$1,75\times$`** | **`$1,25\times$`** | `$1,00\times$` |
| **Panzerkanone** *(Kampfpanzer, Boden-Turm)* | `$0,50\times$` | **`$1,50\times$`** | **`$1,25\times$`** | `$0,00\times$` *(nur Boden)* | **`$1,50\times$`** |
| **Flak / Luftabwehr** *(Flak-Panzer, Flak-Turm)* | `$0,40\times$` | `$0,40\times$` | `$0,20\times$` | **`$2,00\times$`** | `$0,20\times$` |
| **Luft-Boden-Raketen** *(Gunship)* | `$0,75\times$` | `$1,00\times$` | **`$1,75\times$`** | `$0,00\times$` *(nur Boden)* | **`$1,50\times$`** |
| **Luft-Luft-Raketen** *(Abfangjäger)* | `$0,00\times$` | `$0,00\times$` | `$0,00\times$` | **`$2,20\times$`** | `$0,00\times$` |

### 1.2 Automatische Zielpriorität im Kampf
* Suchen Kampfeinheiten oder Geschütztürme automatisch ein Ziel in Reichweite, greifen sie stets in folgender Priorität an:
  1. **Bewaffnete feindliche Einheiten & Geschütztürme** (höchste Gefahr zuerst, sofern vom eigenen Waffentyp bekämpfbar).
  2. **Unbewaffnete feindliche Einheiten** (Erzsammler, Taktische Transporter, Orbital-Transporter).
  3. **Unbewaffnete feindliche Gebäude** (Raffinerien, Radare, HQs usw.).
* **Manuelle Übersteuerung:** Tippt ein Spieler gezielt auf einen feindlichen Erzsammler, Transporter oder ein Gebäude, übersteuert der manuelle Angriffsbefehl die Automatik sofort.
* **Aktive Truppen-Verteidigung (Patch 1A):** Bewachende Kampfeinheiten merken sich ihren Ankerpunkt (`anchorPos`), reagieren auf Beschuss an sich selbst oder verbündeten Einheiten/Gebäuden im Sichtfeld, verfolgen Angreifer innerhalb eines **`$10$`-Felder-Freiraums** und kehren danach selbstständig zum Ankerpunkt zurück.
* **Mauer-Schussumleitung (Patch 1B):** Kreuzt die Schusslinie einer **Bodeneinheit** ein feindliches, fertiges Mauersegment (`wall`), wird der Angriff automatisch auf das im Weg stehende Mauersegment umgeleitet. **Lufteinheiten** greifen ungehindert über Mauern hinweg an.

---

## 2. Vollständige Werte-Übersicht (9 steuerbare Einheiten + 1 autonomer Sammler)

> **Einheiten-Skala:** Geschwindigkeit in Rasterfeldern pro Sekunde (`Felder/s`; bei `$44\text{ px/Feld}$` entspricht `$1,0\text{ Feld/s}$` = `$44\text{ px/s}$`). Reichweite & Sichtweite in Rasterfeldern.

### 2.1 Steuerbare Kampfeinheiten & Transporter (9 Truppengattungen)

| # | Einheit | Gattung & Produktion | Rüstungsklasse | Kosten (Metall) | Bauzeit | HP | Basis-DPS (Waffentyp) | Reichweite | Sichtweite | Tempo (`Felder/s`) | Spezialfähigkeiten |
| :-: | :--- | :--- | :--- | :---: | :---: | :---: | :--- | :---: | :---: | :---: | :--- |
| **1** | **Sturminfanterie** | Boden – Infanterie *(Kaserne)* | `Leicht` | `$100$` | `$6\text{ s}$` | `$120$` | `$14$` *(Sturmgewehr)* | `$3,0$` | `$7$` | `$2,4$` | 3-Mann-Trupp; einsteigbar in Buggy & Dropship |
| **2** | **Raketentrupp** | Boden – Infanterie *(Kaserne)* | `Leicht` | `$140$` | `$8\text{ s}$` | `$100$` | `$24$` *(Raketen)* | `$4,3$` | `$8$` | `$1,9$` | 3-Mann-Trupp (1× Gewehr, 2× Raketenwerfer); Boden & Luft; einsteigbar in Buggy & Dropship |
| **3** | **Aufklärungs-Buggy / Rover** | Boden – Gepanzert *(Fahrzeugfabrik)* | `Leicht-Gepanzert` | `$220$` | `$10\text{ s}$` | `$240$` | `$22$` *(MG)* | `$3,5$` | `$10$` | `$4,2$` | **Transportiert bis zu 4 Infanteristen** & setzt sie flexibel wieder ab; sehr schnell |
| **4** | **Kampfpanzer** | Boden – Gepanzert *(Fahrzeugfabrik)* | `Schwer-Gepanzert` | `$500$` | `$18\text{ s}$` | `$650$` | `$48$` *(Panzerkanone)* | `$4,8$` | `$8$` | `$2,5$` | Schwerer Frontbrecher; kann nicht gegen Luft feuern |
| **5** | **Flak-Panzer** | Boden – Gepanzert *(Fahrzeugfabrik)* | `Leicht-Gepanzert` | `$350$` | `$14\text{ s}$` | `$420$` | `$32$` *(Flak)* | `$5,5$` | `$10$` | `$2,7$` | Mobile Luftabwehr mit Zielradar; hohe Reichweite gegen Luft |
| **6** | **Kampfdrohne / Gunship** | Luft – Support *(Flugfeld)* | `Luft` | `$450$` | `$18\text{ s}$` | `$320$` | `$34$` *(Luft-Boden)* | `$4,2$` | `$9$` | `$3,8$` | **VTOL-Schwebe**; überfliegt Berge; Panzer- & Gebäudekiller |
| **7** | **Abfangjäger** | Luft – Support *(Flugfeld)* | `Luft` | `$380$` | `$15\text{ s}$` | `$260$` | `$30$` *(Luft-Luft)* | `$5,0$` | `$12$` | `$5,6$` | **VTOL-Schwebe** & höchste Geschwindigkeit; reiner Luftüberlegenheitsjäger |
| **8** | **Taktischer Transporter (Dropship)** | Luft – Transport *(Flugfeld)* | `Luft` | `$350$` | `$16\text{ s}$` | `$450$` | `$0$` *(unbewaffnet)* | `$0$` | `$8$` | `$3,5$` | **VTOL-Schwebe**; transportiert bis zu **6 Infanterie-Slots** oder **2 leichte Fahrzeuge** (Buggy/Flak) oder **1 Kampfpanzer** über Berge |
| **9** | **Orbital-Transporter** *(Mond-Ausbaustufe)* | Luft/Orbit – Strategisch *(Raumhafen)* | `Luft` | `$750$` | `$30\text{ s}$` | `$900$` | `$0$` *(unbewaffnet)* | `$0$` | `$10$` | `$3,2$` | **VTOL-Schwebe**; wechselt zwischen Erde & Mond (Transitzeit `$15\text{ s}$`); lädt **4 Bodeneinheiten**, **1 Mond-Außenposten-Kit (`$1.000$` Metall, `$10\text{ s}$` Entfaltung, max. 1 gleichzeitig pro Spieler, Transporter bleibt nutzbar)** oder **`$150\ ^3\text{He}$`** (inkl. umschaltbarem **Auto-$^3\text{He}$-Transport** ab `$\ge 50\ \%$` Ladung) |

### 2.2 Autonome Wirtschafts- & Logistikeinheiten (nicht manuell steuerbar)

| # | Einheit | Gattung & Zuordnung | Rüstungsklasse | Kosten (Metall) | Respawn-Zeit | HP | Basis-DPS | Reichweite | Sichtweite | Tempo (`Felder/s`) | Autonome Funktionsweise |
| :-: | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **10** | **Erzsammler** *(autonom)* | Boden – Wirtschaft *(Metall-Raffinerie, nur Erde)* | `Leicht-Gepanzert` | `1.` gratis / Respawn **`$100$`** | **`$12\text{ s}$`** *(`$24\text{ s}$` bei Energiemangel)* | **`$400$`** | `$0$` *(unbewaffnet)* | `$0$` | **`$6$`** | **`$2,5$`** | **Nicht manuell steuerbar**; fährt selbstständig zur nächsten gültigen Erzquelle im **`$35$`-Felder-Radius** (`< 3` zugewiesene Sammler), baut dort ab (`$1$` aktiver Sammler + max. `$2$` in geordneter FIFO-Warteschlange = **max. `$3$` Sammler/Quelle**), entlädt an der Raffinerie (`$1\text{ s}$`) und wiederholt den Zyklus. Ein **4. Sammler** wird automatisch zur nächstgelegenen freien Quelle umgeleitet (oder wartet an der Raffinerie). Respawn pausiert bei `< 100` Metall und ist per Raffinerie-Button **`Auto-Respawn: AN / AUS`** steuerbar. |
| **11** | **Team-Versorgungstransporter** *(V2B, autonom, nur `2v2`)* | Luft – Team-Logistik *(HQ / Mond-Außenposten)* | `Luft` | Sendeladung *(Metall / `³He` / `150 M` Kondensator)* | — | **`$320$`** | `$0$` *(unbewaffnet)* | `$0$` | **`$6$`** | **`$3,4$`** | **Nicht manuell steuerbar**; startet im `2v2` per HUD-Team-Menü direkt vom eigenen HQ (`hq`/`moon_outpost`) zum verbündeten HQ auf demselben Planeten. **Feindliche Einheiten und Luftabwehr können ihn angreifen und zerstören** (Ladung geht dabei verloren). Bei Ankunft wird die Ladung dem Teamkollegen gutgeschrieben. |

---

## 3. Detail-Steckbriefe & Konter-Matrix

### 3.1 Boden – Infanterie (Kaserne)
1. **Sturminfanterie (`storm_infantry`)**
   * **Rolle:** Günstige Massen-Infanterie zur Frühaufklärung, Flankensicherung und zum Ausschalten gegnerischer Raketentrupps.
   * **Stark gegen (+):** Raketentrupps, ungeschützte Erzsammler & Raffinerien.
   * **Schwach gegen (−):** Aufklärungs-Buggy, Gunship, Boden-Geschütztürme.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** 3 kreisförmige Soldaten in Taktik-Formation mit Sturmgewehren und dezenten Visier-Akzenten in Teamfarbe.
2. **Raketentrupp (`rocket_squad`)**
   * **Rolle:** Spezialisierte Panzer- und Nahbereichs-Luftabwehr-Infanterie; ideal in Kombination mit dem Buggy als mobile Panzerjäger.
   * **Stark gegen (+):** Kampfpanzer, Rover/Buggy (auf Distanz), tief fliegende Gunships, Erzsammler.
   * **Schwach gegen (−):** Sturminfanterie, schnell heranstürmende Buggys.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** 3 Soldaten – der **linke Soldat trägt ein normales Gewehr (komplett ohne Neonstreifen)**; nur die **beiden rechten Soldaten** tragen Raketenwerfer mit einem **sehr dezenten Neon-Streifen in Teamfarbe oben drauf**.

### 3.2 Boden – Gepanzerte Fahrzeuge (Fahrzeugfabrik)
3. **Aufklärungs-Buggy / Rover (`recon_buggy`)**
   * **Rolle:** Extrem schneller Aufklärer, Infanterie-Jäger, Sammler-Störer und **Infanterie-Transporter (4 Plätze)**.
   * **Stark gegen (+):** Sturminfanterie, ungeschützte Raketentrupps, gegnerische Erzsammler (im Rudel).
   * **Schwach gegen (−):** Kampfpanzer, Gunship.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** 4 Geländereifen, offenes Heck-Abteil mit 4 Sitzplätzen und ein **klar sichtbarer, leuchtender Teamfarben-Ring rund um das Dach-Geschütz**.
4. **Kampfpanzer (`battle_tank`)**
   * **Rolle:** Rückgrat jeder Bodenoffensive; hohe Panzerung und hoher Gebäudeschaden.
   * **Stark gegen (+):** Rover/Buggy, Flak-Panzer, Erzsammler, Gebäude & Türme.
   * **Schwach gegen (−):** Gunships (keine Luftabwehr!), Raketentrupps in Gruppen.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** Breite Ketten, abgeschrägter drehbarer Turm, langes Geschützrohr mit leuchtender Energieleiste in Teamfarbe.
5. **Flak-Panzer (`flak_tank`)**
   * **Rolle:** Begleitschutz für Panzerverbände und unbefestigte Radar-Außenposten gegen Luftangriffe aller Art.
   * **Stark gegen (+):** Gunships, Abfangjäger, Taktische Transporter, Orbital-Transporter.
   * **Schwach gegen (−):** Kampfpanzer, Raketentrupps.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** Kettenwanne, Zwillings-Flak-Geschütz mit Teamfarben-Schienen und rotierende Zielradar-Schüssel.

### 3.3 Luft – Support & Transport (Luftwaffenstützpunkt / Raumhafen)
6. **Kampfdrohne / Gunship (`gunship`)**
   * **Rolle:** VTOL-Luft-Nahunterstützung. Überfliegt Berge und vernichtet feindliche Kampfpanzer, Erzsammler und unbewachte Außenposten.
   * **Stark gegen (+):** Kampfpanzer, Gebäude, Erzsammler, ungeschützte Buggys.
   * **Schwach gegen (−):** Flak-Panzer, Abfangjäger, Flak-Türme, Raketentrupps.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** Quad-Rotor-Gondeln mit leuchtenden Teamfarben-Ringen und kompaktem Waffenrumpf.
7. **Abfangjäger (`interceptor`)**
   * **Rolle:** Luftüberlegenheit und Abfangen gegnerischer Gunships, Dropships und Orbital-Transporter.
   * **Stark gegen (+):** Gunships, Taktische Transporter, Orbital-Transporter.
   * **Schwach gegen (−):** Flak-Panzer, Anti-Luft-Geschütztürme.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** Schnittiger Pfeilflügler mit leuchtenden Flügelkanten in Teamfarbe und pulsierendem Nachbrenner.
8. **Taktischer Transporter / Dropship (`tactical_dropship`)**
   * **Rolle:** Taktische Luftverlegung von Bodentruppen über unpassierbare Berge hinweg oder direkt in das feindliche Hinterland.
   * **Stark gegen (+):** Strategische Überraschungsangriffe & Umgehen von Engpässen.
   * **Schwach gegen (−):** Abfangjäger, Flak-Panzer, Anti-Luft-Türme.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** Breiter, gepanzerter VTOL-Rumpf mit Stummelflügeln, sichtbarer Frachtluke und zwei leuchtenden Heck-Triebwerken.
9. **Orbital-Transporter (`orbital_transporter`)** *(Mond-Ausbaustufe)*
   * **Rolle:** Interplanetare Lebensader zwischen Erde und Mond (Koloniegründung per Mond-HQ-Bausatz, Truppenverstärkung, manueller sowie **automatischer $^3\text{He}$-Pendeltransport** per Toggle `Auto-³He-Transport: AN / AUS`: wartet auf dem Mond bis `$\ge 50\ \%$` Kapazität / `$\ge 75\ ^3\text{He}$`, liefert auf der Erde am Raumhafen ab und kehrt selbstständig zum Mond zurück, bis deaktiviert oder manuell übersteuert).
   * **Stark gegen (+):** Strategische Kartenkontrolle über zwei Himmelskörper.
   * **Schwach gegen (−):** Abfangjäger, Flak-Panzer, Anti-Luft-Türme.
   * **Visuelles Detail (`$90^\circ$` Top-Down):** Massives Raumschiff mit 3 leuchtenden Haupttriebwerken und 4 modularen Frachtcontainern in Teamfarbe.

### 3.4 Boden – Autonome Wirtschaft (Metall-Raffinerie)
10. **Erzsammler (`ore_harvester`)**
    * **Rolle:** Autonomer Erntefahrer, der Metall zwischen Erzquellen und seiner Heimat-Raffinerie transportiert und dabei mit **`$6$` Feldern Sichtweite** seine Route aufklärt.
    * **Verwundbarkeit:** Hält Einzelangriffen lange genug stand, um Verteidiger heranzuziehen, muss an Stufe-2- und Stufe-3-Quellen aber aktiv durch Truppen gedeckt werden.
    * **Visuelles Detail (`$90^\circ$` Top-Down):** Kompakter Schwerlast-Transporter mit gelb-schwarzer Frontschaufel, sichtbarer Ladefläche (füllt sich optisch beim Abbau) und Teamfarben-Leiste auf der Fahrerkabine.

---

## 4. Rechnerische Duell-Prüfung (TTK-Verifikation)

| Duell / Überfall | Sieger | Zeit bis Abschuss (TTK) Sieger vs. Verlierer | Ergebnis |
| :--- | :--- | :--- | :--- |
| Sturminfanterie vs. Raketentrupp | **Sturminfanterie** | `$4,8\text{ s}$` vs. `$12,5\text{ s}$` | Klarer Konter |
| Rover/Buggy vs. Sturminfanterie | **Rover / Buggy** | `$3,6\text{ s}$` vs. `$22,9\text{ s}$` | Klarer Konter |
| Kampfpanzer vs. Rover/Buggy | **Kampfpanzer** | `$3,3\text{ s}$` vs. `$118\text{ s}$` | Klarer Konter |
| Kampfpanzer vs. Flak-Panzer | **Kampfpanzer** | `$5,8\text{ s}$` vs. `$101\text{ s}$` | Klarer Konter |
| 3× Raketentrupp (`$420$`) vs. 1× Kampfpanzer (`$500$`) | **Raketentrupps** | `$5,2\text{ s}$` (kombinierte DPS) | Kosteneffizienter Konter |
| Gunship vs. Kampfpanzer | **Gunship** | `$10,9\text{ s}$` vs. `—` *(wehrlos)* | Harter Konter |
| Flak-Panzer vs. Gunship | **Flak-Panzer** | `$5,0\text{ s}$` vs. `$12,4\text{ s}$` | Klarer Konter (+ Reichweitenvorteil) |
| Abfangjäger vs. Gunship | **Abfangjäger** | `$4,8\text{ s}$` vs. `—` *(wehrlos)* | Harter Konter |
| Flak-Panzer vs. Abfangjäger | **Flak-Panzer** | `$4,1\text{ s}$` vs. `—` *(wehrlos)* | Harter Konter |
| **1× Buggy** vs. **Erzsammler (`$400$` HP)** | **Buggy** | `$24,2\text{ s}$` (`$16,5\text{ DPS}$`) | Genug Reaktionszeit für Verteidiger |
| **2× Buggy** vs. **Erzsammler (`$400$` HP)** | **Buggys** | `$12,1\text{ s}$` (`$33,0\text{ DPS}$`) | Effektiver Stör-Raid |
| **1× Gunship** vs. **Erzsammler (`$400$` HP)** | **Gunship** | `$11,8\text{ s}$` (`$34,0\text{ DPS}$`) | Starker Luft-Überfall |
| **1× Kampfpanzer** vs. **Erzsammler (`$400$` HP)** | **Kampfpanzer** | `$5,6\text{ s}$` (`$72,0\text{ DPS}$`) | Schneller Abschuss bei unbewachter Quelle |

---

## 5. Maschinenlesbare JSON-Konfiguration (Truppen für Gemini 4 Neon)

```json
{
  "combatTargetPriority": ["armed_units_and_turrets", "unarmed_units", "unarmed_buildings"],
  "damageMultipliers": {
    "rifle_mg": { "light": 1.5, "light_armor": 0.75, "heavy_armor": 0.25, "air": 0.0, "structure": 0.5 },
    "rocket": { "light": 0.4, "light_armor": 1.25, "heavy_armor": 1.75, "air": 1.25, "structure": 1.0 },
    "cannon": { "light": 0.5, "light_armor": 1.5, "heavy_armor": 1.25, "air": 0.0, "structure": 1.5 },
    "flak": { "light": 0.4, "light_armor": 0.4, "heavy_armor": 0.2, "air": 2.0, "structure": 0.2 },
    "air_ground": { "light": 0.75, "light_armor": 1.0, "heavy_armor": 1.75, "air": 0.0, "structure": 1.5 },
    "air_air": { "light": 0.0, "light_armor": 0.0, "heavy_armor": 0.0, "air": 2.2, "structure": 0.0 }
  },
  "units": {
    "storm_infantry": { "controllable": true, "domain": "ground", "producer": "barracks", "armor": "light", "cost": 100, "buildTime": 6, "hp": 120, "dps": 14, "weapon": "rifle_mg", "range": 3.0, "sight": 7, "speed": 2.4, "transportSize": 1 },
    "rocket_squad": { "controllable": true, "domain": "ground", "producer": "barracks", "armor": "light", "cost": 140, "buildTime": 8, "hp": 100, "dps": 24, "weapon": "rocket", "range": 4.3, "sight": 8, "speed": 1.9, "transportSize": 1 },
    "recon_buggy": { "controllable": true, "domain": "ground", "producer": "factory", "armor": "light_armor", "cost": 220, "buildTime": 10, "hp": 240, "dps": 22, "weapon": "rifle_mg", "range": 3.5, "sight": 10, "speed": 4.2, "transportCapacityInfantry": 4, "transportSize": 3 },
    "battle_tank": { "controllable": true, "domain": "ground", "producer": "factory", "armor": "heavy_armor", "cost": 500, "buildTime": 18, "hp": 650, "dps": 48, "weapon": "cannon", "range": 4.8, "sight": 8, "speed": 2.5, "transportSize": 6 },
    "flak_tank": { "controllable": true, "domain": "ground", "producer": "factory", "armor": "light_armor", "cost": 350, "buildTime": 14, "hp": 420, "dps": 32, "weapon": "flak", "range": 5.5, "sight": 10, "speed": 2.7, "transportSize": 3 },
    "gunship": { "controllable": true, "domain": "air", "producer": "airfield", "armor": "air", "cost": 450, "buildTime": 18, "hp": 320, "dps": 34, "weapon": "air_ground", "range": 4.2, "sight": 9, "speed": 3.8, "vtolHover": true },
    "interceptor": { "controllable": true, "domain": "air", "producer": "airfield", "armor": "air", "cost": 380, "buildTime": 15, "hp": 260, "dps": 30, "weapon": "air_air", "range": 5.0, "sight": 12, "speed": 5.6, "vtolHover": true },
    "tactical_dropship": { "controllable": true, "domain": "air", "producer": "airfield", "armor": "air", "cost": 350, "buildTime": 16, "hp": 450, "dps": 0, "weapon": null, "range": 0.0, "sight": 8, "speed": 3.5, "vtolHover": true, "transportCapacitySlots": 6 },
    "orbital_transporter": { "controllable": true, "domain": "air", "producer": "spaceport", "armor": "air", "cost": 750, "buildTime": 30, "hp": 900, "dps": 0, "weapon": null, "range": 0.0, "sight": 10, "speed": 3.2, "vtolHover": true, "orbitTransitSec": 15, "cargoUnits": 4, "cargoHe3": 150, "cargoMetal": 500, "moonHqKitCost": 1000, "moonHqDeploySec": 10, "consumeOnMoonHqDeploy": false },
    "ore_harvester": { "controllable": false, "autonomous": true, "domain": "ground", "producer": "metal_refinery", "armor": "light_armor", "initialFreeWithRefinery": true, "respawnCost": 100, "respawnTimeSec": 12, "hp": 400, "dps": 0, "weapon": null, "range": 0.0, "sight": 6, "speed": 2.5, "unloadTimeSec": 1.0, "autoSearchRadiusTiles": 35 },
    "team_supply_transporter": { "controllable": false, "autonomous": true, "domain": "air", "producer": "hq", "armor": "air", "cost": 0, "buildTime": 0, "hp": 320, "dps": 0, "weapon": null, "range": 0.0, "sight": 6, "speed": 3.4, "vtolHover": true }
  }
}
```